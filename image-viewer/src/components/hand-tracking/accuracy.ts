import type { Point } from "./homography";

// The maths behind the accuracy and timing harness (AccuracyTest.tsx).

type Rect = { left: number; top: number; right: number; bottom: number };
type PenEvent = { type: "pointerdown" | "pointermove" | "pointerup"; x: number; y: number; t: number };

interface Summary {
	count: number;
	median: number;
	mean: number;
	p90: number;
	max: number;
}

// Repeatable, so every run shows the same targets in the same order.
function seeded(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

// A cols x rows grid over the window, each point jittered inside its cell and
// the order shuffled - even coverage, but no walking along a row.
function targetPoints(width: number, height: number, cols = 5, rows = 4, margin = 0.08, seed = 1): Point[] {
	const rand = seeded(seed);
	const left = width * margin;
	const top = height * margin;
	const cellW = (width * (1 - 2 * margin)) / cols;
	const cellH = (height * (1 - 2 * margin)) / rows;
	const points: Point[] = [];
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			points.push({
				x: left + cellW * (c + 0.5 + (rand() - 0.5) * 0.5),
				y: top + cellH * (r + 0.5 + (rand() - 0.5) * 0.5),
			});
		}
	}
	for (let i = points.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[points[i], points[j]] = [points[j], points[i]];
	}
	return points;
}

function summarise(values: number[]): Summary | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const at = (q: number) => {
		const i = (sorted.length - 1) * q;
		const lo = Math.floor(i);
		return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
	};
	return {
		count: sorted.length,
		median: at(0.5),
		mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
		p90: at(0.9),
		max: sorted[sorted.length - 1],
	};
}

function distance(a: Point, b: Point) {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

// Millimetres on the wall per window pixel, from the measured width of the
// projected window.
function mmPerPx(projectedWidthMm: number, windowWidthPx: number) {
	return projectedWidthMm / windowWidthPx;
}

// The trial rectangles: the middle half of the window, nudged per trial.
function rectangleTarget(width: number, height: number, trial: number): Rect {
	const dx = [0, -0.08, 0.08][trial % 3] * width;
	const dy = [0, 0.06, -0.06][trial % 3] * height;
	return { left: width * 0.3 + dx, top: height * 0.3 + dy, right: width * 0.7 + dx, bottom: height * 0.7 + dy };
}

// A drawn rectangle from two corners against the target: mean distance of
// the four corners, matched after sorting so either diagonal counts.
function rectangleError(a: Point, b: Point, target: Rect): number {
	const drawn = { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
	const corners = (r: Rect) => [
		{ x: r.left, y: r.top },
		{ x: r.right, y: r.top },
		{ x: r.right, y: r.bottom },
		{ x: r.left, y: r.bottom },
	];
	const t = corners(target);
	return corners(drawn).reduce((sum, c, i) => sum + distance(c, t[i]), 0) / 4;
}

// Pen events to a rectangle the way the viewer draws one: it starts on the
// first press and ends on the first release far enough from the start - a
// drag (mouse down, move, up) or two clicks (mouse, or pinch then let go).
const MIN_RECTANGLE_PX = 10;

function rectangleGesture() {
	let start: (Point & { t: number }) | null = null;
	return (e: PenEvent): { start: Point; end: Point; ms: number } | null => {
		if (e.type === "pointerdown" && !start) start = { x: e.x, y: e.y, t: e.t };
		if (e.type === "pointerup" && start && distance(start, e) >= MIN_RECTANGLE_PX) {
			return { start: { x: start.x, y: start.y }, end: { x: e.x, y: e.y }, ms: e.t - start.t };
		}
		return null;
	};
}

// Pen events to a single freehand stroke: down, the moves while down, up.
function strokeGesture() {
	let points: Point[] | null = null;
	let startT = 0;
	return (e: PenEvent): { points: Point[]; ms: number } | null => {
		if (e.type === "pointerdown") {
			points = [{ x: e.x, y: e.y }];
			startT = e.t;
		} else if (points && e.type === "pointermove") {
			points.push({ x: e.x, y: e.y });
		} else if (points && e.type === "pointerup") {
			points.push({ x: e.x, y: e.y });
			const done = { points, ms: e.t - startT };
			points = null;
			return done;
		}
		return null;
	};
}

// How well a stroke follows a circle: the mean distance of its points from
// the outline, and how much of the way round it got (share of 36 slices).
function circleFit(points: Point[], centre: Point, radius: number): { meanDeviationPx: number; coverage: number } {
	if (points.length === 0) return { meanDeviationPx: Number.NaN, coverage: 0 };
	const slices = new Set<number>();
	let sum = 0;
	for (const p of points) {
		sum += Math.abs(distance(p, centre) - radius);
		const angle = Math.atan2(p.y - centre.y, p.x - centre.x);
		slices.add(Math.floor(((angle + Math.PI) / (2 * Math.PI)) * 36) % 36);
	}
	return { meanDeviationPx: sum / points.length, coverage: slices.size / 36 };
}

export {
	targetPoints,
	summarise,
	distance,
	mmPerPx,
	rectangleTarget,
	rectangleError,
	rectangleGesture,
	strokeGesture,
	circleFit,
	MIN_RECTANGLE_PX,
};
export type { Rect, PenEvent, Summary };
