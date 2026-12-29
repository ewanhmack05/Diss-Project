// Wire shapes for realtime-hub (see realtime-hub/README.md) plus the small
// pure bits the context and map need, kept here so they're testable.

import type OlMap from "ol/Map";
import type View from "ol/View";
import type { LineStyleName, ShapeTool } from "../annotation/Tools";
import type { ImageAdjustmentValues } from "../adjustments/adjustments";
import type { DepthView, VolumeSettings } from "../../context/SliceContext";
import type { MarkerBox } from "../depth/markers";
import { isCutAxis, type CutAxis } from "../depth/volume";

type Coord = [number, number];

interface Viewport {
	center: Coord;
	resolution: number;
	rotation: number;
	// The view box before rotation - centre ± half the screen size, in map
	// units. Turn it by `rotation` round the centre to get what's on screen.
	extent: [number, number, number, number];
	// Which slice, when the slide's a volume. Null or missing on a flat slide,
	// and from a viewer from before slices were sent.
	z?: number | null;
	// The 3D view's camera, while they're in it - see Camera. Null in 2D.
	camera?: Camera | null;
}

// A 3D view's camera, in block units: each axis as a fraction of the block,
// its middle at 0. fov is vertical, in degrees. See depth/cameras.ts.
interface Camera {
	position: [number, number, number];
	target: [number, number, number];
	fov: number;
}

interface Participant {
	connectionId: string;
	// The session's collection id - see CollectionContext.
	roomId: string;
	userId: string;
	displayName: string;
	colour: string;
	joined: string;
	// Whether they own the session, and whether they're more than view only -
	// only they get asked into counts.
	host: boolean;
	canEdit: boolean;
	// Joined from an invite link without an account - always view only, and
	// their name isn't kept anywhere once they leave (see docs/guests.md).
	guest?: boolean;
	viewport: Viewport | null;
	// What they're part way through, one per tool - see sketchFor.
	sketches: Partial<Record<SketchTool, Sketch>> | null;
	screen: Screen | null;
}

// What's on someone's screen besides the map, for Present. tabs is which
// tab each panel is on, by panel id. viewedCellCountId is a saved count
// shown on the map, viewedAnnotationId a saved annotation picked out on it. The two being edited are only for telling view-only
// watchers what the host is up to - nobody else gets put into editing.
// The hub never looks inside.
interface Screen {
	panels: string[];
	tabs: Record<string, string>;
	adjustments: ImageAdjustmentValues | null;
	viewedCellCountId: string | null;
	viewedAnnotationId: string | null;
	editingAnnotationId: string | null;
	editingCellCountId: string | null;
	// On a volume: 2D or 3D, and how the block's drawn. Null on a flat slide,
	// missing from a viewer from before this.
	depth?: DepthScreen | null;
}

interface DepthScreen {
	view: DepthView;
	settings: VolumeSettings;
}

// How everyone moves round the slide - see the hub's NavigationMode.
type NavigationMode = "free" | "follow" | "present";

// The host asking you to do something - you can always say no.
type HostRequest = { fromConnectionId: string; fromName: string } & (
	// Their viewport - with their camera when they're in 3D, and point, a spot
	// in the block they picked out (block units). See lookIn3d.
	| { kind: "look"; data: Viewport & { point?: [number, number, number] } }
	| { kind: "openPanel"; data: { panel: string } }
	// To a guest - make an account to be able to edit.
	| { kind: "edit"; data: null }
);

interface ScreenUpdate {
	connectionId: string;
	screen: Screen;
}

// Something someone is part way through drawing. The hub never looks
// inside data, it just passes it on and keeps the latest for late joiners.
type Sketch =
	| { tool: "annotation"; data: AnnotationSketch }
	| { tool: "ruler"; data: RulerSketch }
	| { tool: "cellCount"; data: CellCountSketch }
	| { tool: "marker3d"; data: MarkerSketch };

// A 3D marker part way through being placed - its box so far (slide pixels
// and slices, see depth/markers.ts) and its colour. Drawn in others' 3D views.
interface MarkerSketch {
	box: MarkerBox;
	colour: string;
}

// The host's count as it goes, for everyone watching them present. count
// is the tally - it can be more than the dots, since a count can be taken
// without placing any.
interface CellCountSketch {
	dots: { x: number; y: number; colour: string }[];
	dotSize: number;
	count: number;
	roiGeoJson: string | null;
	// The slice the count is on - see onMySlice in sketch.ts.
	slice?: number | null;
}

