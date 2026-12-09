import earcut from "earcut";
import { asArray } from "ol/color";
import type Feature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import LineString from "ol/geom/LineString";
import MultiLineString from "ol/geom/MultiLineString";
import MultiPolygon from "ol/geom/MultiPolygon";
import Polygon from "ol/geom/Polygon";
import { simplified } from "./LessDetail";
import { ARROWHEAD_LENGTH_RATIO, arrowHeadMaxRadius } from "./Styles";

// What AnnotationLayer hands the GPU for a group of saved annotations, at
// one LessDetail level. Coordinates are relative to `origin` (the group's
// first point), so they fit a float32 without losing anything at full zoom.
//
// Outlines are segments, one instance each, drawn as a capsule (a line with
// round ends) - so joins and caps come for free and nothing needs
// triangulating. Circles are one instance each, drawn from their centre and
// radius, rather than as 50 segments. Fills are triangles. An arrow's head
// is one instance, a triangle at its last point, sized as arrowHeadStyle
// in Styles.ts sizes it.

// Per segment: p0 (2 floats), p1 (2), along, width, dashLength, colour (4 bytes).
export const SegmentStride = 32;
// Per circle: centre (2 floats), radius, width, dashLength, stroke colour (4 bytes), fill colour (4 bytes).
export const CircleStride = 28;
// Per fill vertex: x, y, colour (4 bytes).
export const FillStride = 12;
// Per arrowhead: tip (2 floats), direction (2), largest radius in screen
// pixels, the radius the last segment's length allows in slide pixels,
// colour (4 bytes). The shader takes the smaller at the current zoom.
export const ArrowStride = 28;

export interface Buffers {
	origin: [number, number];
	segments: ArrayBuffer;
	segmentCount: number;
	circles: ArrayBuffer;
	circleCount: number;
	fillVertices: ArrayBuffer;
	fillIndices: Uint32Array;
	arrows: ArrayBuffer;
	arrowCount: number;
}

interface Look {
	stroke: number[];
	fill: number[];
	width: number;
	// The whole outline's length in slide pixels when dashed, 0 when solid.
	// The shader sets the dash period from it, as Styles.ts' dashPeriod does.
	dashLength: number;
}

function lookOf(feature: Feature): Look {
	const width = (feature.get("strokeWidth") as number | undefined) ?? 2;
	return {
		stroke: asArray((feature.get("strokeColour") as string | undefined) ?? "#000"),
		fill: (feature.get("fillColour") as number[] | undefined) ?? [0, 0, 0, 0],
		width,
		dashLength: feature.get("dashed") === 1 ? ((feature.get("outlineLength") as number | undefined) ?? 0) : 0,
	};
}

// A saved circle is a 50-sided polygon. Anything with every corner the same
// distance from the middle is drawn as a true circle - checked on the points
// rather than trusting the shape name, so a circle that's been reshaped
// falls back to being drawn as the polygon it now is.
const CircleMinCorners = 16;
const CircleRoundness = 0.005;

export function asCircle(geometry: Geometry | undefined): { centre: [number, number]; radius: number } | null {
	if (!(geometry instanceof Polygon) || geometry.getLinearRingCount() !== 1) return null;
	const flat = geometry.getFlatCoordinates();
	const stride = geometry.getStride();
	const corners = flat.length / stride - 1;
	if (corners < CircleMinCorners) return null;
	let cx = 0;
	let cy = 0;
	for (let i = 0; i < corners; i++) {
		cx += flat[i * stride];
		cy += flat[i * stride + 1];
	}
	cx /= corners;
	cy /= corners;
	let min = Infinity;
	let max = 0;
	for (let i = 0; i < corners; i++) {
		const r = Math.hypot(flat[i * stride] - cx, flat[i * stride + 1] - cy);
		min = Math.min(min, r);
		max = Math.max(max, r);
	}
	if (!(max > 0) || (max - min) / max > CircleRoundness) return null;
	return { centre: [cx, cy], radius: (min + max) / 2 };
}

