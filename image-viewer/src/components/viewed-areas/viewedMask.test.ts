import { describe, expect, it } from "vitest";
import { viewportFrom } from "../realtime/realtime";
import { applyRuns, CELLS_LONG_SIDE, emptyMask, mapLook, reveal, runsOf, SHADE_BLOCK, shade, shadeBlock, VIEWED_MAGNIFICATION, viewedResolution, type Look, type Uncovered, type ViewedMask } from "./viewedMask";

// 10 slide pixels to a cell.
const SIZE = 10 * CELLS_LONG_SIDE;
const everywhere = () => true;

function look(center: [number, number], screen: [number, number], resolution = 1, rotation = 0, uncovered: Uncovered = everywhere): Look {
	return mapLook(viewportFrom(center, resolution, rotation, screen), uncovered);
}

// Whether the cell at this slide pixel (y down) has been viewed.
function seenAt({ columns, cell, seen }: ViewedMask, x: number, y: number): boolean {
	return seen[Math.floor(y / cell) * columns + Math.floor(x / cell)] === 1;
}

const count = (mask: ViewedMask) => mask.seen.reduce((sum, value) => sum + value, 0);

describe("emptyMask", () => {
	it("has square cells, with the longer side the same on every slide", () => {
		const mask = emptyMask(101832, 219976);
		expect(mask.rows).toBe(CELLS_LONG_SIDE);
		expect(mask.columns).toBe(Math.ceil(101832 / mask.cell));
		expect(count(mask)).toBe(0);
	});
});

describe("viewedResolution", () => {
	it("is the same magnification, whatever the slide was scanned at", () => {
		expect(viewedResolution(40, 0.25)).toBe(40 / VIEWED_MAGNIFICATION);
		expect(viewedResolution(20, 0.5)).toBe(20 / VIEWED_MAGNIFICATION);
	});

	it("goes by the pixel size when the magnification isn't known, or x40 with neither", () => {
		expect(viewedResolution(null, 0.5)).toBe(20 / VIEWED_MAGNIFICATION);
		expect(viewedResolution(null, null)).toBe(40 / VIEWED_MAGNIFICATION);
	});

	it("can always be reached, even on a slide scanned lower than that", () => {
		expect(viewedResolution(VIEWED_MAGNIFICATION / 2, 2)).toBe(1);
	});
});

