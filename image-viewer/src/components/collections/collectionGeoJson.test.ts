import { describe, expect, it } from "vitest";
import type { Annotation } from "../../interfaces/Annotation";
import type { CellCount } from "../../interfaces/CellCount";
import { collectionToGeoJson, exportFileName, parseImport, type FullCollection } from "./collectionGeoJson";

const stored = (geometry: unknown) => JSON.stringify({ type: "Feature", geometry, properties: null });

const square = [
	[10, -10],
	[20, -10],
	[20, -20],
	[10, -20],
	[10, -10],
];

const annotation: Annotation = {
	id: "a1",
	label: "Tumour edge",
	notes: "check this",
	colour: "#FB0909",
	shape: "rectangle",
	lineStyle: "dashed",
	lineThickness: 4,
	geoJson: stored({ type: "Polygon", coordinates: [square] }),
	groupId: "g1",
	created: "2026-10-01T00:00:00.000Z",
	createdByName: "Alice",
};

const cellCount: CellCount = {
	id: "c1",
	label: "Mitoses",
	notes: "",
	dots: JSON.stringify([
		{ x: 12, y: -14, colour: "#0913FB" },
		{ x: 15, y: -16, colour: "#FB0909", placedBy: { userId: "bob", name: "Bob" } },
	]),
	withAnnotation: true,
	withRoi: true,
	count: 2,
	dotSize: 8,
	locationX: 15,
	locationY: -15,
	regionOfInterest: { id: "r1", geoJson: stored({ type: "Polygon", coordinates: [square] }), created: "" },
	groupId: "cg1",
	created: "2026-10-01T00:00:00.000Z",
};

const collection: FullCollection = {
	collectionId: "col",
	slideId: "003",
	collectionName: "Alice's collection",
	annotations: [annotation],
	cellCounts: [cellCount],
	groups: [{ id: "g1", name: "Tumour", notes: "margins clear" }],
	cellCountGroups: [{ id: "cg1", name: "Hotspots", notes: "top three fields" }],
};

describe("collectionToGeoJson", () => {
	it("writes annotations and cell counts with y going down", () => {
		const out = collectionToGeoJson(collection, new Date("2026-10-14T00:00:00Z"));

		expect(out.type).toBe("FeatureCollection");
		expect(out.name).toBe("Alice's collection");
		expect(out.features).toHaveLength(2);
		const [shape, count] = out.features;
		expect(shape.geometry).toEqual({
			type: "Polygon",
			coordinates: [
				[
					[10, 10],
					[20, 10],
					[20, 20],
					[10, 20],
					[10, 10],
				],
			],
		});
		expect(shape.properties).toMatchObject({ objectType: "annotation", name: "Tumour edge", shape: "rectangle", group: "Tumour" });
		expect(count.geometry).toEqual({
			type: "MultiPoint",
			coordinates: [
				[12, 14],
				[15, 16],
			],
		});
		expect(count.properties).toMatchObject({
			objectType: "cellCount",
			count: 2,
			dotColours: ["#0913FB", "#FB0909"],
			location: [15, 15],
			group: "Hotspots",
		});
		expect(out.cellCountGroups).toEqual([{ name: "Hotspots", notes: "top three fields" }]);
	});

	it("leaves a count in no group, or a group it can't find, as null", () => {
		const out = collectionToGeoJson({ ...collection, annotations: [], cellCounts: [{ ...cellCount, groupId: null }, { ...cellCount, id: "c2", groupId: "gone" }] });
		expect(out.features.map((f) => f.properties?.group)).toEqual([null, null]);
	});

	it("gives a count without dots no geometry", () => {
		const out = collectionToGeoJson({ ...collection, annotations: [], cellCounts: [{ ...cellCount, dots: "[]", count: 5 }] });
		expect(out.features[0].geometry).toBeNull();
		expect(out.features[0].properties?.count).toBe(5);
	});
});

