// Pen down and up from how close thumb and forefinger are. Two thresholds
// rather than one, so a pinch sitting right on the line doesn't flicker.

type Landmark = { x: number; y: number };

// MediaPipe's hand landmark numbers.
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_KNUCKLE = 9;

// Pinch distance over hand size. Tune from recordings, see docs/hand-tracking.md.
const PINCH_DOWN = 0.25;
const PINCH_UP = 0.35;

function distance(a: Landmark, b: Landmark): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

// Thumb tip to index tip, divided by wrist to middle knuckle, so it doesn't
// change with how far the hand is from the camera. Null if the hand has no size.
function pinchRatio(hand: Landmark[]): number | null {
	const size = distance(hand[WRIST], hand[MIDDLE_KNUCKLE]);
	if (!(size > 0)) return null;
	return distance(hand[THUMB_TIP], hand[INDEX_TIP]) / size;
}

// Next pen state. No hand (null) lifts the pen, so losing the hand mid-stroke
// ends the stroke rather than leaving it stuck down.
function nextPenDown(down: boolean, ratio: number | null, thresholds = { down: PINCH_DOWN, up: PINCH_UP }): boolean {
	if (ratio === null) return false;
	if (down) return ratio <= thresholds.up;
	return ratio < thresholds.down;
}

export { pinchRatio, nextPenDown, PINCH_DOWN, PINCH_UP, WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_KNUCKLE };
export type { Landmark };
