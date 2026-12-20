import { describe, expect, it } from "vitest";
import { addBatch, liveRun, type AiRun } from "./aiRuns";
import { cellVolume, hasCells } from "./aiVolume";

// Two slices with a gap layer between them, 100 px a voxel.
const grid = { width: 4, height: 3, depth: 3, layerSlice: [0, null, 1] };
const slide = { width: 400, height: 300 };
const at = (layer: number, row: number, col: number) => (layer * 3 + row) * 4 + col;

function cell(type: number, x: number, y: number): number[] {
	return [type, x - 1, y - 1, x + 1, y - 1, x, y + 2];
}

function run(id: string, slices: number | null, batches: { slice?: number; cells: number[][] }[]): AiRun {
	const made = liveRun({
		runId: id,
		slideId: "liver",
		totalBatches: batches.length,
		model: "m",
		classifier: "lizard",
		classes: [
			{ name: "Common", colour: "#102030" },
			{ name: "Rare", colour: "#FF0000" },
		],
		startedAt: 0,
		slices,
	});
	batches.forEach((b, index) => addBatch(made, { runId: id, index, done: index + 1, detectedAt: 0, receivedAt: 0, ...b }));
	return made;
}

describe("cellVolume", () => {
	// A voxel is 100 px, so these are crowded enough for a map and one voxel each.
	const crowd = Array.from({ length: 40 }, () => cell(0, 50, 50));
	const stack = run("a", 2, [
		{ slice: 0, cells: [...crowd, cell(0, 350, 250), cell(0, 150, 150)] },
		{ slice: 1, cells: [...crowd, cell(1, 150, 150), cell(0, 250, 50)] },
	]);

	it("puts each cell in its own slice's layer, y down, skipping the gap", () => {
		const { types, palette } = cellVolume(grid, slide, [{ run: stack }]);
		expect([...types].flatMap((type, i) => (type ? [[i, type]] : []))).toEqual([
			[at(0, 0, 0), 1],
			[at(0, 1, 1), 1],
			[at(0, 2, 3), 1],
			[at(2, 0, 0), 1],
			[at(2, 0, 2), 1],
			[at(2, 1, 1), 2],
		]);
		expect([...palette.slice(0, 12)]).toEqual([0, 0, 0, 0, 0x10, 0x20, 0x30, 255, 255, 0, 0, 255]);
	});

	it("maps the most common type for far off, on the slices that have cells", () => {
		const { map } = cellVolume(grid, slide, [{ run: stack }]);
		expect([map!.width, map!.height]).toEqual([1, 1]);
		const texel = (layer: number) => [...map!.rgba.slice(layer * 4, layer * 4 + 4)];
		const [r, g, b, alpha] = texel(0);
		expect(alpha).toBeGreaterThan(0);
		expect([r, g, b]).toEqual([0x10, 0x20, 0x30].map((v) => Math.floor((v * alpha) / 255)));
		expect(texel(1)).toEqual([0, 0, 0, 0]);
		expect(texel(2)[3]).toBeGreaterThan(0);
	});

	it("draws the types picked as bigger dots with no map when they're few", () => {
		const wide = { width: 400, height: 300, depth: 1, layerSlice: [1] };
		const { types, map } = cellVolume(wide, slide, [{ run: stack, picked: new Set([1]) }]);
		expect(map).toBeNull();
		const on = [...types].flatMap((type, i) => (type ? [[i % 400, Math.floor(i / 400)]] : []));
		expect(on).toHaveLength(21);
		expect(on.every(([x, y]) => Math.hypot(x - 150, y - 150) < 3)).toBe(true);
	});

	it("keeps the rarer type where two share a voxel", () => {
		const shared = run("b", 2, [{ slice: 0, cells: [cell(1, 50, 50), ...crowd] }]);
		const { types, palette } = cellVolume(grid, slide, [{ run: shared }]);
		expect([...palette.slice(types[at(0, 0, 0)] * 4).slice(0, 3)]).toEqual([255, 0, 0]);
	});

	it("adds a live batch's cells the next time", () => {
		const live = run("e", 2, [{ slice: 0, cells: crowd }]);
		expect(cellVolume(grid, slide, [{ run: live }]).types[at(2, 2, 3)]).toBe(0);
		addBatch(live, { runId: "e", index: 1, done: 2, slice: 1, cells: [cell(0, 350, 250)], detectedAt: 0, receivedAt: 0 });
		expect(cellVolume(grid, slide, [{ run: live }]).types[at(2, 2, 3)]).toBe(1);
	});

	it("makes the map again when a slice grows or other types are picked", () => {
		const live = run("f", 2, [{ slice: 0, cells: crowd }]);
		const texel = (picked?: number[]) => [...cellVolume(grid, slide, [{ run: live, picked: new Set(picked) }]).map!.rgba.slice(0, 3)];
		const before = texel();
		addBatch(live, { runId: "f", index: 1, done: 2, slice: 0, cells: Array.from({ length: 90 }, () => cell(1, 50, 50)), detectedAt: 0, receivedAt: 0 });
		const after = texel();
		expect(before[2]).toBeGreaterThan(before[0]);
		expect(after[0]).toBeGreaterThan(after[2]);
		expect(texel([0])[2]).toBeGreaterThan(texel([0])[0]);
	});

	it("leaves out cells off the canvas and runs that aren't on slices", () => {
		const off = run("c", 2, [{ slice: 0, cells: [cell(0, 900, 50), cell(0, 50, -500)] }]);
		const flat = run("d", null, [{ cells: [cell(0, 50, 50)] }]);
		expect(cellVolume(grid, slide, [{ run: off }, { run: flat }]).types.some((type) => type > 0)).toBe(false);
		expect(hasCells([flat])).toBe(false);
		expect(hasCells([flat, stack])).toBe(true);
	});
});