describe("parseImport", () => {
	it("reads back what it exported", () => {
		const file = JSON.stringify(collectionToGeoJson(collection));
		const parsed = parseImport(file);

		expect(parsed.skipped).toEqual([]);
		const [shape] = parsed.annotations;
		expect(shape).toMatchObject({
			label: "Tumour edge",
			notes: "check this",
			colour: "#FB0909",
			shape: "rectangle",
			lineStyle: "dashed",
			lineThickness: 4,
		});
		expect(JSON.parse(shape.geoJson).geometry).toEqual({ type: "Polygon", coordinates: [square] });
		expect(shape.id).not.toBe("a1");
		expect(parsed.groups).toEqual([{ name: "Tumour", annotationIds: [shape.id], notes: "margins clear" }]);

		const [count] = parsed.cellCounts;
		expect(JSON.parse(count.dots!)).toEqual(JSON.parse(cellCount.dots!));
		expect(count).toMatchObject({ label: "Mitoses", count: 2, dotSize: 8, withRoi: true, locationX: 15, locationY: -15 });
		expect(JSON.parse(count.regionOfInterest!.geoJson).geometry).toEqual({ type: "Polygon", coordinates: [square] });
		expect(parsed.cellCountGroups).toEqual([{ name: "Hotspots", cellCountIds: [count.id], notes: "top three fields" }]);
	});

	it("keeps annotation and cell count groups of the same name apart", () => {
		const file = JSON.stringify({
			type: "FeatureCollection",
			features: [
				{ type: "Feature", geometry: { type: "LineString", coordinates: [[0, 0], [5, 5]] }, properties: { group: "Slide 1" } },
				{ type: "Feature", geometry: { type: "Point", coordinates: [1, 1] }, properties: { objectType: "cellCount", group: "Slide 1" } },
				{ type: "Feature", geometry: null, properties: { objectType: "cellCount", count: 4, group: " Slide 1 " } },
			],
		});
		const parsed = parseImport(file);
		expect(parsed.groups).toEqual([{ name: "Slide 1", annotationIds: [parsed.annotations[0].id], notes: undefined }]);
		expect(parsed.cellCountGroups).toEqual([{ name: "Slide 1", cellCountIds: parsed.cellCounts.map((c) => c.id), notes: undefined }]);
	});

	it("reads a QuPath-style file", () => {
		const file = JSON.stringify({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					geometry: {
						type: "LineString",
						coordinates: [
							[0, 0],
							[5, 5],
							[9, 2],
						],
					},
					properties: { classification: { name: "Stroma", color: [22, 131, 4] } },
				},
				{
					type: "Feature",
					geometry: {
						type: "MultiPolygon",
						coordinates: [
							[
								[
									[0, 0],
									[1, 0],
									[1, 1],
									[0, 0],
								],
							],
							[
								[
									[5, 5],
									[6, 5],
									[6, 6],
									[5, 5],
								],
							],
						],
					},
					properties: { name: "Islands" },
				},
				{ type: "Feature", geometry: { type: "Point", coordinates: [3, 4] }, properties: {} },
			],
		});
		const parsed = parseImport(file);

		expect(parsed.annotations).toHaveLength(3);
		expect(parsed.annotations[0]).toMatchObject({ label: "Stroma", colour: "#168304", shape: "freehand" });
		expect(JSON.parse(parsed.annotations[0].geoJson).geometry.coordinates).toEqual([
			[0, 0],
			[5, -5],
			[9, -2],
		]);
		expect(parsed.annotations.slice(1).map((a) => a.label)).toEqual(["Islands", "Islands"]);
		expect(parsed.cellCounts).toHaveLength(1);
		expect(JSON.parse(parsed.cellCounts[0].dots!)).toEqual([{ x: 3, y: -4, colour: "#F9E006" }]);
	});

	it("leaves a file already in map space alone", () => {
		const file = JSON.stringify({
			type: "Feature",
			geometry: {
				type: "LineString",
				coordinates: [
					[1, -1],
					[2, -2],
				],
			},
			properties: {},
		});
		const [line] = parseImport(file).annotations;
		expect(line.shape).toBe("line");
		expect(JSON.parse(line.geoJson).geometry.coordinates).toEqual([
			[1, -1],
			[2, -2],
		]);
	});

	it("skips what it cannot use, and says why", () => {
		const file = JSON.stringify({
			type: "FeatureCollection",
			features: [
				{ type: "Feature", geometry: { type: "GeometryCollection", geometries: [] }, properties: {} },
				{ type: "Feature", geometry: { type: "LineString", coordinates: [[1, "x"]] }, properties: {} },
				{ type: "Feature", geometry: null, properties: {} },
			],
		});
		const parsed = parseImport(file);
		expect(parsed.annotations).toEqual([]);
		expect(parsed.skipped.map((s) => s.index)).toEqual([0, 1, 2]);
	});

	it("throws on something that is not GeoJSON", () => {
		expect(() => parseImport("not json")).toThrow();
		expect(() => parseImport('{"type":"Polygon"}')).toThrow();
	});
});