// A measuring line, end to end in map units. Done once they let go - it
// stays up for everyone until they clear it or start another. The distance
// isn't sent, everyone works it out from the same slide.
interface RulerSketch {
	from: Coord;
	to: Coord;
	done: boolean;
}

interface AnnotationSketch {
	shape: ShapeTool;
	colour: string;
	lineThickness: number;
	lineStyle: LineStyleName;
	geoJson: string;
}

type SketchTool = Sketch["tool"];

// Null once they finish or give up with that tool.
interface SketchUpdate {
	connectionId: string;
	tool: SketchTool;
	sketch: Sketch | null;
}

// Someone's sketch for one tool, typed for that tool.
function sketchFor<T extends SketchTool>(participant: Participant, tool: T): Extract<Sketch, { tool: T }> | null {
	const sketch = participant.sketches?.[tool];
	return sketch?.tool === tool ? (sketch as Extract<Sketch, { tool: T }>) : null;
}

// Shared docs carry raw Yjs updates, base64 on the wire.
interface DocStateWire {
	docId: string;
	instanceId: string;
	seeded: boolean;
	updates: string[];
	editors: string[];
}

interface DocState {
	instanceId: string;
	// True when the hub started the doc from our seed.
	seeded: boolean;
	updates: Uint8Array[];
	editors: string[];
}

interface DocUpdateWire {
	docId: string;
	connectionId: string;
	update: string;
}

interface DocEditors {
	docId: string;
	editors: string[];
}

interface ViewportUpdate {
	connectionId: string;
	viewport: Viewport;
}

type OpKind = "create" | "update" | "delete";
// collection is a nudge that someone's membership changed - see CollectionContext.
// annotationGroup is a group being made, renamed or deleted - see AnnotationGroupContext.
// cellCountGroup is the same for cell counts - see CellCountGroupContext.
type OpEntity = "annotation" | "cellCount" | "collection" | "annotationGroup" | "cellCountGroup";

interface AnnotationOp {
	kind: OpKind;
	entity: OpEntity;
	id: string;
	// Whole item for create, just the changed fields for update.
	data?: unknown;
}

interface StampedOp {
	seq: number;
	serverTime: string;
	connectionId: string;
	userId: string;
	op: AnnotationOp;
}

// Comparison count - see realtime-hub/README.md. Dots are null on everyone
// until it's revealed.
type CounterState = "invited" | "counting" | "submitted";

interface ComparisonDot {
	x: number;
	y: number;
}

interface Counter {
	connectionId: string;
	displayName: string;
	colour: string;
	state: CounterState;
	dots: ComparisonDot[] | null;
}

interface ComparisonSettings {
	roiGeoJson: string;
	dotSize: number;
	// Map units. Dots closer than this are the same cell.
	matchRadius: number;
	// The z-stack slice it's counted on, from 0. Null or missing on a flat slide.
	slice?: number | null;
}

interface Comparison {
	id: string;
	hostConnectionId: string;
	settings: ComparisonSettings;
	started: string;
	revealed: boolean;
	counters: Counter[];
}

// Shared count - see realtime-hub/README.md. left is someone who joined and
// went, kept so their dots still have a name.
type ContributorState = "invited" | "joined" | "left";

interface Contributor {
	connectionId: string;
	userId: string;
	displayName: string;
	colour: string;
	state: ContributorState;
}

// connectionId is whoever placed it - the hub fills it in.
interface SharedDot {
	id: string;
	x: number;
	y: number;
	colour: string;
	connectionId: string;
}

interface SharedCountSettings {
	// Null for the whole slide.
	roiGeoJson: string | null;
	dotSize: number;
	matchRadius: number;
	// As in ComparisonSettings.
	slice?: number | null;
}

interface SharedCount {
	id: string;
	hostConnectionId: string;
	settings: SharedCountSettings;
	started: string;
	contributors: Contributor[];
	dots: SharedDot[];
}

interface SharedDotAdded {
	sharedCountId: string;
	dot: SharedDot;
}

interface SharedDotRemoved {
	sharedCountId: string;
	dotId: string;
}

interface JoinResult {
	me: Participant;
	others: Participant[];
	seq: number;
	comparison: Comparison | null;
	sharedCount: SharedCount | null;
	navigation: NavigationMode;
}

// Applies someone else's op to a local list. A create for an id we already
// have is ignored rather than duplicated.
function applyOp<T extends { id: string }>(items: T[], op: AnnotationOp): T[] {
	switch (op.kind) {
		case "create":
			return items.some((item) => item.id === op.id) ? items : [...items, op.data as T];
		case "update":
			return items.map((item) => (item.id === op.id ? { ...item, ...(op.data as Partial<T>) } : item));
		case "delete":
			return items.filter((item) => item.id !== op.id);
	}
}

