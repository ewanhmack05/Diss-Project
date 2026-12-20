import { describe, expect, it } from "vitest";
import { parseImport } from "../collections/collectionGeoJson";
import { parseCellOverlay } from "../cell-overlay/cellOverlay";
import { parseCellCountDots } from "../cell-count/CellCountDots";
import {
	addBatch,
	byModel,
	cellsIn,
	cellsOn,
	centroid,
	clockOffset,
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
	type DetectedBatch,
	type RunStart,
} from "./aiRuns";

describe("byModel", () => {
	it("puts runs under their model, the one with the newest run first", () => {
		const rows = ["lizard", "midog", "lizard", null].map((classifier, i) => ({ run: { classifier }, title: `Run ${4 - i}` }));
		expect(byModel(rows).map(([model, of]) => [model, of.map((r) => r.title)])).toEqual([
			["lizard", ["Run 4", "Run 2"]],
			["midog", ["Run 3"]],
			["Model not recorded", ["Run 1"]],
		]);
	});
});

const START: RunStart = {
	runId: "r1",
	slideId: "003",
	totalBatches: 4,
	model: "CellViT++ SAM-H x40",
	classifier: "midog",
	classes: [
		{ name: "Hard-Negative", colour: "#FF0000" },
		{ name: "Mitotic", colour: "#5C14BA" },
	],
	startedAt: 1_000,
};

// A 4 px square at (x, y), as the hub sends a cell.
const square = (cls: number, x: number, y: number) => [cls, x, y, x + 4, y, x + 4, y + 4, x, y + 4];

const batch = (index: number, cells: number[][], at = 2_000): DetectedBatch => ({
	runId: "r1",
	index,
	done: index + 1,
	cells,
	detectedAt: at,
	sentAt: at + 5,
	receivedAt: at + 20,
});

describe("a live run", () => {
	it("collects each batch's cells by class, as flat outlines with y up", () => {
		const run = liveRun(START);
		expect(addBatch(run, batch(0, [square(1, 10, 20), square(0, 30, 40)]))).toBe(true);
		expect(run.cells[1]).toEqual([[10, -20, 14, -20, 14, -24, 10, -24]]);
		expect(run.cells[0]).toHaveLength(1);
		expect(cellsIn(run)).toBe(2);
	});

	it("ignores a batch it already has, another run's, and broken or unknown-class cells", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(0, 0, 0)]));
		expect(addBatch(run, batch(0, [square(0, 9, 9)]))).toBe(false);
		expect(addBatch(run, { ...batch(1, [square(0, 9, 9)]), runId: "other" })).toBe(false);
		addBatch(run, batch(2, [[0, 1, 2, 3, 4], [5, 0, 0, 4, 0, 4, 4], square(1, 5, 5)]));
		expect(cellsIn(run)).toBe(2);
		expect(run.timings.map((t) => t.cells)).toEqual([1, 3]);
	});

	it("tracks progress and time left at the rate so far", () => {
		const run = liveRun(START);
		expect(progress(run)).toBe(0);
		expect(timeLeft(run, 5_000)).toBeNull();
		addBatch(run, batch(0, []));
		// One batch in 1 s since the start, three to go.
		expect(progress(run)).toBe(0.25);
		expect(timeLeft(run, 2_000)).toBe(3_000);
		finishRun(run, { runId: "r1", finishedAt: 9_000, failed: false, cells: 7 });
		expect([run.status, run.finishedAt, run.cleanedCells, progress(run), timeLeft(run, 9_000)]).toEqual(["finished", 9_000, 7, 1, null]);
	});

	it("knows a failed run from a finished one, and ignores another run's end", () => {
		const run = liveRun(START);
		finishRun(run, { runId: "other", finishedAt: 1, failed: true, cells: null });
		expect(run.status).toBe("running");
		finishRun(run, { runId: "r1", finishedAt: 1, failed: true, cells: null });
		expect(run.status).toBe("failed");
	});

	it("leaves batches done before you started watching out of hub to screen", () => {
		const run = runFromSnapshot({ run: START, done: 1, finished: null, truncated: true });
		addBatch(run, batch(0, [square(0, 0, 0)]), true);
		addBatch(run, batch(1, [], 3_000));
		run.timings[0].shownAt = 99_999;
		run.timings[1].shownAt = 3_032;
		expect(run.truncated).toBe(true);
		expect(cellsIn(run)).toBe(1);
		expect(latency(run)).toEqual({ detectToHub: 20, hubToScreen: 12 });
	});

	it("keeps what it has after a lost connection, and knows what it missed", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(0, 0, 0)]));
		const back = runFromSnapshot({ run: START, done: 3, finished: null, truncated: false }, run);
		expect(back).toBe(run);
		expect([cellsIn(run), missing(run)]).toEqual([1, 2]);
		// The batches it missed and the next live one, in any order.
		addBatch(run, batch(3, [square(0, 9, 9)]));
		addBatch(run, batch(1, [square(1, 5, 5)]), true);
		addBatch(run, batch(2, []), true);
		expect([cellsIn(run), missing(run)]).toEqual([3, 0]);
	});

	it("goes by batches detected, not batches here, for progress and time left", () => {
		const run = runFromSnapshot({ run: START, done: 3, finished: null, truncated: false });
		addBatch(run, batch(0, []), true);
		expect(progress(run)).toBe(0.75);
		expect(timeLeft(run, 4_000)).toBe(1_000);
	});

	it("knows the area it was limited to, live or from its file", () => {
		const area = [0, 0, 10, 0, 10, 10];
		expect(liveRun(START).area).toBeNull();
		expect(liveRun({ ...START, area }).area).toEqual(area);
		const feature = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]]] }, properties: {} };
		const file = (a: unknown) => parseCellOverlay(JSON.stringify({ type: "FeatureCollection", run: { area: a }, features: [feature] }), "f.geojson");
		expect(fileRun(file(area), "003", file(area).run, "x").area).toEqual(area);
		for (const bad of [[1, 2, 3], "no", [0, 0, 1, 1, 2, null]]) expect(file(bad).run.area).toBeUndefined();
	});

	it("doesn't go back when a restarted hub counts from one again", () => {
		const run = runFromSnapshot({ run: START, done: 3, finished: null, truncated: false });
		addBatch(run, { ...batch(3, []), done: 1 });
		expect(run.done).toBe(3);
	});

	it("takes the hub's clock from the quickest answer", () => {
		expect(
			clockOffset([
				{ asked: 1_000, hub: 9_000, answered: 1_400 },
				{ asked: 2_000, hub: 207_010, answered: 2_020 },
			]),
		).toBe(205_000);
	});
});

