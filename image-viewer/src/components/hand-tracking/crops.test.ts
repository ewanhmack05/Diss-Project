import { describe, expect, it } from "vitest";
import { bounds, createCropPlanner, followCrop, grow, tileGrid, toFrame } from "./crops";

const FRAME = { w: 1920, h: 1080 };

// A hand 100px across with its middle at (x, y).
function hand(x: number, y: number, size = 100) {
	return [
		{ x: x - size / 2, y: y - size / 2 },
		{ x: x + size / 2, y: y + size / 2 },
		{ x, y },
	];
}

describe("tileGrid", () => {
	const tiles = tileGrid({ x: 0, y: 0, w: 1920, h: 1080 }, 384);

	it("covers the whole area with overlapping squares inside it", () => {
		for (const t of tiles) {
			expect(t.w).toBe(384);
			expect(t.h).toBe(384);
			expect(t.x).toBeGreaterThanOrEqual(0);
			expect(t.y).toBeGreaterThanOrEqual(0);
			expect(t.x + t.w).toBeLessThanOrEqual(1920);
			expect(t.y + t.h).toBeLessThanOrEqual(1080);
		}
		for (let x = 0; x < 1920; x += 37) {
			for (let y = 0; y < 1080; y += 37) {
				expect(tiles.some((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h)).toBe(true);
			}
		}
	});

	it("puts every 100px hand wholly inside at least one tile", () => {
		for (let x = 50; x <= 1870; x += 23) {
			for (let y = 50; y <= 1030; y += 23) {
				const b = bounds(hand(x, y));
				expect(tiles.some((t) => b.x >= t.x && b.y >= t.y && b.x + b.w <= t.x + t.w && b.y + b.h <= t.y + t.h)).toBe(true);
			}
		}
	});

	it("centres one tile on an area smaller than a tile", () => {
		expect(tileGrid({ x: 100, y: 100, w: 200, h: 200 }, 384)).toEqual([{ x: 8, y: 8, w: 384, h: 384 }]);
	});
});

describe("followCrop", () => {
	it("is a square three times the hand, centred on it", () => {
		expect(followCrop(hand(900, 500), FRAME)).toEqual({ x: 750, y: 350, w: 300, h: 300 });
	});

	it("is moved, not shrunk, at the frame's edge", () => {
		expect(followCrop(hand(30, 1060), FRAME)).toEqual({ x: 0, y: 780, w: 300, h: 300 });
	});

	it("never goes below the minimum or above the frame", () => {
		expect(followCrop(hand(900, 500, 10), FRAME).w).toBe(160);
		expect(followCrop(hand(900, 500, 1000), FRAME).w).toBe(1080);
	});
});

describe("toFrame and grow", () => {
	it("maps a crop's 0 to 1 back into frame pixels", () => {
		expect(toFrame([{ x: 0.5, y: 0.25 }], { x: 100, y: 200, w: 400, h: 400 })).toEqual([{ x: 300, y: 300 }]);
	});

	it("grows an area by a share of its size, inside the frame", () => {
		expect(grow({ x: 400, y: 200, w: 1000, h: 600 }, 0.1, FRAME)).toEqual({ x: 300, y: 140, w: 1200, h: 720 });
		expect(grow({ x: 0, y: 0, w: 1920, h: 1080 }, 0.2, FRAME)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
	});
});

describe("createCropPlanner", () => {
	it("searches a few tiles a frame, round and round", () => {
		const planner = createCropPlanner(FRAME, 3);
		const n = planner.tiles.length;
		const seen = new Set<string>();
		for (let i = 0; i < Math.ceil(n / 3); i++) planner.plan().forEach((t) => seen.add(`${t.x},${t.y}`));
		expect(seen.size).toBe(n);
		expect(planner.following).toBe(false);
	});

	it("follows a found hand with one crop, and goes back to searching when it's lost", () => {
		const planner = createCropPlanner(FRAME, 3);
		planner.found(hand(900, 500));
		expect(planner.following).toBe(true);
		expect(planner.plan()).toEqual([followCrop(hand(900, 500), FRAME)]);
		planner.found(null);
		expect(planner.following).toBe(false);
		// The first tile tried is the one nearest where the hand was.
		const first = planner.plan()[0];
		const centre = { x: first.x + first.w / 2, y: first.y + first.h / 2 };
		const nearest = Math.min(...planner.tiles.map((t) => Math.hypot(t.x + t.w / 2 - 900, t.y + t.h / 2 - 500)));
		expect(Math.hypot(centre.x - 900, centre.y - 500)).toBeCloseTo(nearest, 9);
	});

	it("searches only the area it's given, until it's cleared", () => {
		const planner = createCropPlanner(FRAME, 3);
		const all = planner.tiles.length;
		planner.setArea({ x: 300, y: 100, w: 800, h: 500 });
		expect(planner.tiles.length).toBeLessThan(all);
		for (const t of planner.tiles) {
			expect(t.x).toBeGreaterThanOrEqual(300);
			expect(t.x + t.w).toBeLessThanOrEqual(1100);
		}
		planner.setArea(null);
		expect(planner.tiles.length).toBe(all);
	});
});
