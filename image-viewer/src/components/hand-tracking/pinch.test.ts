import { describe, expect, it } from "vitest";
import { nextPenDown, pinchRatio, PINCH_DOWN, PINCH_UP, type Landmark } from "./pinch";

function hand(pinchGap: number, scale = 1): Landmark[] {
	const points: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
	points[0] = { x: 0.5, y: 0.9 };
	points[9] = { x: 0.5, y: 0.9 - 0.2 * scale };
	points[4] = { x: 0.4, y: 0.6 };
	points[8] = { x: 0.4 + pinchGap * scale, y: 0.6 };
	return points;
}

function run(ratios: (number | null)[]): boolean[] {
	let down = false;
	return ratios.map((r) => (down = nextPenDown(down, r)));
}

describe("pinchRatio", () => {
	it("is the gap over the hand size, whatever the distance from the camera", () => {
		expect(pinchRatio(hand(0.05))).toBeCloseTo(0.25, 9);
		expect(pinchRatio(hand(0.05, 0.4))).toBeCloseTo(0.25, 9);
		expect(pinchRatio(hand(0.05, 2.5))).toBeCloseTo(0.25, 9);
	});

	it("is null for a hand with no size", () => {
		expect(pinchRatio(hand(0.05, 0))).toBeNull();
	});
});

describe("nextPenDown", () => {
	it("goes down below the lower threshold and up above the upper one", () => {
		expect(run([0.6, 0.4, 0.24, 0.2, 0.3, 0.34, 0.36, 0.5])).toEqual([false, false, true, true, true, true, false, false]);
	});

	it("doesn't flicker on noise around either threshold", () => {
		// Noise of +-0.04 around each threshold stays inside the 0.1 gap between them.
		const nearDown = [0.27, 0.23, 0.27, 0.22, 0.28, 0.24, 0.29];
		const nearUp = [0.33, 0.37, 0.32, 0.36, 0.34, 0.38, 0.31];
		const states = run([0.6, ...nearDown, ...nearUp]);
		const changes = states.filter((s, i) => i > 0 && s !== states[i - 1]).length;
		// One down (first time under 0.25), one up (first time over 0.35).
		expect(changes).toBe(2);
		expect(states.indexOf(true)).toBe(2);
		// Still down on 0.33, up on the 0.37 after it.
		expect(states.lastIndexOf(true)).toBe(1 + nearDown.length);
	});

	it("treats the thresholds as down below, up above", () => {
		expect(nextPenDown(false, PINCH_DOWN)).toBe(false);
		expect(nextPenDown(true, PINCH_UP)).toBe(true);
	});

	it("lifts the pen when the hand is lost", () => {
		expect(run([0.1, 0.1, null, 0.1])).toEqual([true, true, false, true]);
	});

	it("takes other thresholds", () => {
		expect(nextPenDown(false, 0.3, { down: 0.32, up: 0.4 })).toBe(true);
	});
});
