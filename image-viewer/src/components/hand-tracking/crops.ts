import type { Point } from "./homography";

// Which parts of the camera frame to run the hand model on. MediaPipe's palm
// detector shrinks whatever it's given to 192px wide, and a camera that sees
// the whole projected window sees a hand a few percent of its width - about
// 5px by then, too small to find. So it searches overlapping tiles a few at
// a time, then follows the hand with a crop round it. See
// docs/hand-tracking.md.

type Rect = { x: number; y: number; w: number; h: number };

// Tiles a fifth of the frame's width: a palm comes out 20-30px to the detector.
const TILES_ACROSS = 5;
// More than a whole hand (about 105px in a 1920px frame at a 2.4m wall), so a hand
// on a seam is still whole in one tile.
const TILE_OVERLAP = 0.4;
// Tiles tried per frame while searching. Each is about 22ms on the GPU on the
// Lenovo laptop, so 2 keeps searching near 20fps.
const TILES_PER_FRAME = 2;
// The follow crop is this many times the hand's size, and never smaller than MIN_FOLLOW_PX.
const FOLLOW_SCALE = 3;
const MIN_FOLLOW_PX = 160;

// Positions from start to end, size apart at most step, the last one flush with the end.
function spans(start: number, length: number, size: number, step: number): number[] {
	if (length <= size) return [start + (length - size) / 2];
	const out: number[] = [];
	for (let at = start; at + size < start + length; at += step) out.push(at);
	out.push(start + length - size);
	return out;
}

// Square tiles covering area, overlapping so a hand on an edge is whole in one of them.
function tileGrid(area: Rect, size: number, overlap = TILE_OVERLAP): Rect[] {
	const step = size * (1 - overlap);
	const tiles: Rect[] = [];
	for (const y of spans(area.y, area.h, size, step)) {
		for (const x of spans(area.x, area.w, size, step)) tiles.push({ x, y, w: size, h: size });
	}
	return tiles;
}

function bounds(points: Point[]): Rect {
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Moved, not shrunk, to stay inside the frame - the model wants it square.
function clampInto(r: Rect, frame: { w: number; h: number }): Rect {
	const w = Math.min(r.w, frame.w);
	const h = Math.min(r.h, frame.h);
	return { x: Math.min(Math.max(r.x, 0), frame.w - w), y: Math.min(Math.max(r.y, 0), frame.h - h), w, h };
}

// A square round the hand, FOLLOW_SCALE times its size, inside the frame.
function followCrop(hand: Point[], frame: { w: number; h: number }, scale = FOLLOW_SCALE, min = MIN_FOLLOW_PX): Rect {
	const box = bounds(hand);
	const side = Math.min(Math.max(Math.max(box.w, box.h) * scale, min), frame.w, frame.h);
	return clampInto({ x: box.x + box.w / 2 - side / 2, y: box.y + box.h / 2 - side / 2, w: side, h: side }, frame);
}

// Area grown by margin (a share of its size) on every side, inside the frame.
function grow(area: Rect, margin: number, frame: { w: number; h: number }): Rect {
	const x = Math.max(0, area.x - area.w * margin);
	const y = Math.max(0, area.y - area.h * margin);
	return { x, y, w: Math.min(frame.w, area.x + area.w * (1 + margin)) - x, h: Math.min(frame.h, area.y + area.h * (1 + margin)) - y };
}

// Landmarks the model gave for a crop (0 to 1 across it) back to frame pixels.
function toFrame(points: { x: number; y: number }[], crop: Rect): Point[] {
	return points.map((p) => ({ x: crop.x + p.x * crop.w, y: crop.y + p.y * crop.h }));
}

// What to look at each frame: the follow crop while there's a hand, otherwise
// the next few tiles, round and round. A lost hand is looked for first in the
// tile nearest where it was. area (frame pixels) narrows the search, e.g. to
// the projected window once calibrated.
function createCropPlanner(frame: { w: number; h: number }, perFrame = TILES_PER_FRAME) {
	const tileSize = Math.round(Math.min(frame.w / TILES_ACROSS, frame.h));
	let tiles = tileGrid({ x: 0, y: 0, w: frame.w, h: frame.h }, tileSize);
	let next = 0;
	let hand: Point[] | null = null;
	return {
		get tiles() {
			return tiles;
		},
		get following() {
			return hand !== null;
		},
		setArea(area: Rect | null) {
			tiles = tileGrid(area ? clampInto(area, frame) : { x: 0, y: 0, w: frame.w, h: frame.h }, tileSize);
			next = 0;
		},
		plan(): Rect[] {
			if (hand) return [followCrop(hand, frame)];
			const out: Rect[] = [];
			for (let i = 0; i < Math.min(perFrame, tiles.length); i++) out.push(tiles[(next + i) % tiles.length]);
			next = (next + out.length) % tiles.length;
			return out;
		},
		found(points: Point[] | null) {
			if (!points && hand) {
				const box = bounds(hand);
				const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
				const dist = (t: Rect) => Math.hypot(t.x + t.w / 2 - c.x, t.y + t.h / 2 - c.y);
				next = tiles.reduce((best, t, i) => (dist(t) < dist(tiles[best]) ? i : best), 0);
			}
			hand = points;
		},
	};
}

export { tileGrid, followCrop, toFrame, grow, bounds, createCropPlanner, TILES_PER_FRAME };
export type { Rect };
