import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useSliceContext } from "../../context/SliceContext";
import { drawTiles, loadDetail, type Detail } from "./loadDetail";
import { loadFace, type Face } from "./loadFace";
import { loadVolume } from "./loadVolume";
import {
	ASSUMED_SECTION_MICRONS,
	blockSize,
	blockWidthFor,
	cutPlane,
	defaultStretch,
	depthStretch,
	detailSlice,
	detailTier,
	faceAxis,
	facePixel,
	faceTier,
	firstHit,
	layerSlices,
	layerZ,
	textureRay,
	type Vec3,
	type Volume,
} from "./volume";
import { fragmentShader, vertexShader } from "./volumeShader";
import {
	anglesOf,
	atDistance,
	blockLook,
	bySquares,
	closeUpFor,
	distanceFor,
	distanceOf,
	faceZ,
	focused,
	footprint,
	FURTHEST,
	layerSolidity,
	movedTo,
	onItsSide,
	panned,
	resolutionAt,
	toWorld,
	turnedTo,
	type CloseUp,
	type Face as SliceFace,
	type Lens,
} from "./blockView";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { visibleSize } from "../navigation/navigation";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { useNavigationContext } from "../../context/NavigationContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useDrawContext } from "../../context/DrawContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import type { MenuItem } from "../panel/menuItems";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { nameItems, placingItems, pressDoes, spaceItems, tissueItems, type Press } from "./depthMenus";
import { useBlock } from "./useBlock";
import {
	boxEdges,
	boxFromHits,
	cornerOnSlice,
	isUsable,
	sameBox,
	shownMarkers,
	sliceAlongDepth,
	type Hit,
	type MarkerBox,
	type Ray,
} from "./markers";
import { useOnTheMap } from "../collections/map/useOnTheMap";
import { inThreeD, sketchFor, type Camera } from "../realtime/realtime";
import {
	fromBlock,
	cameraFromBlock,
	cameraToBlock,
	camerasToDraw,
	cutOutline,
	easeCamera,
	frustumLines,
	isStill,
	sameCamera,
	viewBoxInBlock,
	STILL_MS,
	type Pose,
} from "./cameras";
import "./VolumeView.css";

interface VolumeViewProps {
	tilerUrl: string;
	slideId: string;
	// The slide's full size, and its pixel size if it has one.
	slideWidth: number;
	slideHeight: number;
	micronsPerPixel: number | null;
	// Its tiles' size - the sharp slice is made from them.
	tileSize: number;
}

// Where the camera starts - up and to the right, looking down at the front
// of the block, like DPLab's.
const START_POSITION = new THREE.Vector3(1.3, 1.05, 2.2);
// How long the cut has to stay put before its face is sharpened, so dragging
// the slider doesn't start and drop a fetch for every step.
const FACE_SETTLE_MS = 250;
// And how long the camera has to, before what it's on is loaded closer.
const CLOSE_UP_SETTLE_MS = 150;
// How finely what's in front of a slice is checked, in screen pixels.
const BLOCKED_STEP = 64;

function cssColour(name: string, fallback: string): THREE.Color {
	const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	try {
		return new THREE.Color(value || fallback);
	} catch {
		return new THREE.Color(fallback);
	}
}

// How long a "look here" pulses for.
const PULSE_MS = 4000;
// How big other people's cameras are drawn, against a block 1 wide.
const FRUSTUM_SIZE = 0.12;
// A still camera, and someone else's cut, are drawn this see-through.
const FADED = 0.35;

// Someone else, drawn in the block: their camera, or their 2D view box on
// its slice. anchor is where their name goes.
interface Person {
	connectionId: string;
	name: string;
	colour: string;
	kind: "camera" | "box";
	anchor: Vec3;
	faded: boolean;
}

// A spot on the tissue that's been clicked: where on the slide, and where in
// the block for a "look here".
interface TissueSpot {
	corner: Hit;
	point: Vec3;
}

// Everything the scene holds, kept between renders.
interface Scene {
	renderer: THREE.WebGLRenderer;
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	controls: OrbitControls;
	block: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
	outline: THREE.LineSegments;
	grid: THREE.GridHelper;
	sliceFrame: THREE.LineLoop;
	// Other people's cameras, view boxes and cuts - rebuilt as they move.
	people: THREE.Group;
	// 3D markers: saved ones, others' part placed, and yours as you place it.
	markers: THREE.Group;
	texture: THREE.Data3DTexture;
	// The sharp slice's picture, once there is one.
	detail: THREE.DataTexture | null;
	// The sharp cut face's picture and which of its layers are in.
	face: { picture: THREE.DataTexture; ready: THREE.DataTexture } | null;
	// The part of a slice that's been loaded closer than the sharp slice.
	closeUp: { picture: THREE.CanvasTexture; slice: number; part: CloseUp } | null;
	render: () => void;
	// Keeps a turned camera out of the block - see onItsSide.
	outside: (pose: Pose) => Pose;
	// Tells the map where your camera is, in block units.
	report: () => void;
	// Eases the camera to goalRef's, a frame at a time, while there is one.
	ease: () => void;
}

function poseOf({ camera, controls }: Scene): Pose {
	return { position: camera.position.toArray(), target: controls.target.toArray() };
}

// Throws away what's in a group, GPU buffers and all.
function clearGroup(group: THREE.Group): void {
	for (const child of [...group.children]) {
		group.remove(child);
		if (child instanceof THREE.Line) {
			child.geometry.dispose();
			(child.material as THREE.Material).dispose();
		}
	}
}

interface NameProps {
	person: Person;
	buttonRef: (element: HTMLButtonElement | null) => void;
	items: MenuItem[];
	onGo: () => void;
}

// Someone's name, by their camera or view box.
function Name({ person, buttonRef, items, onGo }: NameProps) {
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${person.name}`, items);
	return (
		<>
			<button
				type="button"
				ref={buttonRef}
				className={`volume-view-label${person.faded ? " volume-view-label--faded" : ""}`}
				style={{ background: person.colour }}
				title={person.kind === "camera" ? `Go to where ${person.name} is looking` : `Open ${person.name}'s view in 2D`}
				onClick={onGo}
				onContextMenu={onContextMenu}
			>
				{person.name}
			</button>
			{popup}
		</>
	);
}

