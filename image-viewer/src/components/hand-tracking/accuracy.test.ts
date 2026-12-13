import { describe, expect, it } from "vitest";
import {
	circleFit,
	mmPerPx,
	rectangleError,
	rectangleGesture,
	rectangleTarget,
	strokeGesture,
	summarise,
	targetPoints,
	type PenEvent,
} from "./accuracy";

describe("targetPoints", () => {
	it("gives 20 points inside the margins, the same every time", () => {
		const a = targetPoints(1920, 1080);
		expect(a).toHaveLength(20);
		expect(targetPoints(1920, 1080)).toEqual(a);
		for (const p of a) {
			expect(p.x).toBeGreaterThan(1920 * 0.08);
			expect(p.x).toBeLessThan(1920 * 0.92);
			expect(p.y).toBeGreaterThan(1080 * 0.08);
			expect(p.y).toBeLessThan(1080 * 0.92);
		}
	});

	it("puts one in every grid cell, in a shuffled order", () => {
		const points = targetPoints(1000, 800);
		const cells = new Set(points.map((p) => `${Math.floor((p.x - 80) / 168)},${Math.floor((p.y - 64) / 168)}`));
		expect(cells.size).toBe(20);
		const rowOrder = points.map((p) => p.y);
		expect([...rowOrder].sort((a, b) => a - b)).not.toEqual(rowOrder);
	});
});

describe("summarise", () => {
	it("gives median, mean, 90th percentile and max", () => {
		const s = summarise([4, 1, 3, 2, 10])!;
		expect(s).toMatchObject({ count: 5, median: 3, mean: 4, max: 10 });
		expect(s.p90).toBeCloseTo(7.6, 9);
		expect(summarise([2, 4])!.median).toBe(3);
	});

	it("is null for nothing", () => {
		expect(summarise([])).toBeNull();
	});
});

describe("mmPerPx", () => {
	it("scales by the measured projected width", () => {
		expect(mmPerPx(2400, 1920)).toBe(1.25);
	});
});

describe("rectangles", () => {
	it("targets the middle of the window, moved per trial", () => {
		expect(rectangleTarget(1000, 1000, 0)).toEqual({ left: 300, top: 300, right: 700, bottom: 700 });
		expect(rectangleTarget(1000, 1000, 1).left).toBeCloseTo(220);
		expect(rectangleTarget(1000, 1000, 3)).toEqual(rectangleTarget(1000, 1000, 0));
	});

	it("scores a drawn rectangle by its corners, either diagonal", () => {
		const target = { left: 100, top: 100, right: 300, bottom: 200 };
		expect(rectangleError({ x: 100, y: 100 }, { x: 300, y: 200 }, target)).toBe(0);
		expect(rectangleError({ x: 300, y: 200 }, { x: 100, y: 100 }, target)).toBe(0);
		expect(rectangleError({ x: 110, y: 100 }, { x: 310, y: 200 }, target)).toBe(10);
	});

	const ev = (type: PenEvent["type"], x: number, y: number, t: number): PenEvent => ({ type, x, y, t });

	it("ends a mouse drag on the release", () => {
		const g = rectangleGesture();
		expect(g(ev("pointerdown", 10, 10, 0))).toBeNull();
		expect(g(ev("pointermove", 50, 50, 100))).toBeNull();
		expect(g(ev("pointerup", 200, 150, 900))).toEqual({ start: { x: 10, y: 10 }, end: { x: 200, y: 150 }, ms: 900 });
	});

	it("ends two clicks (or pinch and let go) on the second", () => {
		const g = rectangleGesture();
		expect(g(ev("pointerdown", 10, 10, 0))).toBeNull();
		expect(g(ev("pointerup", 12, 11, 30))).toBeNull();
		expect(g(ev("pointerdown", 200, 150, 1200))).toBeNull();
		expect(g(ev("pointerup", 200, 150, 1210))).toEqual({ start: { x: 10, y: 10 }, end: { x: 200, y: 150 }, ms: 1210 });
	});
});

describe("strokeGesture", () => {
	it("collects one stroke from down to up", () => {
		const g = strokeGesture();
		expect(g({ type: "pointermove", x: 0, y: 0, t: 0 })).toBeNull();
		g({ type: "pointerdown", x: 1, y: 1, t: 100 });
		g({ type: "pointermove", x: 2, y: 2, t: 133 });
		expect(g({ type: "pointerup", x: 3, y: 3, t: 400 })).toEqual({
			points: [
				{ x: 1, y: 1 },
				{ x: 2, y: 2 },
				{ x: 3, y: 3 },
			],
			ms: 300,
		});
		expect(g({ type: "pointermove", x: 4, y: 4, t: 500 })).toBeNull();
	});
});

describe("circleFit", () => {
	it("is zero off and fully round for a perfect circle", () => {
		const points = Array.from({ length: 72 }, (_, i) => ({ x: 500 + 100 * Math.cos((i / 72) * 2 * Math.PI), y: 400 + 100 * Math.sin((i / 72) * 2 * Math.PI) }));
		const fit = circleFit(points, { x: 500, y: 400 }, 100);
		expect(fit.meanDeviationPx).toBeCloseTo(0, 9);
		expect(fit.coverage).toBe(1);
	});

	it("measures how far off, and how little of the way round", () => {
		const half = Array.from({ length: 36 }, (_, i) => ({ x: 500 + 110 * Math.cos((i / 36) * Math.PI), y: 400 + 110 * Math.sin((i / 36) * Math.PI) }));
		const fit = circleFit(half, { x: 500, y: 400 }, 100);
		expect(fit.meanDeviationPx).toBeCloseTo(10, 9);
		expect(fit.coverage).toBeCloseTo(0.5, 1);
	});
});
