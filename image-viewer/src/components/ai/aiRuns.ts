import type { CellOverlay } from "../cell-overlay/cellOverlay";

// What the hub sends, as in docs/live-detection.md.
interface RunClass {
	name: string;
	colour: string;
}

interface RunStart {
	runId: string;
	slideId: string;
	totalBatches: number;
	model: string;
	classifier: string;
	classes: RunClass[];
	startedAt: number;
	// What an area run was limited to: flat slide pixels, y down.
	area?: number[] | null;
	// How many sections a run on a z-stack covers.
	slices?: number | null;
}

interface DetectedBatch {
	runId: string;
	index: number;
	done: number;
	// [classIndex, x0, y0, x1, y1, ...] in slide pixels, y down.
	cells: number[][];
	detectedAt: number;
	sentAt?: number;
	receivedAt: number;
	// Which slice it's on, for a run on a z-stack.
	slice?: number | null;
}

interface RunEnd {
	runId: string;
	finishedAt: number;
	failed: boolean;
	cells: number | null;
}

interface RunSnapshot {
	run: RunStart;
	// Batches the hub has had. Fetched separately, see AiRunsContext.
	done: number;
	finished: RunEnd | null;
	truncated: boolean;
}

// A cell's outline in map space (y up), flat and open: [x0, y0, x1, y1, ...].
// Flat because a whole slide is a million cells, and an [x, y] array per
// point cost more memory than the map's own copy of them.
type Outline = number[];

interface BatchTiming {
	index: number;
	cells: number;
	detectedAt: number;
	sentAt?: number;
	receivedAt: number;
	// When the map first drew it, by the hub's clock. Not set for batches that
	// weren't live for you.
	shownAt?: number;
	// Done before you were watching, while the tab was hidden (browsers don't
	// draw then), or on a slice you weren't on.
	backlog: boolean;
	slice?: number | null;
}

type RunStatus = "running" | "finished" | "failed" | "file";

// One detector run on this slide, live or from a file. The cell lists grow
// in place as batches come in - copying them each time would cost more than
// the drawing - so anything that wants to know about a change watches the
// context's version, not this object.
interface AiRun {
	id: string;
	slideId: string;
	source: "live" | "file";
	fileName: string | null;
	model: string | null;
	classifier: string | null;
	startedAt: number | null;
	finishedAt: number | null;
	totalBatches: number | null;
	status: RunStatus;
	// As in RunStart. Null for the whole slide.
	area: number[] | null;
	classes: RunClass[];
	// cells[classIndex][cell] is that cell's outline.
	cells: Outline[][];
	// The same outlines by slice, bySlice[slice][classIndex][cell], for a run on
	// a z-stack. Null on a flat slide, or for a run that isn't tied to slices.
	bySlice: Outline[][][] | null;
	timings: BatchTiming[];
	// Batches this browser has, by index.
	seen: Set<number>;
	// Batches detected, which is more than seen until the earlier ones are fetched.
	done: number;
	fetching: boolean;
	truncated: boolean;
	// Cells left after the detector removed ones counted twice, once it's done.
	cleanedCells: number | null;
	skipped: number;
}

function liveRun(start: RunStart): AiRun {
	return {
		id: start.runId,
		slideId: start.slideId,
		source: "live",
		fileName: null,
		model: start.model,
		classifier: start.classifier,
		startedAt: start.startedAt,
		finishedAt: null,
		totalBatches: start.totalBatches,
		status: "running",
		area: start.area ?? null,
		classes: start.classes,
		cells: start.classes.map(() => []),
		bySlice: start.slices ? Array.from({ length: start.slices }, () => start.classes.map(() => [])) : null,
		timings: [],
		seen: new Set(),
		done: 0,
		fetching: false,
		truncated: false,
		cleanedCells: null,
		skipped: 0,
	};
}

// A cell as the hub sends it as an outline, or null if it's broken.
function outlineOf(cell: number[]): Outline | null {
	if (cell.length < 7 || cell.length % 2 === 0) return null;
	const outline: Outline = new Array(cell.length - 1);
	for (let i = 1; i < cell.length; i += 2) {
		outline[i - 1] = cell[i];
		outline[i] = -cell[i + 1];
	}
	return outline;
}