// The whole collection's been put back, which can be too many rows to send, so
// everyone's told once and loads it again.
function rollbackOp(collectionId: string): AnnotationOp {
	return { kind: "update", entity: "collection", id: collectionId, data: { rolledBack: true } };
}

function isRollbackOp(op: AnnotationOp): boolean {
	return op.entity === "collection" && !!op.data && typeof op.data === "object" && "rolledBack" in op.data;
}

// A session's shared presets have changed, so everyone loads them again.
function presetsOp(collectionId: string): AnnotationOp {
	return { kind: "update", entity: "collection", id: collectionId, data: { presets: true } };
}

function isPresetsOp(op: AnnotationOp): boolean {
	return op.entity === "collection" && !!op.data && typeof op.data === "object" && "presets" in op.data;
}

// What someone can actually see, as a closed ring: their unrotated box
// turned by their rotation round the centre. Same maths OL uses for its own
// rotated viewport. Starts at their top-left.
function viewportRing({ center, rotation, extent }: Viewport): Coord[] {
	const [cx, cy] = center;
	const cos = Math.cos(rotation);
	const sin = Math.sin(rotation);
	const turn = ([x, y]: Coord): Coord => {
		const dx = x - cx;
		const dy = y - cy;
		return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
	};
	const [minX, minY, maxX, maxY] = extent;
	const topLeft = turn([minX, maxY]);
	return [topLeft, turn([maxX, maxY]), turn([maxX, minY]), turn([minX, minY]), topLeft];
}

// Whether someone's box is on: what you picked for them, otherwise on in a
// small session and off in a large one (see sessionSize.ts) - past the
// editors there'd be a box per person all over the slide.
function viewportShown(userId: string, shown: Record<string, boolean>, large: boolean): boolean {
	return shown[userId] ?? !large;
}

// What you'd picked, as kept for a reload. Anything that isn't a yes or no
// for someone is dropped, and a broken one is nothing picked.
function pickedBoxes(saved: string | null): Record<string, boolean> {
	try {
		const parsed: unknown = saved ? JSON.parse(saved) : null;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
		return Object.fromEntries(Object.entries(parsed).filter(([, on]) => typeof on === "boolean"));
	} catch {
		return {};
	}
}

// In Follow and Present everyone's looking at the same place, so the boxes
// (and cameras, in 3D) would just sit on top of it. The host has no leader to
// follow but is leading. Break away from Follow and they come back, since
// you're looking round on your own again.
function viewportsHidden(mode: NavigationMode, host: boolean, following: boolean): boolean {
	return following || (host && mode !== "free");
}

// How someone's box is drawn. Pointing at a name shows that person's box
// picked out - even if it's off - and fades everyone else's. Pointing at
// someone with no box on the map (gone since, or not sent one yet) changes
// nothing.
type ViewportDisplay = "hidden" | "normal" | "pointed" | "faded";

function viewportDisplay(
	userId: string,
	pointedAt: string | null,
	shown: Record<string, boolean>,
	large: boolean,
	others: Participant[],
): ViewportDisplay {
	const on = viewportShown(userId, shown, large);
	const pointing = pointedAt !== null && others.some((p) => p.userId === pointedAt && p.viewport);
	if (!pointing) return on ? "normal" : "hidden";
	if (userId === pointedAt) return "pointed";
	return on ? "faded" : "hidden";
}

// Builds a Viewport from an OL view's state and the map's pixel size.
function viewportFrom(center: Coord, resolution: number, rotation: number, size: Coord): Viewport {
	const halfWidth = (size[0] * resolution) / 2;
	const halfHeight = (size[1] * resolution) / 2;
	return {
		center,
		resolution,
		rotation,
		extent: [center[0] - halfWidth, center[1] - halfHeight, center[0] + halfWidth, center[1] + halfHeight],
	};
}

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

// Null when nobody who can edit has it open yet, so there's nothing to watch.
function docStateFromWire(wire: DocStateWire | null): DocState | null {
	if (!wire) return null;
	return {
		instanceId: wire.instanceId,
		seeded: wire.seeded,
		updates: wire.updates.map(fromBase64),
		editors: wire.editors,
	};
}

