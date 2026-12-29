import { describe, expect, it } from "vitest";
import { DefaultColour } from "../annotation/Tools";
import type { Participant, Sketch, Viewport } from "./realtime";
import { readParticipant, readSketch, readViewport } from "./readPeople";
import { remoteCellCountFeatures, remoteRulerFeatures, remoteSketchFeatures } from "./sketch";

const viewport: Viewport = { center: [1, 2], resolution: 1, rotation: 0, extent: [0, 0, 2, 4], z: null, camera: null };
const shape = (geometry: unknown) => JSON.stringify({ type: "Feature", geometry, properties: null });
const LINE = shape({ type: "LineString", coordinates: [[0, 0], [5, 5]] });
const BOX = shape({ type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]]] });

const annotation = { tool: "annotation", data: { shape: "line", colour: "#ff0000", lineThickness: 2, lineStyle: "solid", geoJson: LINE } } as Sketch;
const ruler = { tool: "ruler", data: { from: [0, 0], to: [3, 4], done: false } } as Sketch;
const cellCount = { tool: "cellCount", data: { dots: [{ x: 1, y: 2, colour: "#00ff00" }], dotSize: 4, count: 1, roiGeoJson: BOX, slice: 3 } } as Sketch;
const box = { minX: 0, minY: 0, maxX: 1, maxY: 1, sliceFrom: 0, sliceTo: 2 };
const marker = { tool: "marker3d", data: { box, colour: "#ff0000" } } as Sketch;

const person = (over: Record<string, unknown>) => ({ connectionId: "c", displayName: "Guest", colour: "#fff", viewport, sketches: null, screen: null, ...over }) as unknown as Participant;

describe("readSketch", () => {
	it.each([annotation, ruler, cellCount, marker])("leaves a good $tool as it was", (sketch) => {
		expect(readSketch(sketch)).toEqual(sketch);
	});

	it.each([
		["nothing", null],
		["no data", { tool: "annotation" }],
		["a tool from a newer viewer", { tool: "lasso", data: {} }],
		["a shape that isn't GeoJSON", { tool: "annotation", data: { ...annotation.data, geoJson: "nonsense" } }],
		["no shape", { tool: "annotation", data: { colour: "#fff" } }],
		["a shape with no geometry", { tool: "annotation", data: { ...annotation.data, geoJson: shape(null) } }],
		["a shape with a corner nowhere", { tool: "annotation", data: { ...annotation.data, geoJson: shape({ type: "LineString", coordinates: [[0, null], [1, 1]] }) } }],
		["a ruler with one end", { tool: "ruler", data: { from: [0, 0] } }],
		["a count without dots", { tool: "cellCount", data: { count: 1, dotSize: 1 } }],
		["a marker without a box", { tool: "marker3d", data: { box: null, colour: "#fff" } }],
		["a marker with half a box", { tool: "marker3d", data: { box: { minX: 1 }, colour: "#fff" } }],
	])("is null for %s", (_, sketch) => {
		expect(readSketch(sketch)).toBeNull();
	});

	it("keeps what it can of a count, and mends a colour", () => {
		const read = readSketch({ tool: "cellCount", data: { dots: [null, { x: "1", y: 2 }, { x: 1, y: 2, colour: "red" }], dotSize: null, count: 3, roiGeoJson: "{}" } });
		expect(read?.data).toEqual({ dots: [{ x: 1, y: 2, colour: DefaultColour }], dotSize: 6, count: 3, roiGeoJson: null });
	});
});

describe("readViewport", () => {
	it("keeps a good one, slice and camera too", () => {
		const camera = { position: [0, 0, 1], target: [0, 0, 0], fov: 45 };
		expect(readViewport({ ...viewport, z: 3, camera })).toEqual({ ...viewport, z: 3, camera });
	});

	it("drops a camera or slice that makes no sense, and a view that doesn't altogether", () => {
		expect(readViewport({ ...viewport, z: "3", camera: { position: null } })).toEqual(viewport);
		expect(readViewport({ ...viewport, center: null })).toBeNull();
		expect(readViewport(null)).toBeNull();
	});
});

describe("readParticipant", () => {
	it("leaves everyone else's drawing on the map when one person's is broken", () => {
		const broken = readParticipant(
			person({
				viewport: { center: "here" },
				sketches: { annotation: { tool: "annotation", data: { geoJson: "{" } }, ruler: { tool: "ruler", data: {} }, cellCount: { tool: "cellCount", data: { dots: 1 } } },
				screen: { depth: { settings: null } },
			}),
		);
		const fine = readParticipant(person({ sketches: { annotation, ruler, cellCount } }));
		expect([broken.viewport, broken.sketches, broken.screen?.depth]).toEqual([null, {}, null]);

		const others = [broken, fine];
		expect(remoteSketchFeatures(others)).toHaveLength(1);
		expect(remoteRulerFeatures(others)).toHaveLength(1);
		expect(remoteCellCountFeatures(others)).toHaveLength(2);
	});
});