describe("reveal", () => {
	it("marks what's on screen and nothing else", () => {
		const mask = emptyMask(SIZE, SIZE);
		expect(reveal(mask, [look([1000, -2000], [400, 200])])).toBe(true);
		expect(count(mask)).toBe(40 * 20);
		expect(seenAt(mask, 805, 1905)).toBe(true);
		expect(seenAt(mask, 1195, 2095)).toBe(true);
		expect(seenAt(mask, 795, 2000)).toBe(false);
		expect(seenAt(mask, 1000, 2105)).toBe(false);
	});

	it("says when there was nothing new, and never takes anything back", () => {
		const mask = emptyMask(SIZE, SIZE);
		const looks = [look([1000, -2000], [400, 200])];
		reveal(mask, looks);
		expect(reveal(mask, looks)).toBe(false);
		reveal(mask, [look([5000, -5000], [400, 200])]);
		expect(count(mask)).toBe(2 * 40 * 20);
	});

	it("only counts what stayed on screen through a pan", () => {
		const mask = emptyMask(SIZE, SIZE);
		reveal(mask, [look([1000, -2000], [400, 200]), look([1100, -2000], [400, 200]), look([1200, -2000], [400, 200])]);
		expect(count(mask)).toBe(20 * 20);
		expect(seenAt(mask, 1005, 2000)).toBe(true);
		expect(seenAt(mask, 1395, 2000)).toBe(false);
	});

	it("counts nothing that only flew past", () => {
		const mask = emptyMask(SIZE, SIZE);
		expect(reveal(mask, [look([1000, -2000], [400, 200]), look([3000, -2000], [400, 200])])).toBe(false);
	});

	it("leaves out what a panel is over", () => {
		const mask = emptyMask(SIZE, SIZE);
		// The left 100 pixels of the screen.
		reveal(mask, [look([1000, -2000], [400, 200], 1, 0, (x) => x >= 100)]);
		expect(count(mask)).toBe(30 * 20);
		expect(seenAt(mask, 850, 2000)).toBe(false);
		expect(seenAt(mask, 905, 2000)).toBe(true);
	});

	it("turns with the view", () => {
		const mask = emptyMask(SIZE, SIZE);
		// A quarter turn, so a wide screen covers a tall area.
		reveal(mask, [look([1000, -2000], [400, 200], 1, Math.PI / 2)]);
		expect(count(mask)).toBe(20 * 40);
		expect(seenAt(mask, 1000, 1805)).toBe(true);
		expect(seenAt(mask, 1150, 2000)).toBe(false);
	});

	it("matches a turned view's screen to the slide the same way round as the viewport boxes", () => {
		const mask = emptyMask(SIZE, SIZE);
		// The ring's first corner is the screen's top left. A quarter turn puts
		// the screen's left edge at the bottom of the area it covers.
		reveal(mask, [look([1000, -2000], [400, 200], 1, Math.PI / 2, (x) => x < 100)]);
		expect(count(mask)).toBe(20 * 10);
		expect(seenAt(mask, 1000, 2195)).toBe(true);
		expect(seenAt(mask, 1000, 1805)).toBe(false);
	});

	it("copes with a view hanging off the slide, or nowhere near it", () => {
		const mask = emptyMask(SIZE, SIZE);
		reveal(mask, [look([0, 0], [400, 200])]);
		expect(count(mask)).toBe(20 * 10);
		expect(reveal(mask, [look([-5000, 5000], [400, 200])])).toBe(false);
	});

	it("marks something on the biggest test slide at full zoom on a phone", () => {
		expect(reveal(emptyMask(101832, 219976), [look([50000, -110000], [375, 600])])).toBe(true);
	});
});

describe("runsOf", () => {
	it("is the runs of new cells, right up to the ends", () => {
		const cells = new Uint8Array([1, 1, 0, 1, 1, 1, 0, 1]);
		expect(runsOf(cells, new Uint8Array(8))).toEqual([0, 2, 3, 3, 7, 1]);
		expect(runsOf(cells, new Uint8Array([1, 1, 0, 0, 1, 0, 0, 0]))).toEqual([3, 1, 5, 1, 7, 1]);
		expect(runsOf(cells, cells)).toEqual([]);
	});

	it("goes back on with applyRuns", () => {
		const cells = new Uint8Array([1, 1, 0, 1, 1, 1, 0, 1]);
		const copy = new Uint8Array(8);
		applyRuns(copy, runsOf(cells, copy));
		expect(copy).toEqual(cells);
	});
});

describe("shade", () => {
	it("starts fully covered", () => {
		const { width, height, cover } = shade(emptyMask(SIZE, SIZE / 2));
		expect([width, height]).toEqual([CELLS_LONG_SIDE / SHADE_BLOCK, CELLS_LONG_SIDE / SHADE_BLOCK / 2]);
		expect(cover.every((value) => value === 1)).toBe(true);
	});

	it("is part way at the edge of what's been viewed", () => {
		const mask = emptyMask(SIZE, SIZE);
		// The first block and a half across, one block down.
		reveal(mask, [look([60, -40], [120, 80])]);
		expect([...shade(mask).cover.slice(0, 3)]).toEqual([0, 0.5, 1]);
	});

	it("is every cell when the overview's zoomed in, so the edge stays where it is", () => {
		const mask = emptyMask(101832, 219976);
		// Slide 003: following a x20 view, then the whole slide.
		expect(shadeBlock(mask, 36)).toBe(1);
		expect(shadeBlock(mask, 219976 / 160)).toBe(SHADE_BLOCK);
		mask.seen[1] = 1;
		expect([...shade(mask, 1).cover.slice(0, 3)]).toEqual([1, 0, 1]);
	});

	it("doesn't count cells past the edge of the slide", () => {
		const mask = emptyMask(SIZE, SIZE / 100);
		mask.seen.fill(1);
		expect(shade(mask).cover.every((value) => value === 0)).toBe(true);
	});
});
