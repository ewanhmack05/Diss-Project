import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import MultiPolygon from "ol/geom/MultiPolygon";
import Polygon from "ol/geom/Polygon";
import { describe, expect, it } from "vitest";
import { ArrowStride, asCircle, buildBuffers, CircleStride, FillStride, SegmentStride } from "./AnnotationBuffers";
import { ARROWHEAD_LENGTH_RATIO, arrowHeadMaxRadius, arrowHeadRadius, setAnnotationRenderProperties } from "./Styles";

function saved(geometry: LineString | Polygon | MultiPolygon, props: Record<string, unknown> = {}): Feature {
	const feature = new Feature({ geometry, colour: "#ff8000", lineThickness: 3, ...props });
	setAnnotationRenderProperties(feature);
	return feature;
}

function ring(n: number, r: (i: number) => number, cx = 1000, cy = 2000): number[][] {
	const points = Array.from({ length: n }, (_, i) => [cx + r(i) * Math.cos((2 * Math.PI * i) / n), cy + r(i) * Math.sin((2 * Math.PI * i) / n)]);
	return [...points, points[0]];
}

function segment(buffers: ReturnType<typeof buildBuffers>, i: number) {
	const floats = new Float32Array(buffers.segments, i * SegmentStride, 7);
	const bytes = new Uint8Array(buffers.segments, i * SegmentStride + 28, 4);
	return { p0: [floats[0], floats[1]], p1: [floats[2], floats[3]], along: floats[4], width: floats[5], dashLength: floats[6], colour: [...bytes] };
}

describe("asCircle", () => {
	it("finds the circle tool's 50-sided polygon", () => {
		const circle = asCircle(new Polygon([ring(50, () => 300)]));
		expect(circle?.centre[0]).toBeCloseTo(1000, 6);
		expect(circle?.centre[1]).toBeCloseTo(2000, 6);
		expect(circle?.radius).toBeCloseTo(300, 6);
	});

	it("leaves an ellipse, a reshaped circle and a hexagon as polygons", () => {
		const ellipse = new Polygon([ring(50, (i) => 300 + 100 * Math.abs(Math.cos((2 * Math.PI * i) / 50)))]);
		const dented = new Polygon([ring(50, (i) => (i === 7 ? 250 : 300))]);
		expect(asCircle(ellipse)).toBeNull();
		expect(asCircle(dented)).toBeNull();
		expect(asCircle(new Polygon([ring(6, () => 300)]))).toBeNull();
	});

	it("leaves lines and polygons with holes alone", () => {
		expect(asCircle(new LineString(ring(50, () => 300)))).toBeNull();
		expect(asCircle(new Polygon([ring(50, () => 300), ring(50, () => 100)]))).toBeNull();
		expect(asCircle(undefined)).toBeNull();
	});
});

