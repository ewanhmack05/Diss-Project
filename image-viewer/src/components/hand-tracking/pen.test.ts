import { describe, expect, it } from "vitest";
import { createPen } from "./pen";
import type { Landmark } from "./pinch";

// A hand in camera pixels: wrist to middle knuckle is 100px, index tip at tip.
function hand(tip: { x: number; y: number }, gap: number): Landmark[] {
	const points: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
	points[0] = { x: tip.x, y: tip.y + 200 };
	points[9] = { x: tip.x, y: tip.y + 100 };
	points[8] = tip;
	points[4] = { x: tip.x + gap, y: tip.y };
	return points;
}

// Doubles camera pixels onto the window.
const DOUBLE = [2, 0, 0, 0, 2, 0, 0, 0, 1];

describe("createPen", () => {
	it("maps the index tip through the homography", () => {
		const pen = createPen(DOUBLE);
		expect(pen.step(hand({ x: 100, y: 50 }, 60), 0)).toEqual({ point: { x: 200, y: 100 }, down: false, ratio: 0.6 });
	});

	it("goes down on a pinch and up on letting go", () => {
		const pen = createPen(DOUBLE);
		const tip = { x: 100, y: 50 };
		const downs = [60, 20, 30, 40, 60].map((gap, i) => pen.step(hand(tip, gap), i * 33)!.down);
		expect(downs).toEqual([false, true, true, false, false]);
	});

	it("lifts and forgets the filter when the hand is lost", () => {
		const pen = createPen(DOUBLE);
		pen.step(hand({ x: 100, y: 50 }, 10), 0);
		expect(pen.step(null, 33)).toBeNull();
		// Back somewhere else: no smoothing from the old spot, and not down until pinched again.
		expect(pen.step(hand({ x: 400, y: 300 }, 60), 66)).toEqual({ point: { x: 800, y: 600 }, down: false, ratio: 0.6 });
	});
});
