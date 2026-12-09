import type Geometry from "ol/geom/Geometry";
import LineString from "ol/geom/LineString";
import Polygon from "ol/geom/Polygon";

// seed_stress.py's mix of shapes, the one docs/rendering.md was measured
// with - so the evals' numbers line up with map_bench.js's. Slide 003 is
// 101,832 x 219,976; fitted to 1600x900 that's about 244 slide pixels a
// screen pixel.
export const Width = 101_832;
export const Height = 219_976;
export const Fitted = Math.max(Width / 1600, Height / 900);

// seed_stress.py's SHAPES and SHAPE_WEIGHTS.
export const Shapes = ["rectangle", "circle", "polygon", "line", "arrow", "freehand"] as const;
const Weights = [2, 2, 2, 1, 1, 4];

// Same numbers every run.
function random(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function shapes(count: number): Geometry[] {
	const next = random(3);
	const between = (a: number, b: number) => a + next() * (b - a);
	const total = Weights.reduce((a, b) => a + b);
	return Array.from({ length: count }, () => {
		const cx = between(0.1 * Width, 0.9 * Width);
		const cy = between(-0.93 * Height, -0.07 * Height);
		const size = between(400, 4000);
		let pick = next() * total;
		const kind = Shapes[Weights.findIndex((w) => (pick -= w) < 0)];
		if (kind === "rectangle") {
			const h = size * between(0.4, 1.6);
			return new Polygon([
				[
					[cx, cy],
					[cx + size, cy],
					[cx + size, cy + h],
					[cx, cy + h],
					[cx, cy],
				],
			]);
		}
		if (kind === "circle" || kind === "polygon") {
			const n = kind === "circle" ? 50 : Math.floor(between(6, 21));
			const ring = Array.from({ length: n }, (_, i) => {
				const r = kind === "circle" ? size : size * between(0.5, 1);
				return [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)];
			});
			return new Polygon([[...ring, ring[0]]]);
		}
		if (kind === "line" || kind === "arrow") {
			const angle = between(0, 2 * Math.PI);
			return new LineString([
				[cx, cy],
				[cx + size * Math.cos(angle), cy + size * Math.sin(angle)],
			]);
		}
		const points: number[][] = [];
		let [x, y, angle] = [cx, cy, between(0, 2 * Math.PI)];
		for (let i = 0; i < 120; i++) {
			angle += between(-0.35, 0.35);
			x += (Math.cos(angle) * size) / 40;
			y += (Math.sin(angle) * size) / 40;
			points.push([x, y]);
		}
		return new LineString(points);
	});
}
