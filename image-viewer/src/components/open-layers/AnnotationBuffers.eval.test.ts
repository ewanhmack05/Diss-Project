import Feature from "ol/Feature";
import { describe, expect, it } from "vitest";
import { buildBuffers } from "./AnnotationBuffers";
import { BuildBudgetMs, ChunkSize } from "./AnnotationLayer";
import { detailLevel, pointCount, simplified } from "./LessDetail";
import { setAnnotationRenderProperties } from "./Styles";
import { Fitted, shapes } from "./stressMix";

// What the custom layer hands the GPU for seed_stress.py's mix, against
// what OpenLayers' WebGL layer gets (every point of the LessDetail copy),
// and how long a chunk takes to build - AnnotationLayer builds chunks
// within a budget a frame, so one has to fit in it.

const features = shapes(25_000).map((geometry) => {
	const feature = new Feature({ geometry, colour: "#3080ff", lineThickness: 2 });
	setAnnotationRenderProperties(feature);
	return feature;
});

describe("custom layer buffers on seed_stress.py's mix", () => {
	const zooms = [1, 16, Fitted];
	const rows = zooms.map((resolution) => {
		const level = detailLevel(resolution);
		const buffers = buildBuffers(features, level);
		const olPoints = features.reduce((sum, f) => sum + pointCount(simplified(f.getGeometry()!, level)), 0);
		const bytes = buffers.segments.byteLength + buffers.circles.byteLength + buffers.fillVertices.byteLength + buffers.fillIndices.byteLength;
		return { resolution, level, olPoints, segments: buffers.segmentCount, circles: buffers.circleCount, megabytes: bytes / 2 ** 20 };
	});

	it("prints what the GPU gets at each zoom", () => {
		console.table(
			rows.map((r) => ({
				"slide px per screen px": r.resolution.toFixed(0),
				level: r.level,
				"OL points": r.olPoints,
				segments: r.segments,
				circles: r.circles,
				MB: r.megabytes.toFixed(1),
			})),
		);
	});

	it("draws every circle as one instance", () => {
		// seed_stress.py's weights give circles 2 in 12.
		for (const r of rows) expect(r.circles / features.length).toBeCloseTo(2 / 12, 1);
	});

	it("has fewer things to draw than OpenLayers has points", () => {
		for (const r of rows) expect(r.segments + r.circles).toBeLessThan(r.olPoints);
	});

	// What a chunk's build time grows with. Deterministic, so it can gate:
	// the 25k mix measured ~4ms a chunk at this size (median, Node, on its
	// own), well inside the budget.
	it("keeps a chunk's work about the same as when it was timed", () => {
		const chunk = features.slice(0, ChunkSize);
		const buffers = buildBuffers(chunk, 0);
		expect(buffers.segmentCount + buffers.circleCount + buffers.fillIndices.length / 3).toBeLessThan(40_000);
	});

	// Wall-clock, so only when asked - the rest of the suite running
	// alongside makes it fail at random. VITE_TIMING=1 npx vitest run AnnotationBuffers.eval
	it.runIf(import.meta.env.VITE_TIMING)("builds a chunk inside a frame's budget", () => {
		const chunk = features.slice(0, ChunkSize);
		buildBuffers(chunk, 0);
		const times = Array.from({ length: 10 }, () => {
			const start = performance.now();
			buildBuffers(chunk, 0);
			return performance.now() - start;
		}).sort((a, b) => a - b);
		console.log(`${ChunkSize} shapes at full detail: fastest ${times[0].toFixed(1)}ms, median ${times[5].toFixed(1)}ms to build`);
		// Node isn't the browser, and the GPU upload isn't in this, so it's a
		// guide - over the budget here means chunks are too big.
		expect(times[5]).toBeLessThan(BuildBudgetMs);
	});
});