describe("timings", () => {
	it("are a CSV row per batch in batch order", () => {
		const run = liveRun(START);
		addBatch(run, batch(1, [square(0, 0, 0)], 3_000));
		addBatch(run, batch(0, [], 2_000));
		run.timings[0].shownAt = 3_030;
		expect(timingsCsv(run).split("\n")).toEqual([
			"batch,cells,detected_at,sent_at,received_at,shown_at,detect_to_hub_ms,hub_to_screen_ms,not_live",
			"0,0,2000,2005,2020,,20,,0",
			"1,1,3000,3005,3020,3030,20,10,0",
		]);
	});

	it("median handles even, odd and nothing", () => {
		expect([median([]), median([3, 1, 2]), median([4, 1, 3, 2])]).toEqual([null, 2, 2.5]);
	});
});

describe("saving a run", () => {
	it("finds a cell's centre without counting its closing point twice", () => {
		expect(centroid(outlineOf(square(0, 10, 20))!)).toEqual([12, -22]);
	});

	it("reads a file's closed ring, with or without the closing point", () => {
		const open = [
			[0, 0],
			[4, 0],
			[4, 4],
		];
		expect(outlineOfRing([...open, [0, 0]])).toEqual([0, 0, 4, 0, 4, 4]);
		expect(outlineOfRing(open)).toEqual([0, 0, 4, 0, 4, 4]);
	});

	it("draws outlines as one MultiPolygon, each ring closed", () => {
		expect(flatPolygons([[0, 0, 4, 0, 4, 4], [10, 10, 12, 10, 12, 12]])).toEqual({
			flat: [0, 0, 4, 0, 4, 4, 0, 0, 10, 10, 12, 10, 12, 12, 10, 10],
			ends: [[8], [16]],
		});
	});

	it("drops repeats within the radius but keeps neighbours", () => {
		expect(
			dropRepeats(
				[
					[0, 0],
					[2, 1],
					[7, 0],
					[100, 100],
					[100, 105],
				],
				6,
			),
		).toEqual([
			[0, 0],
			[7, 0],
			[100, 100],
		]);
	});

	it("becomes one cell count per class in one group, a live run's repeats dropped", () => {
		const run = liveRun(START);
		// The same cell from two overlapping patches, a pixel apart, and one more.
		addBatch(run, batch(0, [square(0, 100, 100), square(1, 500, 500)]));
		addBatch(run, batch(1, [square(0, 101, 100)]));
		const parsed = parseImport(runAsImport(run, "counts", "CellViT midog"));
		expect(parsed.cellCounts.map((c) => [c.label, parseCellCountDots(c.dots).length])).toEqual([
			["Hard-Negative", 1],
			["Mitotic", 1],
		]);
		expect(parsed.cellCountGroups).toEqual([{ name: "CellViT midog", cellCountIds: parsed.cellCounts.map((c) => c.id) }]);
		// Back on the map where the cell was: centre (102, 102) in slide pixels.
		expect(parseCellCountDots(parsed.cellCounts[0].dots)[0]).toMatchObject({ x: 102, y: -102 });
	});

	it("becomes an annotation per outline in one group, where the outline was", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(0, 10, 20), square(1, 30, 40)]));
		const parsed = parseImport(runAsImport(run, "outlines", "AI run"));
		expect(parsed.annotations.map((a) => [a.label, a.colour, a.shape])).toEqual([
			["Hard-Negative", "#FF0000", "polygon"],
			["Mitotic", "#5C14BA", "polygon"],
		]);
		expect(JSON.parse(parsed.annotations[0].geoJson).geometry.coordinates[0][0]).toEqual([10, -20]);
		expect(parsed.groups).toEqual([{ name: "AI run", annotationIds: parsed.annotations.map((a) => a.id) }]);
	});

	it("saves only the picked classes", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(0, 10, 20), square(0, 50, 60), square(1, 30, 40)]));
		const mitotic = new Set([1]);
		expect(parseImport(runAsImport(run, "counts", "g", mitotic)).cellCounts.map((c) => c.label)).toEqual(["Mitotic"]);
		expect(parseImport(runAsImport(run, "outlines", "g", mitotic)).annotations.map((a) => a.label)).toEqual(["Mitotic"]);
		expect(cellsIn(run, mitotic)).toBe(1);
		expect(cellsIn(run)).toBe(3);
	});

	it("leaves out a class with no cells", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(1, 0, 0)]));
		expect(parseImport(runAsImport(run, "counts", "g")).cellCounts.map((c) => c.label)).toEqual(["Mitotic"]);
	});

	it("names the group after the run, never longer than a group name can be", () => {
		const run = liveRun(START);
		expect(groupName(run, "Run 2")).toMatch(/^Run 2 midog /);
		expect(groupName({ ...run, classifier: "x".repeat(100) }, "Run 2")).toHaveLength(64);
	});
});

