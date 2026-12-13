import { applyHomography, type Homography, type Point } from "./homography";
import { oneEuroPoint, DEFAULT_ONE_EURO, type OneEuroOptions } from "./oneEuro";
import { INDEX_TIP, nextPenDown, pinchRatio, PINCH_DOWN, PINCH_UP, type Landmark } from "./pinch";

// One camera frame's hand (landmarks in camera pixels) to where the pen is on
// the window and whether it's down. Null when there's no hand.

interface PenState {
	point: Point;
	down: boolean;
	ratio: number | null;
}

interface PenOptions {
	filter?: OneEuroOptions;
	thresholds?: { down: number; up: number };
}

function createPen(homography: Homography, options: PenOptions = {}) {
	const filter = oneEuroPoint(options.filter ?? DEFAULT_ONE_EURO);
	const thresholds = options.thresholds ?? { down: PINCH_DOWN, up: PINCH_UP };
	let down = false;
	return {
		// t in milliseconds.
		step(hand: Landmark[] | null, t: number): PenState | null {
			if (!hand) {
				down = false;
				filter.reset();
				return null;
			}
			const ratio = pinchRatio(hand);
			down = nextPenDown(down, ratio, thresholds);
			const point = filter.filter(applyHomography(homography, hand[INDEX_TIP]), t / 1000);
			return { point, down, ratio };
		},
	};
}

export { createPen };
export type { PenState, PenOptions };
