import { describe, expect, it } from "vitest";
import { addCells, paintCentres, rgb, runTiles, tilesIn, TILE } from "./aiTiles";

// A square cell centred on (x, y), flat and open like AiRun's outlines.
const cell = (x: number, y: number) => [x - 2, y - 2, x + 2, y - 2, x + 2, y + 2, x - 2, y + 2];

describe("addCells", () => {
	it("buckets cells by centre and only adds what's new", () => {
		const cells = [[cell(10, -10), cell(TILE + 10, -10)], [cell(20, -20)]];
		const index = runTiles(2);
		expect([...addCells(index, cells)].sort()).toEqual(["0,-1", "1,-1"]);
		expect(index.tiles.get("0,-1")?.size).toBe(2);
		expect(index.tiles.get("0,-1")?.cells[1]).toEqual([cell(20, -20)]);
		expect(index.tiles.get("0,-1")?.centres[0]).toEqual([10, -10]);

		cells[0].push(cell(15, -15));
		expect([...addCells(index, cells)]).toEqual(["0,-1"]);
		expect(index.tiles.get("0,-1")?.size).toBe(3);
		expect(addCells(index, cells).size).toBe(0);
	});
});

describe("tilesIn", () => {
	const index = runTiles(1);
	addCells(index, [[cell(10, -10), cell(5 * TILE + 10, -10), cell(10, -5 * TILE - 10)]]);

	it("finds the tiles a view touches plus a tile of padding", () => {
		expect(tilesIn(index, [0, -100, 100, 0]).map((t) => t.key)).toEqual(["0,-1"]);
		expect(tilesIn(index, [TILE + 1, -100, TILE + 100, 0]).map((t) => t.key)).toEqual(["0,-1"]);
		expect(tilesIn(index, [2 * TILE + 1, -100, 2 * TILE + 100, 0], 0)).toEqual([]);
	});

	it("gives the same answer when the view holds more slots than tiles", () => {
		const keys = tilesIn(index, [-100 * TILE, -100 * TILE, 100 * TILE, 100 * TILE]).map((t) => t.key).sort();
		expect(keys).toEqual(["0,-1", "0,-6", "5,-1"]);
	});
});

describe("paintCentres", () => {
	it("puts a dot at each centre, later classes on top", () => {
		const index = runTiles(2);
		addCells(index, [[cell(2, -2), cell(8, -6)], [cell(2, -2)]]);
		const pixels = new Uint8ClampedArray(10 * 10 * 4);
		const tiles = tilesIn(index, [0, -10, 10, 0]);
		const order = [
			{ index: 0, colour: rgb("#FF0000") },
			{ index: 1, colour: rgb("#5C14BA") },
		];
		paintCentres(pixels, 10, 10, tiles, [0, -10, 10, 0], 1, order, 1);
		const at = (x: number, y: number) => [...pixels.slice((y * 10 + x) * 4, (y * 10 + x) * 4 + 4)];
		expect(at(2, 2)).toEqual([0x5c, 0x14, 0xba, 255]);
		expect(at(8, 6)).toEqual([255, 0, 0, 255]);
		expect(pixels.reduce((n, v, i) => n + (i % 4 === 3 && v ? 1 : 0), 0)).toBe(2);
	});

	it("clips dots at the edges", () => {
		const index = runTiles(1);
		addCells(index, [[cell(0, 0), cell(50, -50)]]);
		const pixels = new Uint8ClampedArray(4 * 4 * 4);
		paintCentres(pixels, 4, 4, tilesIn(index, [0, -4, 4, 0]), [0, -4, 4, 0], 1, [{ index: 0, colour: rgb("#00FF00") }], 3);
		expect(pixels.reduce((n, v, i) => n + (i % 4 === 3 && v ? 1 : 0), 0)).toBe(4);
	});
});

describe("rgb", () => {
	it("reads hex colours and falls back to red", () => {
		expect(rgb("#5C14BA")).toEqual([0x5c, 0x14, 0xba]);
		expect(rgb("nonsense")).toEqual([255, 0, 0]);
	});
});