describe("a run from a file", () => {
	it("takes the file's run details and never shows progress", () => {
		const overlay = {
			fileName: "003_cells_for_app.geojson",
			classes: [
				{
					name: "Mitotic",
					colour: "#5C14BA",
					cells: [
						[
							[
								[0, 0],
								[4, 0],
								[4, -4],
								[0, 0],
							],
						],
					],
				},
			],
			skipped: 2,
			run: { runId: "r1", model: "CellViT++ SAM-H x40", classifier: "midog", startedAt: 5 },
		};
		const run = fileRun(overlay, "003", overlay.run, "fallback");
		expect([run.id, run.source, run.status, run.classifier, run.startedAt, run.skipped, progress(run), cellsIn(run)]).toEqual([
			"r1",
			"file",
			"file",
			"midog",
			5,
			2,
			1,
			1,
		]);
		expect(run.cells[0]).toEqual([[0, 0, 4, 0, 4, -4]]);
		expect(fileRun(overlay, "003", {}, "fallback").id).toBe("fallback");
	});
});

describe("a run on a z-stack", () => {
	const stack = () => {
		const run = liveRun({ ...START, slices: 3 });
		addBatch(run, { ...batch(0, [square(1, 10, 20), square(0, 30, 40)]), slice: 0 });
		addBatch(run, { ...batch(1, [square(1, 10, 20)]), slice: 2 });
		return run;
	};

	it("keeps each slice's cells apart, and all of them for the totals", () => {
		const run = stack();
		expect(cellsIn(run)).toBe(3);
		expect([0, 1, 2].map((slice) => cellsOn(run, slice).map((list) => list.length))).toEqual([
			[1, 1],
			[0, 0],
			[0, 1],
		]);
	});

	it("shows a run that isn't tied to slices on every one", () => {
		const run = liveRun(START);
		addBatch(run, batch(0, [square(1, 10, 20)]));
		expect(run.bySlice).toBeNull();
		expect(cellsOn(run, 7)).toBe(run.cells);
	});

	it("saves counts and outlines on the slice they're from", () => {
		const counts = parseImport(runAsImport(stack(), "counts", "g")).cellCounts;
		expect(counts.map((c) => [c.label, c.slice])).toEqual([
			["Hard-Negative", 0],
			["Mitotic", 0],
			["Mitotic", 2],
		]);
		const outlines = parseImport(runAsImport(stack(), "outlines", "g")).annotations;
		expect(outlines.map((a) => [a.sliceFrom, a.sliceTo])).toEqual([
			[0, 0],
			[0, 0],
			[2, 2],
		]);
	});
});