// A GeoJSON ring (map space, closed) as an outline. Holes are left out:
// nuclei don't have them.
function outlineOfRing(ring: number[][]): Outline {
	const last = ring[ring.length - 1];
	const n = ring.length > 1 && ring[0][0] === last[0] && ring[0][1] === last[1] ? ring.length - 1 : ring.length;
	const outline: Outline = new Array(n * 2);
	for (let i = 0; i < n; i++) {
		outline[i * 2] = ring[i][0];
		outline[i * 2 + 1] = ring[i][1];
	}
	return outline;
}

// Outlines as one MultiPolygon's flat coordinates and ends, each ring closed.
function flatPolygons(outlines: Outline[]): { flat: number[]; ends: number[][] } {
	const flat: number[] = [];
	const ends: number[][] = [];
	for (const o of outlines) {
		for (let i = 0; i < o.length; i++) flat.push(o[i]);
		flat.push(o[0], o[1]);
		ends.push([flat.length]);
	}
	return { flat, ends };
}

// Adds a batch's cells. False for one it already has, or another run's.
function addBatch(run: AiRun, batch: DetectedBatch, backlog = false): boolean {
	if (batch.runId !== run.id || run.seen.has(batch.index)) return false;
	run.seen.add(batch.index);
	// The hub's own count starts again if it restarts mid-run.
	run.done = Math.max(run.done, batch.done, run.seen.size);
	const onSlice = run.bySlice?.[batch.slice ?? -1];
	for (const cell of batch.cells) {
		const outline = outlineOf(cell);
		const into = run.cells[cell[0]];
		if (!outline || !into) continue;
		into.push(outline);
		onSlice?.[cell[0]].push(outline);
	}
	run.timings.push({
		index: batch.index,
		cells: batch.cells.length,
		detectedAt: batch.detectedAt,
		sentAt: batch.sentAt,
		receivedAt: batch.receivedAt,
		backlog,
		slice: batch.slice,
	});
	return true;
}

function finishRun(run: AiRun, end: RunEnd): void {
	if (end.runId !== run.id) return;
	run.status = end.failed ? "failed" : "finished";
	run.finishedAt = end.finishedAt;
	run.cleanedCells = end.cells;
}

// The run as the hub has it now. Added to the one already here after a lost
// connection, so what this browser had isn't thrown away.
function runFromSnapshot(snapshot: RunSnapshot, had?: AiRun): AiRun {
	const run = had ?? liveRun(snapshot.run);
	run.done = Math.max(run.done, snapshot.done);
	run.truncated = snapshot.truncated;
	if (snapshot.finished) finishRun(run, snapshot.finished);
	return run;
}

// Batches detected that this browser doesn't have.
function missing(run: AiRun): number {
	return run.done - run.seen.size;
}

// What cellvit_to_app.py records about the run in the file, if it did.
interface FileRunDetails {
	runId?: string;
	model?: string;
	classifier?: string;
	startedAt?: number;
	finishedAt?: number;
	area?: number[];
}

function fileRun(overlay: CellOverlay, slideId: string, details: FileRunDetails, id: string): AiRun {
	return {
		id: details.runId ?? id,
		slideId,
		source: "file",
		fileName: overlay.fileName,
		model: details.model ?? null,
		classifier: details.classifier ?? null,
		startedAt: details.startedAt ?? null,
		finishedAt: details.finishedAt ?? null,
		totalBatches: null,
		status: "file",
		area: details.area ?? null,
		classes: overlay.classes.map(({ name, colour }) => ({ name, colour })),
		cells: overlay.classes.map((c) => c.cells.map((rings) => outlineOfRing(rings[0]))),
		bySlice: null,
		timings: [],
		seen: new Set(),
		done: 0,
		fetching: false,
		truncated: false,
		cleanedCells: null,
		skipped: overlay.skipped,
	};
}