// Calls onMove whenever the view pans, zooms, rotates or the map resizes.
// Listens to the per-property events, not the view's 'change' - OL only
// fires that when an interaction starts or ends, so a drag would go quiet
// until the mouse was released. Returns an unsubscribe.
function watchView(view: View, map: OlMap, onMove: () => void): () => void {
	const viewEvents = ["change:center", "change:resolution", "change:rotation"] as const;
	viewEvents.forEach((type) => view.on(type, onMove));
	map.on("change:size", onMove);
	return () => {
		viewEvents.forEach((type) => view.un(type, onMove));
		map.un("change:size", onMove);
	};
}

// The host everyone follows - the first of their connections that has
// said where it is.
function leaderOf(others: Participant[]): Participant | null {
	return others.find((p) => p.host && p.viewport) ?? null;
}

// Where to put your view to see roughly what the host sees. Screens differ,
// so it's fitted rather than copied - the host's whole view fits on yours,
// at their rotation.
function followView(host: Viewport, size: [number, number]): Pick<Viewport, "center" | "resolution" | "rotation"> {
	const [minX, minY, maxX, maxY] = host.extent;
	const resolution = Math.max((maxX - minX) / size[0], (maxY - minY) / size[1]);
	return { center: host.center, resolution: Number.isFinite(resolution) && resolution > 0 ? resolution : host.resolution, rotation: host.rotation };
}

// What following does about the slice, each time the host's or yours
// changes. hostBefore is the host's slice the last time this was asked - a
// change in it means the host moved, otherwise it's you that did. In Follow,
// stepping away yourself breaks it, as panning does; in Present it puts you
// back.
type SliceFollow = "stay" | "go" | "break";

function followSlice(host: number | null | undefined, mine: number, hostBefore: number | null, locked: boolean): SliceFollow {
	if (host === null || host === undefined || host === mine) return "stay";
	if (host !== hostBefore) return "go";
	return locked ? "go" : "break";
}

// Whether someone's looking at the block in 3D, from what their screen says.
function inThreeD(participant: Pick<Participant, "screen">): boolean {
	return participant.screen?.depth?.view === "3d";
}

// The host's 2D or 3D and block settings, when they're yours to take: only
// while they present, only on a volume, and only from a viewer that sends them.
function hostDepth(hostScreen: Screen | null, presenting: boolean, volume: boolean): DepthScreen | null {
	if (!presenting || !volume) return null;
	const depth = hostScreen?.depth;
	return depth ? { ...depth, settings: { ...depth.settings, cut: knownCut(depth.settings.cut) } } : null;
}

// A cut this viewer has - a host on an older one can still send a Z cut,
// which is gone, so it's taken as no cut.
function knownCut(cut: unknown): CutAxis {
	return isCutAxis(cut) ? cut : "none";
}

// Under Follow, the host's cut and where it is - what changes where you look
// into the block, unlike opacity or the gap, which stay yours. Null unless
// you're following someone who's on a volume and says.
function followedCut(
	leaderScreen: Screen | null | undefined,
	mode: NavigationMode,
	following: boolean,
	volume: boolean,
): Pick<DepthScreen["settings"], "cut" | "cutPosition"> | null {
	if (mode !== "follow" || !following || !volume) return null;
	const settings = leaderScreen?.depth?.settings;
	return settings ? { cut: knownCut(settings.cut), cutPosition: settings.cutPosition } : null;
}

// A "look here" that's for the 3D view: where to put your camera, what to
// pulse, and which slice. The point is the spot they picked, or the middle of
// what they're looking at. Null for a look from 2D, on a flat slide, or with
// anything that isn't numbers where numbers should be.
interface LookIn3d {
	camera: Camera;
	point: [number, number, number];
	slice: number | null;
}

const isPoint = (p: unknown): p is [number, number, number] =>
	Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === "number" && Number.isFinite(v));

function lookIn3d(data: unknown, volume: boolean): LookIn3d | null {
	if (!volume || typeof data !== "object" || data === null) return null;
	const { camera, point, z } = data as { camera?: unknown; point?: unknown; z?: unknown };
	if (typeof camera !== "object" || camera === null) return null;
	const { position, target, fov } = camera as Partial<Camera>;
	if (!isPoint(position) || !isPoint(target) || typeof fov !== "number" || !(fov > 0 && fov < 180)) return null;
	return {
		camera: { position, target, fov },
		point: isPoint(point) ? point : target,
		slice: typeof z === "number" && Number.isInteger(z) && z >= 0 ? z : null,
	};
}

// What someone's box says about their slice: nothing when you're on the same
// one, or either of you isn't on a volume. Slices are shown from 1.
function sliceNote(theirs: number | null | undefined, mine: number, volume: boolean): string | null {
	if (!volume || theirs === null || theirs === undefined || theirs === mine) return null;
	return `slice ${theirs + 1}`;
}