// The head goes on the saved shape's last segment, as the canvas layer
// puts it - not the simplified one's.
function arrowOf(feature: Feature): { tip: [number, number]; direction: [number, number]; length: number } | null {
	const geometry = feature.getGeometry();
	if (feature.get("shape") !== "arrow" || !(geometry instanceof LineString)) return null;
	const flat = geometry.getFlatCoordinates();
	const stride = geometry.getStride();
	if (flat.length < 2 * stride) return null;
	const [x1, y1] = [flat[flat.length - 2 * stride], flat[flat.length - 2 * stride + 1]];
	const [x2, y2] = [flat[flat.length - stride], flat[flat.length - stride + 1]];
	const length = Math.hypot(x2 - x1, y2 - y1);
	if (!(length > 0)) return null;
	return { tip: [x2, y2], direction: [(x2 - x1) / length, (y2 - y1) / length], length };
}

function packColour(bytes: Uint8Array, at: number, rgba: number[]): void {
	bytes[at] = rgba[0];
	bytes[at + 1] = rgba[1];
	bytes[at + 2] = rgba[2];
	bytes[at + 3] = Math.round((rgba[3] ?? 1) * 255);
}

function outlines(geometry: Geometry): { flat: number[]; stride: number; runs: [number, number][] }[] {
	if (geometry instanceof LineString) return [{ flat: geometry.getFlatCoordinates(), stride: geometry.getStride(), runs: [[0, geometry.getFlatCoordinates().length]] }];
	if (geometry instanceof Polygon || geometry instanceof MultiLineString) {
		let start = 0;
		const runs = geometry.getEnds().map((end): [number, number] => {
			const run: [number, number] = [start, end];
			start = end;
			return run;
		});
		return [{ flat: geometry.getFlatCoordinates(), stride: geometry.getStride(), runs }];
	}
	if (geometry instanceof MultiPolygon) return geometry.getPolygons().flatMap(outlines);
	return [];
}

function polygonsOf(geometry: Geometry): Polygon[] {
	if (geometry instanceof Polygon) return [geometry];
	if (geometry instanceof MultiPolygon) return geometry.getPolygons();
	return [];
}

function firstPoint(features: readonly Feature[]): [number, number] {
	for (const feature of features) {
		const flat = (feature.getGeometry() as { getFlatCoordinates?: () => number[] } | undefined)?.getFlatCoordinates?.();
		if (flat && flat.length >= 2) return [flat[0], flat[1]];
	}
	return [0, 0];
}