// With picked, only the cells of those classes.
function cellsIn(run: AiRun, picked?: ReadonlySet<number>): number {
	return picked ? countOf(run.cells.filter((_, i) => picked.has(i))) : countOf(run.cells);
}

function countOf(cells: Outline[][]): number {
	return cells.reduce((sum, list) => sum + list.length, 0);
}

// What to draw of a run with this slice showing. One that isn't tied to
// slices is on all of them.
function cellsOn(run: AiRun, slice: number): Outline[][] {
	return run.bySlice ? (run.bySlice[slice] ?? run.classes.map(() => [])) : run.cells;
}

// Batches done so far, 0 to 1. A file is all there is.
function progress(run: AiRun): number {
	if (run.status !== "running" || !run.totalBatches) return 1;
	return Math.min(1, run.done / run.totalBatches);
}

// Milliseconds left at the rate so far, or null before there's a rate.
function timeLeft(run: AiRun, now: number): number | null {
	if (run.status !== "running" || !run.totalBatches || run.startedAt === null || run.done === 0) return null;
	const perBatch = (now - run.startedAt) / run.done;
	return Math.max(0, Math.round(perBatch * (run.totalBatches - run.done)));
}

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// How far the hub's clock is ahead of this one, from asking it the time: the
// answer is taken as given halfway through the quickest round trip.
function clockOffset(samples: { asked: number; hub: number; answered: number }[]): number {
	const quickest = samples.reduce((a, b) => (b.answered - b.asked < a.answered - a.asked ? b : a));
	return quickest.hub - (quickest.asked + quickest.answered) / 2;
}

// Median milliseconds from detection to the hub, and from the hub to this
// screen.
function latency(run: AiRun): { detectToHub: number | null; hubToScreen: number | null } {
	const live = run.timings.filter((t) => !t.backlog);
	return {
		detectToHub: median(run.timings.map((t) => t.receivedAt - t.detectedAt)),
		hubToScreen: median(live.flatMap((t) => (t.shownAt === undefined ? [] : [t.shownAt - t.receivedAt]))),
	};
}

function timingsCsv(run: AiRun): string {
	const rows = [...run.timings].sort((a, b) => a.index - b.index);
	const cell = (n: number | undefined) => (n === undefined ? "" : String(n));
	return [
		"batch,cells,detected_at,sent_at,received_at,shown_at,detect_to_hub_ms,hub_to_screen_ms,not_live",
		...rows.map((t) =>
			[
				t.index,
				t.cells,
				t.detectedAt,
				cell(t.sentAt),
				t.receivedAt,
				cell(t.shownAt),
				t.receivedAt - t.detectedAt,
				t.shownAt === undefined ? "" : t.shownAt - t.receivedAt,
				t.backlog ? 1 : 0,
			].join(","),
		),
	].join("\n");
}

// The mean of an outline's points.
function centroid(outline: Outline): [number, number] {
	let x = 0;
	let y = 0;
	for (let i = 0; i < outline.length; i += 2) {
		x += outline[i];
		y += outline[i + 1];
	}
	const n = outline.length / 2;
	return [x / n, y / n];
}

// Drops points within radius of one already kept. A live run's batches still
// have the cells CellViT++ finds twice where patches overlap - it only
// removes those at the end - and they land a pixel or two apart.
// shortcut: nearest-centroid only, not CellViT++'s outline overlap check; a
// cell split differently in two patches can stay twice. Load the run's final
// file for the exact count.
function dropRepeats(points: [number, number][], radius: number): [number, number][] {
	const grid = new Map<string, [number, number][]>();
	const kept: [number, number][] = [];
	const key = (gx: number, gy: number) => `${gx},${gy}`;
	for (const p of points) {
		const gx = Math.floor(p[0] / radius);
		const gy = Math.floor(p[1] / radius);
		let near = false;
		for (let dx = -1; dx <= 1 && !near; dx++)
			for (let dy = -1; dy <= 1 && !near; dy++)
				near = (grid.get(key(gx + dx, gy + dy)) ?? []).some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 <= radius * radius);
		if (near) continue;
		kept.push(p);
		const cell = grid.get(key(gx, gy));
		if (cell) cell.push(p);
		else grid.set(key(gx, gy), [p]);
	}
	return kept;
}