describe("exportFileName", () => {
	it("takes out characters a file name cannot have", () => {
		expect(exportFileName({ collectionName: 'A/B: "x"', slideId: "003" })).toBe("AB x - 003.geojson");
	});
});

describe("3D markers in a file", () => {
	const marker: Annotation = { ...annotation, id: "m1", label: "Duct", sliceFrom: 2, sliceTo: 6 };
	const withMarker: FullCollection = { ...collection, annotations: [annotation, marker], cellCounts: [] };

	it("writes a marker's slices, and null for a plain annotation", () => {
		const [plain, box] = collectionToGeoJson(withMarker).features;
		expect([plain.properties?.sliceFrom, plain.properties?.sliceTo]).toEqual([null, null]);
		expect([box.properties?.sliceFrom, box.properties?.sliceTo]).toEqual([2, 6]);
	});

	it("reads them back, so a marker stays a marker", () => {
		const [plain, box] = parseImport(JSON.stringify(collectionToGeoJson(withMarker))).annotations;
		expect(plain.sliceFrom).toBeUndefined();
		expect([box.sliceFrom, box.sliceTo]).toEqual([2, 6]);
	});

	it("leaves out a range that doesn't make sense, keeping the shape", () => {
		const file = collectionToGeoJson({ ...withMarker, annotations: [marker] });
		for (const [from, to] of [
			[6, 2],
			[-1, 3],
			[1.5, 3],
			["2", 6],
			[2, null],
		]) {
			file.features[0].properties = { ...file.features[0].properties, sliceFrom: from, sliceTo: to };
			const [read] = parseImport(JSON.stringify(file)).annotations;
			expect(read.sliceFrom).toBeUndefined();
			expect(read.label).toBe("Duct");
		}
	});
});

describe("a count's slice in a file", () => {
	const onSlice: CellCount = { ...cellCount, id: "c2", label: "Mitoses on 5", slice: 4 };
	const withSlice: FullCollection = { ...collection, annotations: [], cellCounts: [cellCount, onSlice] };

	it("writes the slice it was counted on, and null for one on a flat slide", () => {
		const [flat, sliced] = collectionToGeoJson(withSlice).features;
		expect(flat.properties?.slice).toBeNull();
		expect(sliced.properties?.slice).toBe(4);
	});

	it("reads it back, and leaves out one that doesn't make sense", () => {
		const file = collectionToGeoJson(withSlice);
		const [flat, sliced] = parseImport(JSON.stringify(file)).cellCounts;
		expect(flat.slice).toBeUndefined();
		expect(sliced.slice).toBe(4);
		for (const bad of [-1, 2.5, "4"]) {
			file.features[1].properties = { ...file.features[1].properties, slice: bad };
			expect(parseImport(JSON.stringify(file)).cellCounts[1].slice).toBeUndefined();
		}
	});
});

