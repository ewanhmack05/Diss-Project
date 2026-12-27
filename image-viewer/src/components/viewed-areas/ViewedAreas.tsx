import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type Map from "ol/Map";
import type { Extent } from "ol/extent";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import ImageCanvasSource from "ol/source/ImageCanvas";
import Icon from "../../icons/Icon";
import eyeSvg from "../../icons/eye.svg?raw";
import wholeSlideSvg from "../../icons/whole-slide.svg?raw";
import { useAuthContext } from "../../context/AuthContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useReviewContext } from "../../context/ReviewContext";
import type { Overview } from "../open-layers/OpenLayers";
import { useRightClickMenu, useRightClickMenuOn } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import { viewportFrom } from "../realtime/realtime";
import { EVERYONE, seenBy } from "./review";
import { savedAreas, SYNC_EVERY_MS, type SavedAreas } from "./savedAreas";
import { tissueCells, viewedTissuePercent } from "./tissue";
import { overviewItems, reviewItems } from "./viewedAreasMenus";
import { emptyMask, LOOK_EVERY_MS, LOOKS, reveal, shade, shadeBlock, viewedResolution, VIEWED_MAGNIFICATION, type Look, type ViewedMask } from "./viewedMask";

interface SlideDetails {
	id: string;
	url: string;
	width: number;
	height: number;
	objectivePower: number | null;
	mppX: number | null;
	kind?: "brightfield" | "fluorescence" | null;
}

// One slide's, for one person. Nothing's saved for a guest.
interface Areas {
	mask: ViewedMask;
	saved: SavedAreas | null;
}

interface ViewedAreasProps {
	storeUrl: string;
	mapRef: RefObject<Map | null>;
	overviewRef: RefObject<Overview | null>;
	// The slide that's on the map, which isn't yet the one asked for while a
	// change of slide loads. Viewed areas are kept by its address.
	slideRef: RefObject<SlideDetails | null>;
	// Goes up when the map's built and on every change of slide.
	mapVersion: number;
	// Off for a volume - which slice was viewed isn't tracked.
	active: boolean;
}

const SHROUD_RGB = [18, 22, 32];
const SHROUD_OPACITY = 0.65;
// Lighter on the slide itself, so what they missed can still be looked at.
const REVIEW_OPACITY = 0.45;

// Screen pixels between the points checked for a panel over the slide. Each
// one costs about 10µs, eight times a second, so closer together drops frames.
const COVER_STEP = 64;

// Whether the slide is what shows at each point of a grid over the map - not
// a panel, a dialog or the overview.
function uncoveredNow(map: Map, [width, height]: number[]): Look["uncovered"] {
	const viewport = map.getViewport();
	const { left, top } = viewport.getBoundingClientRect();
	const columns = Math.ceil(width / COVER_STEP);
	const rows = Math.ceil(height / COVER_STEP);
	const open = new Uint8Array(columns * rows);
	for (let row = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++) {
			const x = Math.min(width - 1, (column + 0.5) * COVER_STEP);
			const y = Math.min(height - 1, (row + 0.5) * COVER_STEP);
			const on = document.elementFromPoint(left + x, top + y);
			if (on && viewport.contains(on) && !on.closest(".ol-overlaycontainer-stopevent")) open[row * columns + column] = 1;
		}
	}
	return (x, y) => open[Math.min(rows - 1, Math.floor(y / COVER_STEP)) * columns + Math.min(columns - 1, Math.floor(x / COVER_STEP))] === 1;
}