type ViewState = Pick<Viewport, "center" | "resolution" | "rotation">;

// Whether the view is still where following put it - so something else
// nudging it to the same place (a rotation round-tripped through degrees,
// say) doesn't count as moving away. Rotation is compared round the circle.
function sameView(a: ViewState, b: ViewState): boolean {
	const near = (x: number, y: number) => Math.abs(x - y) <= b.resolution / 2;
	const turn = Math.abs(a.rotation - b.rotation) % (2 * Math.PI);
	return (
		near(a.center[0], b.center[0]) &&
		near(a.center[1], b.center[1]) &&
		Math.abs(a.resolution / b.resolution - 1) < 1e-6 &&
		Math.min(turn, 2 * Math.PI - turn) < 1e-6
	);
}

// Panels that never follow the host - RealTime and Collections are everyone's own.
const UNSHARED_PANELS = ["realtime", "collections"];

// What changed between two lists of the host's open panels.
function panelChanges(before: string[], after: string[]): { open: string[]; close: string[] } {
	const shared = (panels: string[]) => panels.filter((p) => !UNSHARED_PANELS.includes(p));
	const was = shared(before);
	const now = shared(after);
	return { open: now.filter((p) => !was.includes(p)), close: was.filter((p) => !now.includes(p)) };
}

// Tabs the host has moved to since last time, by panel.
function tabChanges(before: Record<string, string>, after: Record<string, string>): [string, string][] {
	return Object.entries(after).filter(([panel, tab]) => !UNSHARED_PANELS.includes(panel) && before[panel] !== tab);
}

// Calls fn at most once per `ms`, always with the latest args - the last
// call in a burst is never dropped, so others end up where you stopped.
function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
	let last = 0;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: A | null = null;

	const flush = () => {
		timer = null;
		last = Date.now();
		if (pending) {
			const args = pending;
			pending = null;
			fn(...args);
		}
	};

	const throttled = (...args: A) => {
		pending = args;
		if (timer) return;
		const wait = ms - (Date.now() - last);
		if (wait <= 0) flush();
		else timer = setTimeout(flush, wait);
	};
	throttled.cancel = () => {
		if (timer) clearTimeout(timer);
		timer = null;
		pending = null;
	};
	// Sends whatever's waiting now rather than at the end of the window.
	throttled.flush = () => {
		if (timer) clearTimeout(timer);
		flush();
	};
	return throttled;
}

// Calls fn once calls stop for `ms`, with the latest args. flush() runs a
// waiting call straight away, for when the caller is about to go away.
function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: A | null = null;

	const run = () => {
		timer = null;
		if (!pending) return;
		const args = pending;
		pending = null;
		fn(...args);
	};

	const debounced = (...args: A) => {
		pending = args;
		if (timer) clearTimeout(timer);
		timer = setTimeout(run, ms);
	};
	debounced.flush = () => {
		if (timer) clearTimeout(timer);
		run();
	};
	debounced.cancel = () => {
		if (timer) clearTimeout(timer);
		timer = null;
		pending = null;
	};
	return debounced;
}

export {
	sketchFor,
	leaderOf,
	followView,
	followSlice,
	sliceNote,
	inThreeD,
	hostDepth,
	followedCut,
	knownCut,
	lookIn3d,
	sameView,
	panelChanges,
	tabChanges,
	applyOp,
	rollbackOp,
	isPresetsOp,
	presetsOp,
	isRollbackOp,
	viewportRing,
	viewportShown,
	pickedBoxes,
	viewportsHidden,
	viewportDisplay,
	viewportFrom,
	watchView,
	throttle,
	debounce,
	toBase64,
	fromBase64,
	docStateFromWire,
};
export type {
	Viewport,
	Camera,
	ViewportDisplay,
	ViewState,
	SliceFollow,
	Participant,
	NavigationMode,
	Screen,
	DepthScreen,
	LookIn3d,
	ScreenUpdate,
	HostRequest,
	Sketch,
	MarkerSketch,
	AnnotationSketch,
	RulerSketch,
	CellCountSketch,
	SketchUpdate,
	SketchTool,
	DocState,
	DocStateWire,
	DocUpdateWire,
	DocEditors,
	ViewportUpdate,
	OpKind,
	OpEntity,
	AnnotationOp,
	StampedOp,
	JoinResult,
	CounterState,
	ComparisonDot,
	Counter,
	ComparisonSettings,
	Comparison,
	ContributorState,
	Contributor,
	SharedDot,
	SharedCountSettings,
	SharedCount,
	SharedDotAdded,
	SharedDotRemoved,
};