export function buildBuffers(features: readonly Feature[], level: number): Buffers {
	const origin = firstPoint(features);
	const [ox, oy] = origin;

	// Sized in a first pass so each buffer is allocated once.
	type Item = { look: Look; geometry: Geometry; circle: ReturnType<typeof asCircle>; arrow: ReturnType<typeof arrowOf>; thickness: number };
	const items: Item[] = [];
	let segmentCount = 0;
	let circleCount = 0;
	let fillVertexCount = 0;
	let arrowCount = 0;
	for (const feature of features) {
		const saved = feature.getGeometry();
		if (!saved) continue;
		const circle = asCircle(saved);
		const geometry = circle ? saved : simplified(saved, level);
		const arrow = arrowOf(feature);
		if (arrow) arrowCount++;
		items.push({ look: lookOf(feature), geometry, circle, arrow, thickness: (feature.get("lineThickness") as number | undefined) ?? 2 });
		if (circle) {
			circleCount++;
			continue;
		}
		for (const { stride, runs } of outlines(geometry)) {
			for (const [start, end] of runs) segmentCount += Math.max(0, (end - start) / stride - 1);
		}
		for (const polygon of polygonsOf(geometry)) fillVertexCount += polygon.getFlatCoordinates().length / polygon.getStride();
	}

	const segments = new ArrayBuffer(segmentCount * SegmentStride);
	const segFloats = new Float32Array(segments);
	const segBytes = new Uint8Array(segments);
	const circles = new ArrayBuffer(circleCount * CircleStride);
	const circleFloats = new Float32Array(circles);
	const circleBytes = new Uint8Array(circles);
	const fillVertices = new ArrayBuffer(fillVertexCount * FillStride);
	const fillFloats = new Float32Array(fillVertices);
	const fillBytes = new Uint8Array(fillVertices);
	const fillIndices: number[] = [];
	const arrows = new ArrayBuffer(arrowCount * ArrowStride);
	const arrowFloats = new Float32Array(arrows);
	const arrowBytes = new Uint8Array(arrows);
	let arrowAt = 0;

	let segment = 0;
	let circleAt = 0;
	let fillVertex = 0;
	for (const { look, geometry, circle, arrow, thickness } of items) {
		if (arrow) {
			const f = (arrowAt * ArrowStride) / 4;
			arrowFloats[f] = arrow.tip[0] - ox;
			arrowFloats[f + 1] = arrow.tip[1] - oy;
			arrowFloats[f + 2] = arrow.direction[0];
			arrowFloats[f + 3] = arrow.direction[1];
			arrowFloats[f + 4] = arrowHeadMaxRadius(thickness);
			arrowFloats[f + 5] = arrow.length * ARROWHEAD_LENGTH_RATIO;
			packColour(arrowBytes, arrowAt * ArrowStride + 24, look.stroke);
			arrowAt++;
		}
		if (circle) {
			const f = (circleAt * CircleStride) / 4;
			circleFloats[f] = circle.centre[0] - ox;
			circleFloats[f + 1] = circle.centre[1] - oy;
			circleFloats[f + 2] = circle.radius;
			circleFloats[f + 3] = look.width;
			circleFloats[f + 4] = look.dashLength;
			packColour(circleBytes, circleAt * CircleStride + 20, look.stroke);
			packColour(circleBytes, circleAt * CircleStride + 24, look.fill);
			circleAt++;
			continue;
		}
		for (const { flat, stride, runs } of outlines(geometry)) {
			for (const [start, end] of runs) {
				let along = 0;
				for (let i = start; i + stride < end; i += stride) {
					const x0 = flat[i] - ox;
					const y0 = flat[i + 1] - oy;
					const x1 = flat[i + stride] - ox;
					const y1 = flat[i + stride + 1] - oy;
					const f = (segment * SegmentStride) / 4;
					segFloats[f] = x0;
					segFloats[f + 1] = y0;
					segFloats[f + 2] = x1;
					segFloats[f + 3] = y1;
					segFloats[f + 4] = along;
					segFloats[f + 5] = look.width;
					segFloats[f + 6] = look.dashLength;
					packColour(segBytes, segment * SegmentStride + 28, look.stroke);
					along += Math.hypot(x1 - x0, y1 - y0);
					segment++;
				}
			}
		}
		for (const polygon of polygonsOf(geometry)) {
			const flat = polygon.getFlatCoordinates();
			const stride = polygon.getStride();
			const first = fillVertex;
			const xy: number[] = [];
			for (let i = 0; i < flat.length; i += stride) {
				xy.push(flat[i] - ox, flat[i + 1] - oy);
				fillFloats[fillVertex * 3] = flat[i] - ox;
				fillFloats[fillVertex * 3 + 1] = flat[i + 1] - oy;
				packColour(fillBytes, fillVertex * FillStride + 8, look.fill);
				fillVertex++;
			}
			const holes = polygon.getEnds().slice(0, -1).map((end) => end / stride);
			for (const index of earcut(xy, holes)) fillIndices.push(first + index);
		}
	}

	return { origin, segments, segmentCount, circles, circleCount, fillVertices, fillIndices: Uint32Array.from(fillIndices), arrows, arrowCount };
}