// The dark over what hasn't been viewed, as a layer straight on top of the slide.
function addShroud(map: Map, slide: SlideDetails, mask: ViewedMask, opacity: number): { redraw: () => void; remove: () => void } {
	// By how many cells share a pixel. Made when it's first drawn.
	const shrouds = new globalThis.Map<number, HTMLCanvasElement>();
	const source = new ImageCanvasSource({
		canvasFunction: (extent: Extent, resolution, pixelRatio, size) => {
			const canvas = document.createElement("canvas");
			canvas.width = Math.ceil(size[0]);
			canvas.height = Math.ceil(size[1]);
			const context = canvas.getContext("2d");
			if (!context) return canvas;
			context.scale(pixelRatio / resolution, pixelRatio / resolution);
			context.translate(-extent[0], extent[3]);
			context.beginPath();
			context.rect(0, 0, slide.width, slide.height);
			context.clip();
			const block = shadeBlock(mask, resolution);
			const shroud = shrouds.get(block) ?? painted(mask, block);
			shrouds.set(block, shroud);
			context.drawImage(shroud, 0, 0, shroud.width * block * mask.cell, shroud.height * block * mask.cell);
			return canvas;
		},
	});
	const layer = new ImageLayer({ source, opacity });
	const layers = map.getLayers();
	const drawn = layers.getArray().findIndex((l) => l instanceof VectorLayer);
	layers.insertAt(drawn < 0 ? layers.getLength() : drawn, layer);
	return {
		redraw: () => {
			shrouds.clear();
			source.changed();
		},
		remove: () => {
			map.removeLayer(layer);
			layer.dispose();
		},
	};
}

function areasKey(userId: string, slide: SlideDetails): string {
	return `${userId} ${slide.url}`;
}

function painted(mask: ViewedMask, block: number): HTMLCanvasElement {
	const { width, height, cover } = shade(mask, block);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) return canvas;
	const image = context.createImageData(width, height);
	const [red, green, blue] = SHROUD_RGB;
	for (let i = 0; i < cover.length; i++) {
		image.data[i * 4] = red;
		image.data[i * 4 + 1] = green;
		image.data[i * 4 + 2] = blue;
		image.data[i * 4 + 3] = Math.round(cover[i] * 255);
	}
	context.putImageData(image, 0, 0);
	return canvas;
}

// The slide drawn small, one pixel to a cell of its mask, to find the tissue.
async function loadTissue(slide: SlideDetails, mask: ViewedMask): Promise<Uint8Array> {
	const response = await fetch(`${slide.url}/thumbnail.jpg?width=${mask.columns}`);
	if (!response.ok) throw new Error(`${response.status} for the thumbnail of ${slide.url}`);
	const bitmap = await createImageBitmap(await response.blob());
	const canvas = document.createElement("canvas");
	canvas.width = mask.columns;
	canvas.height = mask.rows;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("no 2D canvas");
	// The last row and column can hang over the slide's edge, which is glass.
	context.fillStyle = "#fff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(bitmap, 0, 0, slide.width / mask.cell, slide.height / mask.cell);
	bitmap.close();
	return tissueCells(context.getImageData(0, 0, canvas.width, canvas.height).data);
}