const REPEAT_RADIUS = 6;
// More than this and saving outlines as annotations would swamp the store
// and the Annotations panel - Cell Count takes any number.
const MAX_OUTLINE_ANNOTATIONS = 5000;

// shortcut: 003's 2.8M dots crash Cell Count and the real limit hasn't been
// measured, so this is a safe guess - raise it once it has been.
const MAX_COUNT_DOTS = 100_000;

// Rows of runs under the model that made them, in the order each model first
// comes up.
function byModel<T extends { run: Pick<AiRun, "classifier"> }>(rows: T[]): [model: string, rows: T[]][] {
	const groups = new Map<string, T[]>();
	for (const row of rows) {
		const model = row.run.classifier ?? "Model not recorded";
		groups.set(model, [...(groups.get(model) ?? []), row]);
	}
	return [...groups];
}

function groupName(run: AiRun, title: string): string {
	const when = run.startedAt === null ? "" : ` ${new Date(run.startedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`;
	return `${title} ${run.classifier ?? run.fileName ?? "AI"}${when}`.slice(0, 64);
}

// The run as a GeoJSON file for parseImport, in slide pixels (y down), every
// feature in one group. "counts" is a cell count per class from the cells'
// centres, "outlines" an annotation per cell. A z-stack's are per slice. With
// picked, only those classes.
function runAsImport(run: AiRun, kind: "counts" | "outlines", group: string, picked?: ReadonlySet<number>): string {
	const layers = run.bySlice ?? [run.cells];
	const features = layers.flatMap((cells, slice) =>
		run.classes.flatMap((c, i): { type: "Feature"; geometry: { type: string; coordinates: unknown[] }; properties: object }[] => {
			if (picked && !picked.has(i)) return [];
			const classification = { name: c.name, color: hexToRgb(c.colour) };
			if (kind === "outlines") {
				const on = run.bySlice ? { sliceFrom: slice, sliceTo: slice } : {};
				return cells[i].map((outline) => ({
					type: "Feature",
					geometry: { type: "Polygon", coordinates: [slideRing(outline)] },
					properties: { name: c.name, classification, group, ...on },
				}));
			}
			const centres = cells[i].map(centroid);
			const points = run.source === "live" ? dropRepeats(centres, REPEAT_RADIUS) : centres;
			return [
				{
					type: "Feature",
					geometry: { type: "MultiPoint", coordinates: points.map(([x, y]) => [x, -y]) },
					properties: { objectType: "detection", classification, group, ...(run.bySlice ? { slice } : {}) },
				},
			];
		}),
	);
	return JSON.stringify({ type: "FeatureCollection", features: features.filter((f) => f.geometry.coordinates.length > 0) });
}

// An outline as a closed GeoJSON ring in slide pixels (y down).
function slideRing(outline: Outline): number[][] {
	const ring: number[][] = [];
	for (let i = 0; i < outline.length; i += 2) ring.push([outline[i], -outline[i + 1]]);
	ring.push(ring[0]);
	return ring;
}

function hexToRgb(colour: string): number[] {
	const n = parseInt(colour.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export {
	addBatch,
	byModel,
	cellsIn,
	cellsOn,
	centroid,
	clockOffset,
	countOf,
	dropRepeats,
	fileRun,
	finishRun,
	flatPolygons,
	groupName,
	latency,
	liveRun,
	median,
	missing,
	progress,
	outlineOf,
	outlineOfRing,
	runAsImport,
	runFromSnapshot,
	timeLeft,
	timingsCsv,
	MAX_COUNT_DOTS,
	MAX_OUTLINE_ANNOTATIONS,
};
export type { AiRun, BatchTiming, Outline, DetectedBatch, FileRunDetails, RunClass, RunEnd, RunSnapshot, RunStart, RunStatus };
