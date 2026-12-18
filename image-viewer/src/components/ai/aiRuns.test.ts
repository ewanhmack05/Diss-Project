import { describe, expect, it } from "vitest";
import { parseImport } from "../collections/collectionGeoJson";
import { parseCellCountDots } from "../cell-count/CellCountDots";
import {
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
	type DetectedBatch,
	type RunStart,
} from "./aiRuns";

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
		const run = runFromSnapshot({ run: START, batches: [batch(0, [square(0, 0, 0)])], finished: null, truncated: true });
		addBatch(run, batch(1, [], 3_000));
		run.timings[0].shownAt = 99_999;
		run.timings[1].shownAt = 3_032;
		expect(run.truncated).toBe(true);
		expect(cellsIn(run)).toBe(1);
		expect(latency(run)).toEqual({ detectToHub: 20, hubToScreen: 12 });
	});
});

describe("timings", () => {
	it("are a CSV row per batch in batch order", () => {
		const run = liveRun(START);
		addBatch(run, batch(1, [square(0, 0, 0)], 3_000));
		addBatch(run, batch(0, [], 2_000));
		run.timings[0].shownAt = 3_030;
		expect(timingsCsv(run).split("\n")).toEqual([
			"batch,cells,detected_at,sent_at,received_at,shown_at,detect_to_hub_ms,hub_to_screen_ms,joined_late",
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
