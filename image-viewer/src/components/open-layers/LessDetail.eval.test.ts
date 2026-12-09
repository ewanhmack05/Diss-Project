import type Geometry from "ol/geom/Geometry";
import LineString from "ol/geom/LineString";
import Polygon, { fromExtent } from "ol/geom/Polygon";
import { describe, expect, it } from "vitest";
import { detailLevel, pointCount, simplified, toleranceFor } from "./LessDetail";
import { Fitted, shapes } from "./stressMix";

function outlines(geometry: Geometry): number[][][] {
	if (geometry instanceof Polygon) return geometry.getCoordinates();
	if (geometry instanceof LineString) return [geometry.getCoordinates()];
	return [];
}

function distanceToSegment([px, py]: number[], [ax, ay]: number[], [bx, by]: number[]): number {
	const dx = bx - ax;
	const dy = by - ay;
	const length = dx * dx + dy * dy;
	const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Furthest a saved point ends up from what's drawn, in screen pixels. A
// shape drawn as its bounding box counts as its size, which is under a
// pixel or it wouldn't have been.
function worstError(original: Geometry, drawn: Geometry, resolution: number): number {
	if (drawn !== original && drawn instanceof Polygon && pointCount(drawn) === 5) {
		const box = fromExtent(original.getExtent()).getCoordinates();
		if (JSON.stringify(drawn.getCoordinates()) === JSON.stringify(box)) {
			const [x0, y0, x1, y1] = original.getExtent();
			return Math.max(x1 - x0, y1 - y0) / 2 / resolution;
		}
	}
	const drawnLines = outlines(drawn);
	let worst = 0;
	outlines(original).forEach((line, i) => {
		const target = drawnLines[i];
		for (const p of line) {
			const d = Math.min(...target.slice(1).map((b, j) => distanceToSegment(p, target[j], b)));
			worst = Math.max(worst, d / resolution);
		}
	});
	return worst;
}

const mix = shapes(2000);
const saved = mix.reduce((sum, g) => sum + pointCount(g), 0);

describe("less detail on seed_stress.py's mix", () => {
	const zooms = [1, 4, 16, 64, Fitted];
	const rows = zooms.map((resolution) => {
		const level = detailLevel(resolution);
		const drawn = mix.map((g) => simplified(g, level));
		return {
			resolution,
			level,
			points: drawn.reduce((sum, g) => sum + pointCount(g), 0),
			worst: Math.max(...mix.map((g, i) => worstError(g, drawn[i], resolution))),
		};
	});

	it("prints what the GPU gets at each zoom", () => {
		console.log(`2,000 shapes, ${saved} points as saved (${(saved / 2000).toFixed(1)} a shape)`);
		console.table(
			rows.map((r) => ({
				"slide px per screen px": r.resolution.toFixed(0),
				level: r.level,
				points: r.points,
				"of saved": `${((r.points / saved) * 100).toFixed(0)}%`,
				"worst error (screen px)": r.worst.toFixed(2),
			})),
		);
	});

	it("draws everything as saved zoomed right in", () => {
		expect(rows[0].points).toBe(saved);
	});

	it("draws under a fifth of the points at the fitted view", () => {
		expect(rows.at(-1)!.points / saved).toBeLessThan(0.2);
	});

	it("draws fewer points the further out you go", () => {
		rows.slice(1).forEach((row, i) => expect(row.points).toBeLessThanOrEqual(rows[i].points));
	});

	it("never puts a line more than half a screen pixel from where it was saved", () => {
		rows.forEach((row) => expect(row.worst).toBeLessThanOrEqual(0.5));
	});

	it("is half a pixel at most, by construction", () => {
		zooms.forEach((resolution) => expect(toleranceFor(detailLevel(resolution)) / resolution).toBeLessThanOrEqual(0.5));
	});
});