describe("buildBuffers", () => {
	it("makes a segment per pair of points, relative to the first point", () => {
		const line = saved(
			new LineString([
				[100_000, -200_000],
				[100_003, -199_996],
				[100_003, -199_990],
			]),
		);
		const buffers = buildBuffers([line], 0);
		expect(buffers.origin).toEqual([100_000, -200_000]);
		expect(buffers.segmentCount).toBe(2);
		expect(buffers.segments.byteLength).toBe(2 * SegmentStride);
		expect(segment(buffers, 0)).toEqual({ p0: [0, 0], p1: [3, 4], along: 0, width: 3, dashLength: 0, colour: [255, 128, 0, 255] });
		// along carries on from where the last segment ended, so dashes do too.
		expect(segment(buffers, 1)).toMatchObject({ p0: [3, 4], p1: [3, 10], along: 5 });
		expect(buffers.circleCount).toBe(0);
		expect(buffers.fillIndices.length).toBe(0);
	});

	it("outlines and fills a polygon, closing edge included", () => {
		const square = saved(
			new Polygon([
				[
					[0, 0],
					[10, 0],
					[10, 10],
					[0, 10],
					[0, 0],
				],
			]),
		);
		const buffers = buildBuffers([square], 0);
		expect(buffers.segmentCount).toBe(4);
		expect(segment(buffers, 3)).toMatchObject({ p0: [0, 10], p1: [0, 0], along: 30 });
		expect(buffers.fillVertices.byteLength).toBe(5 * FillStride);
		// Two triangles, filled at 20% as Styles.ts does.
		expect(buffers.fillIndices.length).toBe(6);
		expect([...new Uint8Array(buffers.fillVertices, 8, 4)]).toEqual([255, 128, 0, 51]);
	});

	it("draws a circle as one instance, not 50 segments", () => {
		const circle = saved(new Polygon([ring(50, () => 300, 5000, 6000)]), { lineStyle: "dashed" });
		const buffers = buildBuffers([circle], 0);
		expect(buffers.segmentCount).toBe(0);
		expect(buffers.fillIndices.length).toBe(0);
		expect(buffers.circleCount).toBe(1);
		const floats = new Float32Array(buffers.circles, 0, 5);
		expect(floats[0]).toBeCloseTo(5000 - buffers.origin[0], 3);
		expect(floats[1]).toBeCloseTo(6000 - buffers.origin[1], 3);
		expect(floats[2]).toBeCloseTo(300, 3);
		expect(floats[3]).toBe(3);
		expect(floats[4]).toBeCloseTo(circle.get("outlineLength"), 0);
		expect([...new Uint8Array(buffers.circles, 20, 8)]).toEqual([255, 128, 0, 255, 255, 128, 0, 51]);
		expect(buffers.circles.byteLength).toBe(CircleStride);
	});

	it("carries the dash length only for dashed shapes", () => {
		const dashed = saved(
			new LineString([
				[0, 0],
				[30, 40],
			]),
			{ lineStyle: "dashed" },
		);
		expect(segment(buildBuffers([dashed], 0), 0).dashLength).toBe(50);
	});

	it("fills a polygon with a hole around the hole", () => {
		const outer = [
			[0, 0],
			[30, 0],
			[30, 30],
			[0, 30],
			[0, 0],
		];
		const hole = [
			[10, 10],
			[10, 20],
			[20, 20],
			[20, 10],
			[10, 10],
		];
		const buffers = buildBuffers([saved(new Polygon([outer, hole]))], 0);
		expect(buffers.segmentCount).toBe(8);
		// 8 corners, a hole: 8 triangles.
		expect(buffers.fillIndices.length).toBe(24);
	});

	it("takes multipolygons apart", () => {
		const a = ring(4, () => 10, 0, 0);
		const b = ring(4, () => 10, 100, 0);
		const buffers = buildBuffers([saved(new MultiPolygon([[a], [b]]))], 0);
		expect(buffers.segmentCount).toBe(8);
		expect(buffers.fillIndices.length).toBe(12);
		// The second square's triangles point at its own 5 vertices, after the first's.
		const second = [...buffers.fillIndices.slice(6)];
		expect(second.every((i) => i >= 5 && i < 10)).toBe(true);
	});

	it("uses fewer points zoomed out, but never simplifies a circle", () => {
		const wiggly = saved(new LineString(Array.from({ length: 200 }, (_, i) => [i * 2, Math.sin(i) * 0.5])));
		const circle = saved(new Polygon([ring(50, () => 3000)]));
		const full = buildBuffers([wiggly, circle], 0);
		const coarse = buildBuffers([wiggly, circle], 3);
		expect(full.segmentCount).toBe(199);
		expect(coarse.segmentCount).toBeLessThan(10);
		expect(coarse.circleCount).toBe(1);
	});

	it("puts an arrowhead on an arrow's last point, pointing along its last segment", () => {
		const arrow = saved(
			new LineString([
				[0, 0],
				[0, 100],
				[300, 500],
			]),
			{ shape: "arrow" },
		);
		const buffers = buildBuffers([arrow], 0);
		expect(buffers.arrowCount).toBe(1);
		expect(buffers.arrows.byteLength).toBe(ArrowStride);
		const floats = new Float32Array(buffers.arrows, 0, 6);
		expect([...floats.slice(0, 4)].map((n) => +n.toFixed(4))).toEqual([300, 500, 0.6, 0.8]);
		// Largest size for a 3px line, and 9/40 of the 500px last segment.
		expect(floats[4]).toBe(arrowHeadMaxRadius(3));
		expect(floats[5]).toBeCloseTo(500 * ARROWHEAD_LENGTH_RATIO, 4);
		expect([...new Uint8Array(buffers.arrows, 24, 4)]).toEqual([255, 128, 0, 255]);
	});

	it("sizes the head the way the canvas arrowhead does", () => {
		// arrowHeadRadius takes the length in screen pixels - the shader does
		// min(floats[4], floats[5] / resolution), which has to come out the same.
		for (const [thickness, length, resolution] of [
			[2, 4000, 8],
			[2, 40, 8],
			[6, 1000, 1],
		]) {
			const arrow = saved(
				new LineString([
					[0, 0],
					[length, 0],
				]),
				{ shape: "arrow", lineThickness: thickness },
			);
			const floats = new Float32Array(buildBuffers([arrow], 0).arrows, 0, 6);
			expect(Math.min(floats[4], floats[5] / resolution)).toBeCloseTo(arrowHeadRadius(thickness, length / resolution), 4);
		}
	});

	it("leaves arrowheads off lines and zero-length arrows", () => {
		const line = saved(
			new LineString([
				[0, 0],
				[10, 0],
			]),
			{ shape: "line" },
		);
		const stub = saved(
			new LineString([
				[5, 5],
				[5, 5],
			]),
			{ shape: "arrow" },
		);
		expect(buildBuffers([line, stub], 0).arrowCount).toBe(0);
	});

	it("skips features without a shape, and builds nothing from nothing", () => {
		const empty = buildBuffers([new Feature()], 0);
		expect(empty).toMatchObject({ origin: [0, 0], segmentCount: 0, circleCount: 0 });
		expect(empty.fillIndices.length).toBe(0);
	});
});
