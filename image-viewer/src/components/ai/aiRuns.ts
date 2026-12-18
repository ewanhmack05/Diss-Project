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
}

interface RunEnd {
	runId: string;
	finishedAt: number;
	failed: boolean;
	cells: number | null;
}

interface RunSnapshot {
	run: RunStart;
	batches: DetectedBatch[];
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
	// When the map first drew it. Not set for batches that were already done
	// when you started watching - those were never live for you.
	shownAt?: number;
	backlog: boolean;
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
	classes: RunClass[];
	// cells[classIndex][cell] is that cell's outline.
	cells: Outline[][];
	timings: BatchTiming[];
	seen: Set<number>;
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
		classes: start.classes,
		cells: start.classes.map(() => []),
		timings: [],
		seen: new Set(),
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
	for (const cell of batch.cells) {
		const outline = outlineOf(cell);
		const into = run.cells[cell[0]];
		if (outline && into) into.push(outline);
	}
	run.timings.push({
		index: batch.index,
		cells: batch.cells.length,
		detectedAt: batch.detectedAt,
		sentAt: batch.sentAt,
		receivedAt: batch.receivedAt,
		backlog,
	});
	return true;
}

function finishRun(run: AiRun, end: RunEnd): void {
	if (end.runId !== run.id) return;
	run.status = end.failed ? "failed" : "finished";
	run.finishedAt = end.finishedAt;
	run.cleanedCells = end.cells;
}

function runFromSnapshot(snapshot: RunSnapshot): AiRun {
	const run = liveRun(snapshot.run);
	for (const batch of snapshot.batches) addBatch(run, batch, true);
	run.truncated = snapshot.truncated;
	if (snapshot.finished) finishRun(run, snapshot.finished);
	return run;
}

// What cellvit_to_app.py records about the run in the file, if it did.
interface FileRunDetails {
	runId?: string;
	model?: string;
	classifier?: string;
	startedAt?: number;
	finishedAt?: number;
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
		classes: overlay.classes.map(({ name, colour }) => ({ name, colour })),
		cells: overlay.classes.map((c) => c.cells.map((rings) => outlineOfRing(rings[0]))),
		timings: [],
		seen: new Set(),
		truncated: false,
		cleanedCells: null,
		skipped: overlay.skipped,
	};
}

function cellsIn(run: AiRun): number {
	return run.cells.reduce((sum, cells) => sum + cells.length, 0);
}

// Batches done so far, 0 to 1. A file is all there is.
function progress(run: AiRun): number {
	if (run.status !== "running" || !run.totalBatches) return 1;
	return Math.min(1, run.seen.size / run.totalBatches);
}

// Milliseconds left at the rate so far, or null before there's a rate.
function timeLeft(run: AiRun, now: number): number | null {
	if (run.status !== "running" || !run.totalBatches || run.startedAt === null || run.seen.size === 0) return null;
	const perBatch = (now - run.startedAt) / run.seen.size;
	return Math.max(0, Math.round(perBatch * (run.totalBatches - run.seen.size)));
}

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Median milliseconds from detection to the hub, and from the hub to this
// screen. The second compares two clocks, so it's only exact on the machine
// running the hub.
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
		"batch,cells,detected_at,sent_at,received_at,shown_at,detect_to_hub_ms,hub_to_screen_ms,joined_late",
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

function groupName(run: AiRun, title: string): string {
	const when = run.startedAt === null ? "" : ` ${new Date(run.startedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`;
	return `${title} ${run.classifier ?? run.fileName ?? "AI"}${when}`.slice(0, 64);
}

// The run as a GeoJSON file for parseImport, in slide pixels (y down), every
// feature in one group. "counts" is a cell count per class from the cells'
// centres, "outlines" an annotation per cell.
function runAsImport(run: AiRun, kind: "counts" | "outlines", group: string): string {
	const features =
		kind === "counts"
			? run.classes.map((c, i) => {
					const centres = run.cells[i].map(centroid);
					const points = run.source === "live" ? dropRepeats(centres, REPEAT_RADIUS) : centres;
					return {
						type: "Feature",
						geometry: { type: "MultiPoint", coordinates: points.map(([x, y]) => [x, -y]) },
						properties: { objectType: "detection", classification: { name: c.name, color: hexToRgb(c.colour) }, group },
					};
				})
			: run.classes.flatMap((c, i) =>
					run.cells[i].map((outline) => ({
						type: "Feature",
						geometry: { type: "Polygon", coordinates: [slideRing(outline)] },
						properties: { name: c.name, classification: { name: c.name, color: hexToRgb(c.colour) }, group },
					})),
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
	cellsIn,
	centroid,
	dropRepeats,
	fileRun,
	finishRun,
	flatPolygons,
	groupName,
	latency,
	liveRun,
	median,
	progress,
	outlineOf,
	outlineOfRing,
	runAsImport,
	runFromSnapshot,
	timeLeft,
	timingsCsv,
	MAX_OUTLINE_ANNOTATIONS,
};
export type { AiRun, BatchTiming, Outline, DetectedBatch, FileRunDetails, RunClass, RunEnd, RunSnapshot, RunStart, RunStatus };
