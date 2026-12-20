import { describe, expect, it } from "vitest";
import { addCells, allOutlines, crowding, nucleusRadius, paintNuclei, rgb, runTiles, tilesIn, typeMap, ALL_OUTLINES_MAX, TILE } from "./aiTiles";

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

describe("allOutlines", () => {
	it("is for runs up to the limit, counting every class, so a live one can grow out of it", () => {
		const index = runTiles(2);
		const same = cell(10, -10);
		const cells = [new Array(ALL_OUTLINES_MAX - 1).fill(same), [same]];
		addCells(index, cells);
		expect(allOutlines(index)).toBe(true);
		cells[1].push(same);
		addCells(index, cells);
		expect(allOutlines(index)).toBe(false);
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

const painted = (pixels: Uint8ClampedArray) => pixels.reduce((n, v, i) => n + (i % 4 === 3 && v ? 1 : 0), 0);

describe("nucleusRadius", () => {
	it("is the radius of a circle as big as the middle cell, whatever way round it's drawn", () => {
		const small = cell(0, 0);
		const backwards = [-2, 2, 2, 2, 2, -2, -2, -2];
		const huge = [0, 0, 900, 0, 900, 900];
		expect(nucleusRadius([[small, backwards], [huge]])).toBeCloseTo(Math.sqrt(16 / Math.PI));
		expect(nucleusRadius([[], []])).toBe(0);
	});
});

describe("paintNuclei", () => {
	const extent = [0, -10, 10, 0];

	it("paints a solid disc with a rim on each centre, later classes on top", () => {
		const index = runTiles(2);
		addCells(index, [[cell(4.5, -4.5)], [cell(4.5, -4.5)]]);
		const pixels = new Uint8ClampedArray(10 * 10 * 4);
		const order = ["#FF0000", "#5C14BA"].map((colour, i) => ({ index: i, colour: rgb(colour) }));
		paintNuclei(pixels, 10, 10, tilesIn(index, extent), extent, 1, order, 2, 1);
		const at = (x: number, y: number) => [...pixels.slice((y * 10 + x) * 4, (y * 10 + x) * 4 + 4)];
		expect(at(4, 4)).toEqual([0x5c, 0x14, 0xba, 230]);
		// White on a dark colour, dark on a light one.
		expect(at(6, 4)).toEqual([255, 255, 255, 255]);
		expect(at(6, 6)[3]).toBe(0);
		expect(painted(pixels)).toBe(13);
		paintNuclei(pixels, 10, 10, tilesIn(index, extent), extent, 1, [{ index: 0, colour: rgb("#FFFF00") }], 2, 1);
		expect(at(6, 4)).toEqual([85, 85, 0, 255]);
	});

	it("clips discs at the edges and leaves out classes that aren't asked for", () => {
		const index = runTiles(2);
		addCells(index, [[cell(0, 0), cell(50, -50)], [cell(5, -5)]]);
		const pixels = new Uint8ClampedArray(10 * 10 * 4);
		paintNuclei(pixels, 10, 10, tilesIn(index, extent), extent, 1, [{ index: 0, colour: rgb("#00FF00") }], 1.5, 0);
		expect(painted(pixels)).toBe(4);
	});
});

describe("crowding", () => {
	it("is cells per square over the tiles that have any, for the classes asked for", () => {
		const index = runTiles(2);
		addCells(index, [[cell(10, -10), cell(20, -20), cell(TILE + 10, -10)], [cell(10, -10)]]);
		const [a, b] = ["#00FF00", "#5C14BA"].map((colour, i) => ({ index: i, colour: rgb(colour) }));
		expect(crowding(index, [a, b], TILE)).toBe(2);
		expect(crowding(index, [b], TILE / 2)).toBe(0.125);
	});
});

describe("typeMap", () => {
	const GREEN = { index: 0, colour: rgb("#00FF00") };
	const PURPLE = { index: 1, colour: rgb("#5C14BA") };
	const many = (n: number, x: number, y: number) => Array.from({ length: n }, () => cell(x, y));
	const index = runTiles(2);
	// Mostly green at 50,-50 with one purple, and one purple on its own.
	addCells(index, [many(30, 50, -50), [...many(1, 50, -50), ...many(1, 650, -50)]]);
	const look = (order: (typeof GREEN)[], extent = [0, -100, 700, 0]) => {
		const map = typeMap(index, extent, 10, order);
		return (x: number, y: number) => {
			const p = (Math.floor((map.top - y) / 10) * map.cols + Math.floor((x - map.left) / 10)) * 4;
			return [...map.pixels.slice(p, p + 4)];
		};
	};

	it("gives a spot to its most common class and leaves empty ones clear", () => {
		const at = look([GREEN, PURPLE]);
		expect(at(50, -50).slice(0, 3)).toEqual(GREEN.colour);
		expect(at(650, -50).slice(0, 3)).toEqual(PURPLE.colour);
		expect(at(350, -50)[3]).toBe(0);
	});

	it("is fainter where there are fewer cells", () => {
		// Five cells a square on the left half of a tile, one a square on the right.
		const spread = [];
		for (let x = 5; x < TILE; x += 10) for (let y = 5; y < TILE; y += 10) spread.push(...many(x < 512 ? 5 : 1, x, -y));
		const tissue = runTiles(1);
		addCells(tissue, [spread]);
		const map = typeMap(tissue, [0, -TILE, TILE, 0], 10, [GREEN]);
		const alpha = (x: number) => map.pixels[(Math.floor((map.top + 500) / 10) * map.cols + Math.floor((x - map.left) / 10)) * 4 + 3];
		expect(alpha(200)).toBe(160);
		expect(alpha(800)).toBeGreaterThan(20);
		expect(alpha(800)).toBeLessThan(60);
	});

	it("shows a class hidden by a commoner one when it's the only one asked for", () => {
		expect(look([PURPLE])(50, -50).slice(0, 3)).toEqual(PURPLE.colour);
		expect(look([PURPLE])(50, -50)[3]).toBeGreaterThan(100);
	});

	it("colours a spot the same wherever the view is, even at its edge", () => {
		const here = look([GREEN, PURPLE])(50, -50);
		expect(look([GREEN, PURPLE], [47, -63, 300, -48])(50, -50)).toEqual(here);
	});
});

describe("rgb", () => {
	it("reads hex colours and falls back to red", () => {
		expect(rgb("#5C14BA")).toEqual([0x5c, 0x14, 0xba]);
		expect(rgb("nonsense")).toEqual([255, 0, 0]);
	});
});