// The volume as a block in 3D: turn it round, zoom, pan, cut into it. Click
// the tissue to go to that slice and place in 2D. Drawn only when something
// changes, not every frame.
function VolumeView({ tilerUrl, slideId, slideWidth, slideHeight, micronsPerPixel, tileSize }: VolumeViewProps) {
	const {
		slices,
		current,
		settings,
		cameraReset,
		showSlice,
		setView,
		openInTwoD,
		sectionMicrons,
		reportCamera,
		pulse,
		showPulse,
		cameraGoal,
		doneCamera,
		marking,
		setMarking,
		setFaceSlice,
		onCamera,
	} = useSliceContext();
	const { slideMap, setBlock } = useSlideMapContext();
	const { me, others, askToLook, sendSketch, clearSketch } = useRealtimeContext();
	const { annotations } = useAnnotationStoreContext();
	const { canEdit } = useCollectionContext();
	const emit = useEmitEvent();
	const isOnTheMap = useOnTheMap();
	const { colour: drawColour } = useDrawContext();
	// The last pulse that's run its course - one that already had when this
	// view opened counts, so it doesn't flash up. The pulse shows until then.
	const [endedPulse, setEndedPulse] = useState(() => (pulse && Date.now() - pulse.at >= PULSE_MS ? pulse.id : 0));
	const livePulse = pulse && pulse.id !== endedPulse ? pulse : null;
	const pulseRef = useRef<HTMLDivElement | null>(null);
	const pulseWorldRef = useRef<Vec3 | null>(null);
	const { mode, leader, following, viewportsHidden, breakAway } = useNavigationContext();
	const drawnBlock = useBlock();
	// In Present the host turns the block for everyone - your controls are off.
	const { locked } = drawnBlock;
	// Read by the controls' listeners, set up once with the scene.
	const followRef = useRef({ following, mode, breakAway });
	useEffect(() => {
		followRef.current = { following, mode, breakAway };
	});
	// Where following is taking the camera, in this block's space.
	const goalRef = useRef<Pose | null>(null);
	// Other people, and where their names go - positioned by render().
	const [people, setPeople] = useState<Person[]>([]);
	const peopleRef = useRef<Person[]>([]);
	const labelRefs = useRef(new Map<string, HTMLButtonElement>());
	// When each connection's camera last moved, and what it was then.
	const movedRef = useRef(new Map<string, { camera: Camera | null | undefined; at: number }>());
	// Bumped every few seconds while anyone's drawn, so a camera that's gone
	// still fades without anything else happening.
	const [tick, setTick] = useState(0);
	const thickness = sectionMicrons ?? ASSUMED_SECTION_MICRONS;
	// Narrower pictures for a volume with many slices - see blockWidthFor.
	const pictureWidth = useMemo(() => blockWidthFor(layerSlices(slices).length, slideHeight / slideWidth), [slices, slideHeight, slideWidth]);
	const hostRef = useRef<HTMLDivElement | null>(null);
	const sceneRef = useRef<Scene | null>(null);
	const [volume, setVolume] = useState<Volume | null>(null);
	const [progress, setProgress] = useState({ done: 0, total: slices.length });
	const [error, setError] = useState<string | null>(null);
	// Which side of the block the camera's on, for which face gets the sharp slice.
	const [cameraInFront, setCameraInFront] = useState(START_POSITION.z >= 0);
	// The slice being made sharp, while it is.
	const [sharpening, setSharpening] = useState<number | null>(null);
	// The cut face's layers in so far, while it's being sharpened.
	const [faceProgress, setFaceProgress] = useState<{ done: number; total: number } | null>(null);
	// The GPU's biggest texture, once there's a GPU to ask.
	const [maxSide, setMaxSide] = useState<number | null>(null);

	// MapNode keys this by slide, so a new slide starts it from nothing.
	useEffect(() => {
		let cancelled = false;
		loadVolume(tilerUrl, slideId, slices, pictureWidth, (done, total) => {
			if (!cancelled) setProgress({ done, total });
		})
			.then((loadedVolume) => {
				if (!cancelled) setVolume(loadedVolume);
			})
			.catch((reason: unknown) => {
				if (!cancelled) setError(`Couldn't load the slices: ${reason instanceof Error ? reason.message : String(reason)}`);
			});
		return () => {
			cancelled = true;
		};
	}, [tilerUrl, slideId, slices, pictureWidth]);

	const stretchScale = useMemo(
		() => (volume ? defaultStretch(slideWidth, volume.depth, micronsPerPixel, thickness) : 1),
		[volume, slideWidth, micronsPerPixel, thickness],
	);
	const size = useMemo<Vec3>(
		() =>
			volume
				? blockSize(slideWidth, slideHeight, volume.depth, micronsPerPixel, depthStretch(settings.trueDepth, stretchScale, settings.stretch), thickness, settings.spacing)
				: [1, 1, 1],
		[volume, slideWidth, slideHeight, micronsPerPixel, stretchScale, settings.stretch, settings.trueDepth, thickness, settings.spacing],
	);

	// Read by the camera reports, which come from the controls rather than a render.
	// Set before the effects below run, which report with it.
	const sizeRef = useRef(size);
	useEffect(() => {
		sizeRef.current = size;
	}, [size]);

	// Which slice is drawn sharp - see detailSlice.
	const wantedDetail = useMemo(() => {
		if (!volume) return null;
		const firstLayer = volume.layerSlice.indexOf(settings.firstSlice);
		const lastLayer = volume.layerSlice.indexOf(settings.lastSlice);
		return detailSlice({
			layerSlice: volume.layerSlice,
			current,
			firstLayer: Math.max(0, firstLayer),
			lastLayer: lastLayer < 0 ? volume.depth - 1 : lastLayer,
			spacing: settings.spacing,
			cut: settings.cut,
			cutPosition: settings.cutPosition,
			cameraInFront,
		});
	}, [volume, current, settings.firstSlice, settings.lastSlice, settings.spacing, settings.cut, settings.cutPosition, cameraInFront]);

	// The slice that shows, and its side towards the camera. What moving about,
	// the minimap and viewed areas all go by. A slice that isn't drawn has no
	// tissue to show, but it's still somewhere to go by.
	const shown = useMemo(() => {
		if (!volume) return null;
		const slice = wantedDetail ?? current;
		const layer = Math.max(0, volume.layerSlice.indexOf(slice));
		const face: SliceFace = { z: faceZ(layer, volume.depth, size[2], settings.spacing, cameraInFront), size, slide: { width: slideWidth, height: slideHeight } };
		return { slice, layer, face };
	}, [volume, wantedDetail, current, size, settings.spacing, cameraInFront, slideWidth, slideHeight]);
	// Set before the effects below run, like sizeRef.
	const shownRef = useRef(shown);
	const settingsRef = useRef(settings);
	useEffect(() => {
		shownRef.current = shown;
		settingsRef.current = settings;
	}, [shown, settings]);
	const shownSlice = shown?.slice ?? null;
	useEffect(() => {
		setFaceSlice(shownSlice);
		return () => setFaceSlice(null);
	}, [shownSlice, setFaceSlice]);

	// The scene, once the volume's in. Thrown away with the view, GL context and all.
	useEffect(() => {
		const host = hostRef.current;
		if (!host || !volume) return;

		const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		renderer.setClearColor(cssColour("--canvas-bg", "#202020"));
		host.appendChild(renderer.domElement);

		const scene = new THREE.Scene();
		const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 50);
		camera.position.copy(START_POSITION);
		const controls = new OrbitControls(camera, renderer.domElement);
		controls.target.set(0, 0, 0);

		const texture = new THREE.Data3DTexture(volume.rgba, volume.width, volume.height, volume.depth);
		texture.format = THREE.RGBAFormat;
		texture.type = THREE.UnsignedByteType;
		texture.minFilter = THREE.LinearFilter;
		texture.magFilter = THREE.LinearFilter;
		texture.unpackAlignment = 1;
		texture.needsUpdate = true;

		const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
		blank.needsUpdate = true;
		const material = new THREE.ShaderMaterial({
			glslVersion: THREE.GLSL3,
			vertexShader,
			fragmentShader,
			side: THREE.BackSide,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uVolume: { value: texture },
				uCamera: { value: new THREE.Vector3() },
				uSize: { value: new THREE.Vector3(1, 1, 1) },
				uLayers: { value: volume.depth },
				uFirstLayer: { value: 0 },
				uLastLayer: { value: volume.depth - 1 },
				uCutNormal: { value: new THREE.Vector3() },
				uCutOffset: { value: 1 },
				uOpacity: { value: 1 },
				uStep: { value: 1 / 600 },
				uVoxel: { value: 1 / volume.width },
				uSpacing: { value: 0 },
				// Nothing sharp yet - a blank stand-in so the sampler always has something.
				uDetail: { value: blank },
				uDetailLayer: { value: -1 },
				uDetailWidth: { value: 1 },
				uPixelAngle: { value: 0.001 },
				uClose: { value: blank },
				uCloseLayer: { value: -1 },
				uCloseBox: { value: new THREE.Vector4(0, 0, 1, 1) },
				uCloseWidth: { value: 1 },
				uFace: { value: blank },
				uFaceReady: { value: blank },
				uFaceAxis: { value: -1 },
				uFaceLength: { value: 1 },
			},
		});
		const block = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
		scene.add(block);

		const lineColour = cssColour("--chrome-text-secondary", "#9a9a9a");
		const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: lineColour }));
		scene.add(outline);
		const grid = new THREE.GridHelper(2, 20, lineColour, lineColour);
		(grid.material as THREE.Material).opacity = 0.25;
		(grid.material as THREE.Material).transparent = true;
		scene.add(grid);
		// The slice the 2D view's on, as a frame round the block at its depth.
		const sliceFrame = new THREE.LineLoop(
			new THREE.BufferGeometry().setFromPoints([
				new THREE.Vector3(-0.5, -0.5, 0),
				new THREE.Vector3(0.5, -0.5, 0),
				new THREE.Vector3(0.5, 0.5, 0),
				new THREE.Vector3(-0.5, 0.5, 0),
			]),
			new THREE.LineBasicMaterial({ color: cssColour("--accent", "#3fb6a8") }),
		);
		scene.add(sliceFrame);
		const people = new THREE.Group();
		scene.add(people);
		const markers = new THREE.Group();
		scene.add(markers);

		const placeLabels = () => {
			const { clientWidth, clientHeight } = host;
			const point = new THREE.Vector3();
			const pulseAt = pulseWorldRef.current;
			if (pulseRef.current && pulseAt) {
				point.set(...pulseAt).project(camera);
				const off = point.z > 1 || point.z < -1;
				pulseRef.current.style.visibility = off ? "hidden" : "visible";
				pulseRef.current.style.transform = `translate(${((point.x + 1) / 2) * clientWidth}px, ${((1 - point.y) / 2) * clientHeight}px)`;
			}
			for (const person of peopleRef.current) {
				const label = labelRefs.current.get(person.connectionId);
				if (!label) continue;
				point.set(...person.anchor).project(camera);
				// Behind the camera, or off the screen.
				const off = point.z > 1 || point.z < -1 || Math.abs(point.x) > 1.1 || Math.abs(point.y) > 1.1;
				label.style.visibility = off ? "hidden" : "visible";
				label.style.transform = `translate(${((point.x + 1) / 2) * clientWidth}px, ${((1 - point.y) / 2) * clientHeight}px)`;
			}
		};
		// Spaced out there are gaps to be in, so it's left where it is.
		const outside = (pose: Pose): Pose => {
			const { spacing } = settingsRef.current;
			if (spacing > 0) return pose;
			const { uFirstLayer, uLastLayer } = material.uniforms;
			const depth = sizeRef.current[2];
			return onItsSide(pose, faceZ(uFirstLayer.value, volume.depth, depth, 0, true), faceZ(uLastLayer.value, volume.depth, depth, 0, false));
		};
		const render = () => {
			// The shader wants the camera in the block's own space - it's at the
			// origin, unrotated, so that's the scene's.
			material.uniforms.uCamera.value.copy(camera.position);
			renderer.render(scene, camera);
			placeLabels();
		};
		const report = () =>
			reportCamera(
				cameraToBlock([camera.position.x, camera.position.y, camera.position.z], [controls.target.x, controls.target.y, controls.target.z], camera.fov, sizeRef.current),
			);
		// First, so the rest of these go by where it ends up.
		let byHand = false;
		controls.addEventListener("change", () => {
			if (!byHand) return;
			const { position, target } = outside({ position: camera.position.toArray(), target: controls.target.toArray() });
			camera.position.set(...position);
			controls.target.set(...target);
		});
		controls.addEventListener("change", () => setCameraInFront(camera.position.z >= 0));
		controls.addEventListener("change", render);
		controls.addEventListener("change", report);
		// Turning or zooming it yourself - only a person does that, never the
		// easing below - breaks Follow, like panning does in 2D.
		controls.addEventListener("start", () => {
			byHand = true;
			goalRef.current = null;
			const { following: on, mode: now, breakAway: leave } = followRef.current;
			if (on && now === "follow") leave();
		});
		// Only while it's being zoomed (see below) - following someone goes
		// wherever they are.
		controls.addEventListener("end", () => {
			byHand = false;
			controls.minDistance = 0;
			controls.maxDistance = Infinity;
		});

		let frame = 0;
		let last = 0;
		const step = (time: number) => {
			const goal = goalRef.current;
			if (!goal) {
				frame = 0;
				return;
			}
			const next = easeCamera(
				{
					position: [camera.position.x, camera.position.y, camera.position.z],
					target: [controls.target.x, controls.target.y, controls.target.z],
				},
				goal,
				last ? time - last : 16,
			);
			last = time;
			camera.position.set(...next.position);
			controls.target.set(...next.target);
			// Fires change, which draws it and reports it.
			controls.update();
			frame = next.done ? 0 : requestAnimationFrame(step);
			if (next.done) {
				last = 0;
				goalRef.current = null;
			}
		};
		const ease = () => {
			if (frame) return;
			last = 0;
			frame = requestAnimationFrame(step);
		};

		const resize = () => {
			const { clientWidth, clientHeight } = host;
			if (clientWidth === 0 || clientHeight === 0) return;
			renderer.setSize(clientWidth, clientHeight, false);
			camera.aspect = clientWidth / clientHeight;
			camera.updateProjectionMatrix();
			material.uniforms.uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / renderer.domElement.height;
			render();
		};
		const observer = new ResizeObserver(resize);
		observer.observe(host);
		resize();

		sceneRef.current = {
			renderer,
			scene,
			camera,
			controls,
			block,
			outline,
			grid,
			sliceFrame,
			people,
			markers,
			texture,
			detail: null,
			face: null,
			closeUp: null,
			render,
			outside,
			report,
			ease,
		};
		report();
		setMaxSide(renderer.capabilities.maxTextureSize);
		// For looking into it from the console, like window.viewerMap. Dev server only.
		if (import.meta.env.DEV) Object.assign(window, { viewerVolume: { volume, scene: sceneRef.current } });
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			controls.dispose();
			block.geometry.dispose();
			material.dispose();
			texture.dispose();
			blank.dispose();
			sceneRef.current?.detail?.dispose();
			sceneRef.current?.face?.picture.dispose();
			sceneRef.current?.face?.ready.dispose();
			sceneRef.current?.closeUp?.picture.dispose();
			outline.geometry.dispose();
			(outline.material as THREE.Material).dispose();
			grid.geometry.dispose();
			(grid.material as THREE.Material).dispose();
			sliceFrame.geometry.dispose();
			(sliceFrame.material as THREE.Material).dispose();
			clearGroup(people);
			clearGroup(markers);
			reportCamera(null);
			renderer.dispose();
			// Browsers allow about 16 GL contexts, and the 2D map still has its own.
			renderer.forceContextLoss();
			renderer.domElement.remove();
			sceneRef.current = null;
		};
	}, [volume, reportCamera]);

	// The block's size, the cut, the layers drawn, opacity, guides and the
	// slice frame - all cheap, no rebuild.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume) return;
		const { block, outline, grid, sliceFrame } = scene;
		block.scale.set(...size);
		outline.scale.set(...size);
		grid.position.y = -size[1] / 2 - 0.02;
		const uniforms = block.material.uniforms;
		uniforms.uSize.value.set(...size);
		const plane = cutPlane(settings.cut, settings.cutPosition);
		uniforms.uCutNormal.value.set(...plane.normal);
		uniforms.uCutOffset.value = plane.offset;
		uniforms.uOpacity.value = settings.opacity;
		uniforms.uSpacing.value = settings.spacing;
		const firstLayer = volume.layerSlice.indexOf(settings.firstSlice);
		const lastLayer = volume.layerSlice.indexOf(settings.lastSlice);
		uniforms.uFirstLayer.value = Math.max(0, firstLayer);
		uniforms.uLastLayer.value = lastLayer < 0 ? volume.depth - 1 : lastLayer;
		outline.visible = settings.guides;
		grid.visible = settings.guides;
		const currentLayer = volume.layerSlice.indexOf(current);
		sliceFrame.visible = currentLayer >= 0;
		sliceFrame.scale.set(size[0], size[1], 1);
		sliceFrame.position.z = layerZ(currentLayer, volume.depth, size[2]);
		scene.render();
		// The same camera is somewhere else in block units once the block's
		// another size.
		scene.report();
	}, [volume, size, settings, current]);

	// Everyone else in the block: a camera for each person in 3D (with their
	// cut, if they have one), their 2D view box on its slice otherwise. See
	// cameras.ts for the shapes and who's left out when there are many. None of
	// it in Follow or Present, the same as the map.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume) return;
		const now = Date.now();
		const moved = movedRef.current;
		for (const person of others) {
			const camera = person.viewport?.camera;
			const last = moved.get(person.connectionId);
			if (!last || !sameCamera(last.camera, camera)) moved.set(person.connectionId, { camera, at: last ? now : 0 });
		}
		for (const id of [...moved.keys()]) if (!others.some((p) => p.connectionId === id)) moved.delete(id);
		const movedAt = new Map([...moved].map(([id, { at }]) => [id, at]));

		clearGroup(scene.people);
		const drawn: Person[] = [];
		const line = (points: Vec3[], colour: string, opacity: number, loop: boolean) => {
			const geometry = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
			const material = new THREE.LineBasicMaterial({ color: new THREE.Color(colour), transparent: opacity < 1, opacity });
			scene.people.add(loop ? new THREE.LineLoop(geometry, material) : new THREE.LineSegments(geometry, material));
		};

		const shown = viewportsHidden ? [] : others;
		const inBlock = shown.filter((p) => inThreeD(p) && p.viewport?.camera);
		for (const person of camerasToDraw(inBlock, movedAt, now)) {
			const { position, target } = cameraFromBlock(person.viewport!.camera!, size);
			const faded = isStill(movedAt.get(person.connectionId), now);
			line(frustumLines(position, target, person.viewport!.camera!.fov, FRUSTUM_SIZE), person.colour, faded ? FADED : 1, false);
			const cut = person.screen?.depth?.settings;
			// The outline comes back closed - a loop wants it open.
			if (cut && cut.cut !== "none") line(cutOutline(cut.cut, cut.cutPosition, size).slice(0, -1), person.colour, FADED, true);
			drawn.push({ connectionId: person.connectionId, name: person.displayName, colour: person.colour, kind: "camera", anchor: position, faded });
		}
		for (const person of shown) {
			const viewport = person.viewport;
			if (inThreeD(person) || !viewport || typeof viewport.z !== "number") continue;
			const layer = volume.layerSlice.indexOf(viewport.z);
			if (layer < 0) continue;
			const ring = viewBoxInBlock(viewport, { width: slideWidth, height: slideHeight }, size, layer, volume.depth);
			line(ring.slice(0, 4), person.colour, 1, true);
			drawn.push({ connectionId: person.connectionId, name: person.displayName, colour: person.colour, kind: "box", anchor: ring[0], faded: false });
		}
		peopleRef.current = drawn;
		setPeople(drawn);
		scene.render();
	}, [others, viewportsHidden, volume, size, slideWidth, slideHeight, tick]);

	// Following: your camera eases to the host's, while they're in 3D. In
	// block units, so it's the same place against the tissue at your depth.
	const leaderCamera = following && leader && inThreeD(leader) ? (leader.viewport?.camera ?? null) : null;
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !leaderCamera) return;
		const goal = cameraFromBlock(leaderCamera, size);
		goalRef.current = goal;
		scene.ease();
		return () => {
			// Not if you've since gone somewhere yourself.
			if (goalRef.current === goal) goalRef.current = null;
		};
	}, [leaderCamera, size, volume]);

	// Someone's "look here": a pulse at the spot for PULSE_MS from when it came.
	useEffect(() => {
		if (!pulse) return;
		const timer = window.setTimeout(() => setEndedPulse(pulse.id), Math.max(0, PULSE_MS - (Date.now() - pulse.at)));
		return () => window.clearTimeout(timer);
	}, [pulse]);
	useLayoutEffect(() => {
		pulseWorldRef.current = livePulse ? fromBlock(livePulse.point, size) : null;
		sceneRef.current?.render();
	}, [livePulse, size]);

	// Go on a look: ease to their camera once the block's here, once.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !cameraGoal) return;
		goalRef.current = cameraFromBlock(cameraGoal.camera, size);
		scene.ease();
		doneCamera(cameraGoal.id);
	}, [cameraGoal, size, volume, doneCamera]);

	// No turning it yourself while someone presents.
	useEffect(() => {
		const scene = sceneRef.current;
		if (scene) scene.controls.enabled = !locked;
	}, [locked, volume]);

	// Re-checks fading every few seconds while there's anyone to fade.
	const anyone = people.length > 0;
	useEffect(() => {
		if (!anyone) return;
		const timer = window.setInterval(() => setTick((n) => n + 1), STILL_MS / 6);
		return () => window.clearInterval(timer);
	}, [anyone]);

	// The names are new elements - put them where they go once they're in.
	useLayoutEffect(() => {
		sceneRef.current?.render();
	}, [people]);

	// Go there: someone in 3D - your camera to theirs; someone in 2D - their
	// slice and place, in 2D. Names only show when you aren't following, so
	// there's nothing to break away from.
	const goTo = (person: Person) => {
		const scene = sceneRef.current;
		const them = others.find((p) => p.connectionId === person.connectionId);
		if (!scene || !them?.viewport) return;
		if (person.kind === "camera" && them.viewport.camera) {
			const { position, target } = cameraFromBlock(them.viewport.camera, size);
			scene.camera.position.set(...position);
			scene.controls.target.set(...target);
			scene.controls.update();
			scene.render();
			scene.report();
			return;
		}
		if (typeof them.viewport.z === "number") openInTwoD(them.viewport.z, them.viewport.center[0], -them.viewport.center[1]);
	};

	const askOne = ({ connectionId }: Person) =>
		askToLook([connectionId])
			.then(() => emit("request:sent"))
			.catch(() => emit("request:error"));

	// Fetches it and swaps it in. Until it's there, the last one stays on its
	// own layer - still right there - and the rest is the block.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume || wantedDetail === null) return;
		const slide = { width: slideWidth, height: slideHeight, tileSize };
		const job = loadDetail(tilerUrl, slideId, wantedDetail, slide, scene.renderer.capabilities.maxTextureSize);
		let live = true;
		const show = (detail: Detail) => {
			const current = sceneRef.current;
			if (!live || !current) return;
			const texture = new THREE.DataTexture(detail.rgba, detail.width, detail.height, THREE.RGBAFormat, THREE.UnsignedByteType);
			texture.generateMipmaps = true;
			texture.minFilter = THREE.LinearMipmapLinearFilter;
			texture.magFilter = THREE.LinearFilter;
			texture.unpackAlignment = 1;
			texture.needsUpdate = true;
			current.detail?.dispose();
			current.detail = texture;
			const uniforms = current.block.material.uniforms;
			uniforms.uDetail.value = texture;
			uniforms.uDetailLayer.value = volume.layerSlice.indexOf(detail.slice);
			uniforms.uDetailWidth.value = detail.width;
			current.render();
		};
		setSharpening(wantedDetail);
		job.detail
			.then(show)
			// The block's still there - a slice that won't sharpen isn't worth more than a console line.
			.catch((reason: unknown) => {
				if (live && !(reason instanceof DOMException && reason.name === "AbortError")) console.warn("sharp slice", reason);
			})
			.finally(() => {
				if (live) setSharpening(null);
			});
		return () => {
			live = false;
			job.cancel();
		};
	}, [volume, wantedDetail, tilerUrl, slideId, slideWidth, slideHeight, tileSize]);

	// What the camera can see of the slice, loaded as sharp as the screen can show
	// once it's closer than the sharp slice is good for. The last one stays until
	// the next is in - it's still right where it is.
	useEffect(() => {
		const scene = sceneRef.current;
		const host = hostRef.current;
		if (!scene || !host || !volume || !shown || maxSide === null) return;
		const { slice, layer, face } = shown;
		const slide = { width: slideWidth, height: slideHeight, tileSize };
		const already = detailTier(slide, maxSide).downsample;
		let job: AbortController | null = null;
		let asked = "";

		const load = async (part: CloseUp, signal: AbortSignal) => {
			const canvas = document.createElement("canvas");
			canvas.width = part.width;
			canvas.height = part.height;
			const context = canvas.getContext("2d");
			if (!context) throw new Error("no 2D canvas");
			await drawTiles(context, tilerUrl, slideId, slice, part.tiles, tileSize, signal);
			if (signal.aborted) return;
			const picture = new THREE.CanvasTexture(canvas);
			picture.flipY = false;
			picture.generateMipmaps = true;
			picture.minFilter = THREE.LinearMipmapLinearFilter;
			picture.magFilter = THREE.LinearFilter;
			const uniforms = scene.block.material.uniforms;
			uniforms.uClose.value = picture;
			uniforms.uCloseLayer.value = layer;
			uniforms.uCloseBox.value.set(
				part.left / slideWidth,
				part.top / slideHeight,
				(part.width * part.downsample) / slideWidth,
				(part.height * part.downsample) / slideHeight,
			);
			uniforms.uCloseWidth.value = slideWidth / part.downsample;
			scene.closeUp?.picture.dispose();
			scene.closeUp = { picture, slice, part };
			scene.render();
		};
		const check = () => {
			const lens: Lens = { fov: scene.camera.fov, width: host.clientWidth, height: host.clientHeight };
			const pose = focused(poseOf(scene), face);
			const part = closeUpFor(slide, footprint(pose, lens, face), resolutionAt(distanceOf(pose), lens, face), already, maxSide);
			if (!part) return;
			const key = [part.downsample, part.left, part.top, part.width, part.height].join();
			if (key === asked) return;
			asked = key;
			job?.abort();
			job = new AbortController();
			const { signal } = job;
			load(part, signal).catch((reason: unknown) => {
				if (signal.aborted) return;
				// Asked for again the next time the camera moves.
				asked = "";
				console.warn("close up", reason);
			});
		};
		let timer = window.setTimeout(check, CLOSE_UP_SETTLE_MS);
		const stop = onCamera(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(check, CLOSE_UP_SETTLE_MS);
		});
		return () => {
			stop();
			window.clearTimeout(timer);
			job?.abort();
		};
	}, [volume, shown, maxSide, onCamera, tilerUrl, slideId, slideWidth, slideHeight, tileSize]);

	// The sharp cut face - see faceTier. Which tier depends on the cut and the
	// volume; which line of it on where the cut is, so the slider only starts
	// a fetch when it moves onto another line.
	const cutFaceAxis = faceAxis(settings.cut);
	const cutFaceTier = useMemo(() => {
		if (!volume || !cutFaceAxis || maxSide === null) return null;
		const slices = volume.layerSlice.filter((slice) => slice !== null).length;
		const blockLength = cutFaceAxis === "x" ? volume.height : volume.width;
		return faceTier({ width: slideWidth, height: slideHeight, tileSize }, cutFaceAxis, slices, maxSide, blockLength);
	}, [volume, cutFaceAxis, maxSide, slideWidth, slideHeight, tileSize]);
	const cutFacePixel = cutFaceTier && cutFaceAxis ? facePixel(cutFaceTier, cutFaceAxis, settings.cutPosition) : null;

	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume) return;
		// Whatever face is up is for another cut now.
		const uniforms = scene.block.material.uniforms;
		uniforms.uFaceAxis.value = -1;
		scene.render();
		if (!cutFaceTier || !cutFaceAxis || cutFacePixel === null) return;
		let live = true;
		let job: { face: Promise<Face>; cancel: () => void } | null = null;
		let frame = 0;
		// Up to the GPU as each layer comes in - one upload a frame at most.
		const show = (face: Face) => {
			const current = sceneRef.current;
			if (!live || !current) return;
			if (current.face?.picture.image.data !== face.rgba) {
				current.face?.picture.dispose();
				current.face?.ready.dispose();
				const picture = new THREE.DataTexture(face.rgba, face.length, face.layers, THREE.RGBAFormat, THREE.UnsignedByteType);
				picture.minFilter = THREE.LinearFilter;
				picture.magFilter = THREE.LinearFilter;
				const ready = new THREE.DataTexture(face.ready, 1, face.layers, THREE.RGBAFormat, THREE.UnsignedByteType);
				ready.minFilter = THREE.LinearFilter;
				ready.magFilter = THREE.LinearFilter;
				current.face = { picture, ready };
				uniforms.uFace.value = picture;
				uniforms.uFaceReady.value = ready;
				uniforms.uFaceLength.value = face.length;
			}
			current.face.picture.needsUpdate = true;
			current.face.ready.needsUpdate = true;
			uniforms.uFaceAxis.value = face.axis === "x" ? 0 : 1;
			current.render();
		};
		const settle = window.setTimeout(() => {
			job = loadFace(tilerUrl, slideId, volume.layerSlice, cutFaceTier, tileSize, cutFaceAxis, cutFacePixel, (face, done, total) => {
				if (!live) return;
				setFaceProgress({ done, total });
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(() => show(face));
			});
			job.face
				.then((face) => {
					cancelAnimationFrame(frame);
					show(face);
				})
				.catch((reason: unknown) => {
					if (live && !(reason instanceof DOMException && reason.name === "AbortError")) console.warn("sharp cut", reason);
				})
				.finally(() => {
					if (live) setFaceProgress(null);
				});
		}, FACE_SETTLE_MS);
		return () => {
			live = false;
			window.clearTimeout(settle);
			cancelAnimationFrame(frame);
			job?.cancel();
			setFaceProgress(null);
		};
	}, [volume, cutFaceTier, cutFaceAxis, cutFacePixel, tilerUrl, slideId, tileSize]);

	// Back to the start.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || cameraReset === 0) return;
		goalRef.current = null;
		scene.camera.position.copy(START_POSITION);
		scene.controls.target.set(0, 0, 0);
		scene.controls.update();
		scene.render();
	}, [cameraReset]);

	// Zooming goes towards the slice you're looking at, and stops at full detail
	// like the map does. Left to the controls it's towards the middle of the
	// block, so the face you're looking at goes past before it's close. Capture,
	// so it's set before the controls zoom.
	useEffect(() => {
		const host = hostRef.current;
		if (!host || !volume) return;
		const aim = () => {
			const scene = sceneRef.current;
			const face = shownRef.current?.face;
			if (!scene?.controls.enabled || !face) return;
			const pose = focused(poseOf(scene), face);
			const distance = distanceOf(pose);
			scene.controls.target.set(...pose.target);
			const closest = distanceFor(1, { fov: scene.camera.fov, width: host.clientWidth, height: host.clientHeight }, face);
			scene.controls.minDistance = Math.min(closest, distance);
			scene.controls.maxDistance = Math.max(FURTHEST, distance);
		};
		// The second finger of a pinch.
		const onDown = (event: PointerEvent) => {
			if (!event.isPrimary) aim();
		};
		host.addEventListener("wheel", aim, { capture: true, passive: true });
		host.addEventListener("pointerdown", onDown, true);
		return () => {
			host.removeEventListener("wheel", aim, { capture: true });
			host.removeEventListener("pointerdown", onDown, true);
		};
	}, [volume]);

	// For the Navigation panel, the minimap and viewed areas.
	const { onResetView } = drawnBlock;
	const resetRef = useRef(onResetView);
	useEffect(() => {
		resetRef.current = onResetView;
	});
	const map = slideMap?.map;
	useEffect(() => {
		const scene = sceneRef.current;
		const host = hostRef.current;
		if (!scene || !host || !volume || !map) return;
		const { camera, controls, block } = scene;
		const lens = (): Lens => ({ fov: camera.fov, width: host.clientWidth, height: host.clientHeight });
		const face = () => shownRef.current!.face;
		// Where it's going if it's on the way, so quick presses all count.
		const aimed = () => focused(goalRef.current ?? poseOf(scene), face());
		// Moving it yourself breaks Follow, and there's no moving it in Present.
		const mayMove = () => {
			const { following: on, mode: now, breakAway: leave } = followRef.current;
			if (on && now === "present") return false;
			if (on) leave();
			return true;
		};
		const glide = (to: Pose) => {
			if (!mayMove()) return;
			goalRef.current = to;
			scene.ease();
		};
		const jump = (to: Pose) => {
			if (!mayMove()) return;
			goalRef.current = null;
			camera.position.set(...to.position);
			controls.target.set(...to.target);
			controls.update();
		};
		// Tissue in front of the slice, when there are gaps to see it through.
		const blockedNow = (): ((x: number, y: number) => boolean) => {
			const { cut, cutPosition, spacing } = settingsRef.current;
			const { layer, face: at } = shownRef.current!;
			const inFront = camera.position.z >= 0;
			const { uFirstLayer, uLastLayer } = block.material.uniforms;
			const [firstLayer, lastLayer] = inFront ? [uFirstLayer.value as number, layer - 1] : [layer + 1, uLastLayer.value as number];
			if (spacing <= 0 || firstLayer > lastLayer) return () => false;
			const clip = { ...cutPlane(cut, cutPosition), firstLayer, lastLayer, spacing };
			const { width, height } = lens();
			// Asked about a moment later, when the camera could have moved.
			const eye = camera.clone();
			eye.updateMatrixWorld();
			const raycaster = new THREE.Raycaster();
			return bySquares(BLOCKED_STEP, (x, y) => {
				raycaster.setFromCamera(new THREE.Vector2((Math.min(width, x) / width) * 2 - 1, 1 - (Math.min(height, y) / height) * 2), eye);
				const ray = textureRay(raycaster.ray.origin.toArray(), raycaster.ray.direction.toArray(), at.size);
				return firstHit(volume, ray.origin, ray.direction, clip) !== null;
			});
		};
		setBlock({
			element: host,
			resolution: () => resolutionAt(distanceOf(focused(poseOf(scene), face())), lens(), face()),
			// Goes by the window's height, which can change.
			get furthest() {
				return resolutionAt(FURTHEST, lens(), face());
			},
			closest: 1,
			onZoom: onCamera,
			zoomTo: (resolution) => jump(atDistance(aimed(), Math.min(FURTHEST, distanceFor(Math.max(1, resolution), lens(), face())))),
			pan: (step) => glide(panned(aimed(), step, visibleSize(map) ?? [host.clientWidth, host.clientHeight], lens())),
			centre: () => glide(movedTo(aimed(), [0, 0, face().z])),
			showWhole: () => glide(movedTo(atDistance(aimed(), START_POSITION.length()), [0, 0, 0])),
			angles: () => anglesOf(poseOf(scene)),
			turnTo: (degrees, tilt) => jump(scene.outside(turnedTo(goalRef.current ?? poseOf(scene), degrees, tilt))),
			reset: () => {
				if (mayMove()) resetRef.current();
			},
			centreOn: (x, y) => jump(movedTo(aimed(), toWorld([x, y], face()))),
			footprint: () => footprint(poseOf(scene), lens(), face()),
			look: (furthest, uncovered) => {
				const { slice, layer, face: at } = shownRef.current!;
				const { cut, cutPosition, spacing, opacity } = settingsRef.current;
				const { uDetailLayer, uDetailWidth, uVoxel } = block.material.uniforms;
				const { normal, offset } = cutPlane(cut, cutPosition);
				const depth = (layer + 0.5) / volume.depth;
				const drawn = layer >= block.material.uniforms.uFirstLayer.value && layer <= block.material.uniforms.uLastLayer.value;
				// Faint enough to see through isn't being looked at.
				const solid = drawn && layerSolidity(at.size[2], volume.depth, spacing, uVoxel.value as number, opacity) >= 0.5;
				const sharpAllOver = uDetailLayer.value === layer && slideWidth / uDetailWidth.value <= furthest * 1.01;
				const part = scene.closeUp?.slice === slice && scene.closeUp.part.downsample <= furthest ? scene.closeUp.part : null;
				return blockLook({
					pose: poseOf(scene),
					lens: lens(),
					face: at,
					furthest,
					fromFront: camera.position.z >= 0,
					shows: (x, y) => {
						if (!solid || normal[0] * (x / slideWidth) + normal[1] * (-y / slideHeight) + normal[2] * depth > offset) return false;
						if (sharpAllOver) return true;
						if (!part) return false;
						const across = x - part.left;
						const down = -y - part.top;
						return across >= 0 && down >= 0 && across <= part.width * part.downsample && down <= part.height * part.downsample;
					},
					uncovered: () => {
						const clear = uncovered();
						const blocked = blockedNow();
						return (x, y) => clear(x, y) && !blocked(x, y);
					},
				});
			},
		});
		return () => setBlock(null);
	}, [volume, map, setBlock, onCamera, slideWidth, slideHeight]);

	// The host in a session with others in it can point everyone at a spot.
	const pointing = !!me?.host && others.length > 0;

	const pointEveryone = useCallback(
		(point: Vec3) => {
			askToLook(null, point).catch(() => {});
			showPulse(point, me?.colour ?? "#fff");
		},
		[askToLook, showPulse, me?.colour],
	);

	// What the open menu's for: the tissue that was under the right-click, or
	// null for the space round it.
	const [pointed, setPointed] = useState<TissueSpot | null>(null);
	const { onContextMenu, popup } = useRightClickMenu(
		pointed ? `Options for slice ${pointed.corner.slice + 1}` : "Options for the 3D view",
		locked || !volume
			? undefined
			: marking
				? placingItems(marking, setMarking)
				: pointed
					? tissueItems({
							block: drawnBlock,
							slice: pointed.corner.slice,
							current,
							onShow: showSlice,
							onMark: canEdit ? () => setMarking({ stage: "second", first: pointed.corner, box: null }) : null,
							onPoint: pointing ? () => pointEveryone(pointed.point) : null,
						})
					: spaceItems(drawnBlock, () => setView("2d")),
	);

	// Shift+right-click gets the browser's own menu, so the controls can't have
	// it: they hold that menu back, and on a Mac it takes the letting go too.
	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const leave = (event: MouseEvent) => {
			if (event.shiftKey && event.button === 2) event.stopPropagation();
		};
		host.addEventListener("pointerdown", leave, true);
		host.addEventListener("contextmenu", leave, true);
		return () => {
			host.removeEventListener("pointerdown", leave, true);
			host.removeEventListener("contextmenu", leave, true);
		};
	}, []);

	// The press on the block that's still down. A ref, as the effect below can
	// run again partway through one.
	const pressRef = useRef<(Press & { x: number; y: number }) | null>(null);

	// A click (not a drag) on the tissue opens that slice and place in 2D, and a
	// right-click opens a menu.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume) return;
		const canvas = scene.renderer.domElement;
		const onDown = (event: PointerEvent) => {
			pressRef.current = { button: event.button, moved: 0, asked: false, x: event.clientX, y: event.clientY };
		};
		// Comes with the button still down on a Mac or Linux. On Windows it's after
		// onUp, which has already opened the menu.
		const onAsked = () => {
			if (pressRef.current) pressRef.current.asked = true;
		};
		// The ray from the camera through a point on the screen, in the scene.
		const rayAt = (clientX: number, clientY: number): Ray => {
			const rect = canvas.getBoundingClientRect();
			const pointer = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
			const raycaster = new THREE.Raycaster();
			raycaster.setFromCamera(pointer, scene.camera);
			const { origin, direction } = raycaster.ray;
			return { origin: [origin.x, origin.y, origin.z], direction: [direction.x, direction.y, direction.z] };
		};
		// The tissue under a point on the screen, or null.
		const tissueAt = (clientX: number, clientY: number): TissueSpot | null => {
			const scenic = rayAt(clientX, clientY);
			const ray = textureRay(scenic.origin, scenic.direction, size);
			const plane = cutPlane(settings.cut, settings.cutPosition);
			const uniforms = scene.block.material.uniforms;
			const hit = firstHit(volume, ray.origin, ray.direction, {
				...plane,
				firstLayer: uniforms.uFirstLayer.value as number,
				lastLayer: uniforms.uLastLayer.value as number,
				spacing: settings.spacing,
			});
			if (!hit) return null;
			const slice = volume.layerSlice[hit.layer];
			if (slice === null) return null;
			return {
				corner: { x: hit.x * slideWidth, y: hit.y * slideHeight, slice },
				point: [hit.x - 0.5, 0.5 - hit.y, layerZ(hit.layer, volume.depth, 1)],
			};
		};

		// The box the pointer makes at this stage: the opposite corner on the
		// first one's slice, then how deep. Null where the pointer gives nothing.
		const slide = { width: slideWidth, height: slideHeight };
		const boxAt = (clientX: number, clientY: number): { box: MarkerBox; corner: Hit } | null => {
			if (marking?.stage === "second") {
				const corner = cornerOnSlice(rayAt(clientX, clientY), marking.first.slice, slide, size, volume.layerSlice);
				return corner && { box: boxFromHits(marking.first, corner), corner };
			}
			if (marking?.stage === "depth") {
				const slice = sliceAlongDepth(rayAt(clientX, clientY), marking.corner, slide, size, volume.layerSlice);
				return slice === null ? null : { box: boxFromHits(marking.first, { ...marking.corner, slice }), corner: marking.corner };
			}
			return null;
		};

		// While the second corner or the depth is being placed, the box follows
		// the pointer - once a frame at most.
		let frame = 0;
		let lastMove: PointerEvent | null = null;
		const onMove = (event: PointerEvent) => {
			const press = pressRef.current;
			if (press) press.moved = Math.max(press.moved, Math.hypot(event.clientX - press.x, event.clientY - press.y));
			if ((marking?.stage !== "second" && marking?.stage !== "depth") || press) return;
			lastMove = event;
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				const at = lastMove && boxAt(lastMove.clientX, lastMove.clientY);
				if (at && !sameBox(at.box, marking.box)) setMarking({ ...marking, box: at.box });
			});
		};

		const onUp = (event: PointerEvent) => {
			const press = pressRef.current;
			pressRef.current = null;
			const does = press && pressDoes(press);
			if (does === "menu") {
				setPointed(tissueAt(event.clientX, event.clientY));
				// The controls hold back the browser's own event, and on a Mac or
				// Linux it comes before anyone knows if this is a drag.
				canvas.parentElement?.dispatchEvent(
					new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: event.clientX, clientY: event.clientY }),
				);
			}
			if (does !== "click") return;
			// Naming one - clicks don't go anywhere until it's saved or not.
			if (marking?.stage === "form") return;
			// The second click fixes the box across the slice - two on the same
			// spot is no box, so it waits for another - and the third how deep.
			if (marking?.stage === "second") {
				const at = boxAt(event.clientX, event.clientY);
				if (at && isUsable(at.box)) setMarking({ stage: "depth", first: marking.first, corner: at.corner, box: at.box });
				return;
			}
			if (marking?.stage === "depth") {
				const at = boxAt(event.clientX, event.clientY);
				setMarking({ stage: "form", box: at?.box ?? marking.box });
				return;
			}
			const at = tissueAt(event.clientX, event.clientY);
			if (!at) return;
			// The first click is a corner on the tissue, and says which slice.
			if (marking?.stage === "first") {
				setMarking({ stage: "second", first: at.corner, box: null });
				return;
			}
			// The host, with Shift: point everyone at it, rather than going there.
			if (event.shiftKey && pointing) {
				pointEveryone(at.point);
				return;
			}
			openInTwoD(at.corner.slice, at.corner.x, at.corner.y);
		};
		canvas.addEventListener("pointerdown", onDown);
		canvas.addEventListener("pointerup", onUp);
		canvas.addEventListener("pointermove", onMove);
		canvas.addEventListener("contextmenu", onAsked);
		return () => {
			cancelAnimationFrame(frame);
			canvas.removeEventListener("pointerdown", onDown);
			canvas.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("contextmenu", onAsked);
		};
	}, [
		volume,
		size,
		settings.cut,
		settings.cutPosition,
		settings.spacing,
		slideWidth,
		slideHeight,
		openInTwoD,
		pointing,
		pointEveryone,
		marking,
		setMarking,
	]);

	// Escape stops placing a marker.
	const placing = marking !== null;
	useEffect(() => {
		if (!placing) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setMarking(null);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [placing, setMarking]);

	// Yours as you place it goes out as a sketch, so others see it take shape.
	const myBox = marking && marking.stage !== "first" ? marking.box : null;
	const sentBoxRef = useRef(false);
	useEffect(() => {
		if (myBox) {
			sendSketch({ tool: "marker3d", data: { box: myBox, colour: drawColour } });
			sentBoxRef.current = true;
		} else if (sentBoxRef.current) {
			clearSketch("marker3d");
			sentBoxRef.current = false;
		}
	}, [myBox, drawColour, sendSketch, clearSketch]);
	useEffect(
		() => () => {
			if (sentBoxRef.current) clearSketch("marker3d");
		},
		[clearSketch],
	);

	// Markers in the block: every saved one that's on the map, solid in its
	// colour; anyone's part placed, dashed in theirs; yours as you place it,
	// dashed in your colour.
	useEffect(() => {
		const scene = sceneRef.current;
		if (!scene || !volume) return;
		clearGroup(scene.markers);
		const slide = { width: slideWidth, height: slideHeight };
		const draw = (box: MarkerBox, colour: string, dashed: boolean) => {
			const edges = boxEdges(box, slide, size, volume.layerSlice);
			if (edges.length === 0) return;
			const geometry = new THREE.BufferGeometry().setFromPoints(edges.map((p) => new THREE.Vector3(...p)));
			const material = dashed
				? new THREE.LineDashedMaterial({ color: new THREE.Color(colour), dashSize: 0.015, gapSize: 0.01 })
				: new THREE.LineBasicMaterial({ color: new THREE.Color(colour) });
			const lines = new THREE.LineSegments(geometry, material);
			if (dashed) lines.computeLineDistances();
			scene.markers.add(lines);
		};
		for (const { box, colour } of shownMarkers(annotations, isOnTheMap)) draw(box, colour, false);
		for (const person of others) {
			const sketch = sketchFor(person, "marker3d");
			if (sketch) draw(sketch.data.box, sketch.data.colour, true);
		}
		if (myBox) draw(myBox, drawColour, true);
		scene.render();
	}, [annotations, isOnTheMap, others, myBox, drawColour, volume, size, slideWidth, slideHeight]);

	return (
		<div className={`volume-view${locked ? " volume-view--locked" : ""}${placing ? " volume-view--marking" : ""}`}>
			<div className="volume-view-block" ref={hostRef} onContextMenu={onContextMenu} />
			{!volume && !error && (
				<div className="volume-view-status">
					Loading slices {progress.done} of {progress.total}
				</div>
			)}
			{error && <div className="volume-view-status">{error}</div>}
			{livePulse && (
				<div
					key={livePulse.id}
					ref={pulseRef}
					className="volume-view-pulse"
					style={{ "--pulse-colour": livePulse.colour } as CSSProperties}
					aria-hidden="true"
				/>
			)}
			{people.map((person) => (
				<Name
					key={person.connectionId}
					person={person}
					buttonRef={(element) => {
						if (element) labelRefs.current.set(person.connectionId, element);
						else labelRefs.current.delete(person.connectionId);
					}}
					items={nameItems({
						name: person.name,
						slice: others.find((p) => p.connectionId === person.connectionId)?.viewport?.z,
						current,
						onShow: showSlice,
						onAsk: me?.host ? () => askOne(person) : null,
					})}
					onGo={() => goTo(person)}
				/>
			))}
			{popup}
			{volume && (sharpening !== null || faceProgress) && (
				<div className="volume-view-sharpening">
					{[
						sharpening !== null && `Sharpening slice ${sharpening + 1}`,
						faceProgress && `Sharpening the cut, ${faceProgress.done} of ${faceProgress.total} slices`,
					]
						.filter(Boolean)
						.join(" - ")}
				</div>
			)}
		</div>
	);
}

export default VolumeView;