describe("a detection file", () => {
	// Shaped like a QuPath mitosis export: one Point per detection, the class
	// colour as a signed ARGB number, scores alongside.
	const detection = (x: number, y: number, name: string, colorRGB: number, scores: Record<string, unknown>) => ({
		type: "Feature",
		geometry: { type: "Point", coordinates: [x, y] },
		properties: { objectType: "detection", classification: { name, colorRGB }, ...scores },
	});
	const file = JSON.stringify({
		type: "FeatureCollection",
		features: [
			detection(10, 10, "Mitotic_Figure", -65536, { confidence: 0.99, stage2_probability: 0.95 }),
			detection(20, 30, "Mitotic_Figure", -65536, { confidence: 0.99, stage2_probability: 0.4 }),
			detection(40, 50, "Imposter", -16776961, { confidence: 0.98, measurements: { stage2_probability: 0.7 } }),
			detection(60, 70, "Mitotic_Figure", -65536, { confidence: 0.97 }),
		],
	});
	const dotsOf = (count: CellCount) => JSON.parse(count.dots ?? "[]") as { x: number; y: number; colour: string }[];

	it("makes one count per class, in the class colour", () => {
		const { cellCounts, detections } = parseImport(file);
		expect(cellCounts.map((c) => [c.label, c.count])).toEqual([
			["Mitotic_Figure", 3],
			["Imposter", 1],
		]);
		expect(new Set(dotsOf(cellCounts[0]).map((d) => d.colour))).toEqual(new Set(["#FF0000"]));
		expect(dotsOf(cellCounts[1])).toEqual([{ x: 40, y: -50, colour: "#0000FF" }]);
		expect(detections).toEqual({ total: 4, kept: 4, scoreName: "stage2_probability" });
	});

	it("cuts on stage2_probability over confidence, keeping one with no score", () => {
		const { cellCounts, detections } = parseImport(file, undefined, 0.5);
		expect(cellCounts.map((c) => [c.label, c.count])).toEqual([
			["Mitotic_Figure", 2],
			["Imposter", 1],
		]);
		expect(dotsOf(cellCounts[0]).map((d) => [d.x, d.y])).toEqual([
			[10, -10],
			[60, -70],
		]);
		expect(detections).toEqual({ total: 4, kept: 3, scoreName: "stage2_probability" });
	});

	it("leaves out a class with nothing over the cut-off", () => {
		expect(parseImport(file, undefined, 0.8).cellCounts.map((c) => c.label)).toEqual(["Mitotic_Figure"]);
	});

	it("says there is no score to cut on when there isn't one", () => {
		const plain = JSON.stringify({ type: "FeatureCollection", features: [detection(1, 1, "Cell", -1, {})] });
		expect(parseImport(plain, undefined, 0.5).detections).toEqual({ total: 1, kept: 1, scoreName: null });
	});

	it("leaves points that aren't detections as a count each", () => {
		const parsed = parseImport(
			JSON.stringify({
				type: "FeatureCollection",
				features: [
					{ type: "Feature", geometry: { type: "Point", coordinates: [1, 1] }, properties: { name: "A" } },
					{ type: "Feature", geometry: { type: "Point", coordinates: [2, 2] }, properties: { name: "A" } },
				],
			}),
		);
		expect(parsed.cellCounts).toHaveLength(2);
		expect(parsed.detections).toBeUndefined();
	});
});

describe("a CellViT++ file", () => {
	// What CellViT++ writes: a bare list, one MultiPoint per class.
	const file = JSON.stringify([
		{
			type: "Feature",
			geometry: { type: "MultiPoint", coordinates: [[17739.8, 103977.2], [17800, 104000]] },
			properties: { objectType: "annotation", classification: { name: "Mitotic", color: [92, 20, 186] } },
		},
		{
			type: "Feature",
			geometry: { type: "MultiPoint", coordinates: [[9391.8, 102690.4]] },
			properties: { objectType: "annotation", classification: { name: "Hard-Negative", color: [255, 0, 0] } },
		},
	]);

	it("reads a bare list of features as one count per class, in its colour", () => {
		const { cellCounts, skipped } = parseImport(file);
		expect(skipped).toEqual([]);
		expect(cellCounts.map((c) => [c.label, c.count, new Set(JSON.parse(c.dots ?? "[]").map((d: { colour: string }) => d.colour))])).toEqual([
			["Mitotic", 2, new Set(["#5C14BA"])],
			["Hard-Negative", 1, new Set(["#FF0000"])],
		]);
	});

	it("still refuses a list that isn't features", () => {
		expect(parseImport("[1, 2]").cellCounts).toEqual([]);
		expect(parseImport("[1, 2]").skipped).toHaveLength(2);
	});
});