// The shroud over the overview: dark where you haven't been yet, lifting as
// you go. Your own, and saved so it carries on next time. It keeps track
// whether it's showing or not. Shows someone else's instead while a session's
// host has them picked. See docs/viewed-areas.md.
function ViewedAreas({ storeUrl, mapRef, overviewRef, slideRef, mapVersion, active }: ViewedAreasProps) {
	const [on, setOn] = useState(false);
	const [whole, setWhole] = useState(false);
	const [overview, setOverview] = useState<Overview | null>(null);
	const [percent, setPercent] = useState<string | null>(null);
	const { user, authFetch } = useAuthContext();
	const { session } = useCollectionContext();
	const { source } = useImageViewerContext();
	// A session's host looking at what someone in it has viewed.
	const { canReview, areas, picked: reviewing, pick, watching, tissue, setTissue } = useReviewContext();
	const emit = useEmitEvent();
	const emitRef = useRef(emit);
	const userIdRef = useRef(user.id);
	// In a layout effect so it's changed before the last person's cleanup below runs.
	useLayoutEffect(() => {
		emitRef.current = emit;
		userIdRef.current = user.id;
	});
	// By person and slide.
	const areasRef = useRef(new globalThis.Map<string, Areas>());
	const tissueRef = useRef(new globalThis.Map<string, Uint8Array>());
	const redrawRef = useRef<(() => void) | null>(null);
	const showing = on && active;

	useEffect(() => setOverview(overviewRef.current), [overviewRef, mapVersion]);

	useEffect(() => {
		const map = mapRef.current;
		const details = slideRef.current;
		if (!map || !details || !active) return;

		const key = areasKey(user.id, details);
		const areas = areasRef.current.get(key) ?? startAreas();
		areasRef.current.set(key, areas);
		const { mask, saved } = areas;

		function startAreas(): Areas {
			const mask = emptyMask(details!.width, details!.height);
			if (user.guest) return { mask, saved: null };
			return {
				mask,
				saved: savedAreas({
					authFetch,
					baseUrl: storeUrl,
					slideId: details!.id,
					mask,
					onLoaded: () => redrawRef.current?.(),
					onError: () => emitRef.current("viewed-areas:save-error", { slideId: details!.id }),
				}),
			};
		}
		const furthestOut = viewedResolution(details.objectivePower, details.mppX);
		let looks: Look[] = [];
		// Blurry tiles on their way in aren't the slide yet.
		let loading = false;
		const onLoadStart = () => {
			loading = true;
		};
		const onLoadEnd = () => {
			loading = false;
		};
		map.on("loadstart", onLoadStart);
		map.on("loadend", onLoadEnd);

		const timer = setInterval(() => {
			const view = map.getView();
			const center = view.getCenter();
			const resolution = view.getResolution();
			const size = map.getSize();
			if (document.hidden || !center || !size || resolution === undefined || resolution > furthestOut) {
				looks = [];
				return;
			}
			if (loading) return;
			const viewport = viewportFrom([center[0], center[1]], resolution, view.getRotation(), [size[0], size[1]]);
			looks = [...looks, { viewport, uncovered: uncoveredNow(map, size) }].slice(-LOOKS);
			if (looks.length === LOOKS && reveal(mask, looks)) redrawRef.current?.();
		}, LOOK_EVERY_MS);

		// Someone else could be signed in by the time these run, and it isn't theirs.
		const stillMe = () => userIdRef.current === user.id;
		const sync = () => {
			if (stillMe()) void saved?.sync();
		};
		const flush = () => {
			if (stillMe()) saved?.flush();
		};
		sync();
		const syncTimer = setInterval(sync, SYNC_EVERY_MS);
		window.addEventListener("pagehide", flush);

		return () => {
			clearInterval(syncTimer);
			window.removeEventListener("pagehide", flush);
			flush();
			clearInterval(timer);
			map.un("loadstart", onLoadStart);
			map.un("loadend", onLoadEnd);
		};
	}, [mapRef, slideRef, mapVersion, active, user.id, user.guest, authFetch, storeUrl]);

	// Fluorescence is bright on black, so this can't tell its tissue. The
	// shroud's still right without a number, so a failed load just has none.
	const wantsTissue = active && (showing || watching);
	useEffect(() => {
		const details = slideRef.current;
		if (!wantsTissue || !details || details.kind !== "brightfield") return;
		const { id: slideId, url } = details;
		const found = tissueRef.current.get(url);
		if (found) {
			setTissue({ slideId, cells: found });
			return;
		}
		let stopped = false;
		loadTissue(details, emptyMask(details.width, details.height))
			.then((cells) => {
				tissueRef.current.set(url, cells);
				if (!stopped) setTissue({ slideId, cells });
			})
			.catch((error: unknown) => console.warn("Couldn't find the tissue on this slide", error));
		return () => {
			stopped = true;
		};
	}, [slideRef, mapVersion, wantsTissue, setTissue]);

	// Yours, or whoever's is being reviewed - theirs is on the slide as well, to
	// look closer at what they missed.
	useEffect(() => {
		const overview = overviewRef.current;
		const map = mapRef.current;
		const details = slideRef.current;
		if (!overview || !map || !details || !active || !(showing || reviewing)) return;
		// Still loading the slide the session's on.
		if (reviewing && details.id !== source.slideId) return;
		const own = areasRef.current.get(areasKey(user.id, details))?.mask;
		let mask = own;
		if (reviewing) {
			if (!areas) return;
			const empty = emptyMask(details.width, details.height);
			mask = { ...empty, seen: seenBy(areas, reviewing, empty.columns, empty.rows) };
		}
		if (!mask) return;
		const { seen } = mask;

		// Over the slide, under other people's boxes and everything drawn.
		const shrouds = [addShroud(overview.map, details, mask, SHROUD_OPACITY)];
		if (reviewing) shrouds.push(addShroud(map, details, mask, REVIEW_OPACITY));
		const showPercent = () => setPercent(tissue && viewedTissuePercent(seen, tissue));
		showPercent();
		if (!reviewing) {
			redrawRef.current = () => {
				for (const shroud of shrouds) shroud.redraw();
				showPercent();
			};
		}
		return () => {
			redrawRef.current = null;
			for (const shroud of shrouds) shroud.remove();
		};
	}, [mapRef, overviewRef, slideRef, mapVersion, active, showing, reviewing, areas, tissue, source.slideId, user.id]);

	const shroudOn = showing || !!reviewing;
	// Its button goes with them, so the overview goes back to following you.
	const [shroudBefore, setShroudBefore] = useState(shroudOn);
	if (shroudOn !== shroudBefore) {
		setShroudBefore(shroudOn);
		if (!shroudOn) setWhole(false);
	}
	useEffect(() => overviewRef.current?.showWholeSlide(whole), [overviewRef, mapVersion, whole]);

	const member = session?.members.find((m) => m.userId === reviewing);
	const who = reviewing === EVERYONE ? "Everyone" : reviewing === user.id ? "You" : member?.displayName || reviewing;
	const missed = reviewing === EVERYONE ? "nobody has viewed it" : reviewing === user.id ? "you haven't viewed it" : `${who} hasn't viewed it`;
	const tissueText = `${reviewing ? `${who}: ` : ""}${percent} of tissue viewed`;

	const copyText = useCopyText();
	const review = canReview && session ? reviewItems({ members: session.members, myId: user.id, picked: reviewing, onPick: pick }) : [];
	const overviewPopup = useRightClickMenuOn(
		overview?.element?.querySelector<HTMLElement>(".ol-overviewmap-map") ?? null,
		"Options for the overview",
		overviewItems({ whole: shroudOn ? null : whole, onWhole: setWhole, review }),
	);
	const reviewMenu = useRightClickMenu("Options for viewed areas", (target) => (target.closest("button") ? [] : review));
	const tissueMenu = useRightClickMenu("Options for tissue viewed", [{ label: "Copy", onSelect: () => copyText(tissueText, "the tissue viewed") }]);

	if (!overview?.slot || !overview.element || !active) return overviewPopup;
	const label = showing ? "Hide viewed areas" : "Show viewed areas";
	const buttons = createPortal(
		<>
			{shroudOn && (
				<button
					type="button"
					className="viewed-areas-button"
					aria-label="Whole slide"
					aria-pressed={whole}
					title={whole ? "Follow where you are" : "Show the whole slide, to see what's left"}
					onClick={() => setWhole(!whole)}
				>
					<Icon svg={wholeSlideSvg} size={16} />
				</button>
			)}
			{/* The note on the slide is what stops a review. */}
			{!reviewing && (
				<button
					type="button"
					className="viewed-areas-button"
					aria-label="Viewed areas"
					aria-pressed={showing}
					title={`${label} - what's been on screen at x${VIEWED_MAGNIFICATION} or closer`}
					onClick={() => setOn(!on)}
				>
					<Icon svg={eyeSvg} size={16} />
				</button>
			)}
		</>,
		overview.slot,
	);
	return (
		<>
			{buttons}
			{overviewPopup}
			{reviewMenu.popup}
			{tissueMenu.popup}
			{reviewing && (
				<div className="viewed-areas-review" onContextMenu={reviewMenu.onContextMenu}>
					<span role="status">{areas ? `Dimmed: ${missed}` : "Loading what's been viewed…"}</span>
					<button type="button" onClick={() => pick(null)}>
						Stop showing
					</button>
				</div>
			)}
			{shroudOn &&
				percent &&
				createPortal(
					<p className="viewed-areas-tissue" title="Tissue is found by its colour, so very pale tissue can be missed" onContextMenu={tissueMenu.onContextMenu}>
						{tissueText}
					</p>,
					overview.element,
				)}
		</>
	);
}

export default ViewedAreas;
