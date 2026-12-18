import { describe, expect, it } from "vitest";
import { parseCellOverlay } from "./cellOverlay";

const ring = (x: number, y: number) => [
	[x, y],
	[x + 4, y],
	[x + 4, y + 4],
	[x, y + 4],
	[x, y],
];

// What CellViT++ writes for cells: a bare list, one MultiPolygon per class.
const cellvit = (cells: Record<string, { colour: number[]; polygons: unknown[] }>) =>
	JSON.stringify(
		Object.entries(cells).map(([name, { colour, polygons }]) => ({
			type: "Feature",
			geometry: { type: "MultiPolygon", coordinates: polygons },
			properties: { objectType: "annotation", classification: { name, color: colour } },
		})),
	);

describe("parseCellOverlay", () => {
	it("groups a CellViT++ cells file by class, in its colour, with y flipped onto the map", () => {
		const overlay = parseCellOverlay(
			cellvit({
				Mitotic: { colour: [92, 20, 186], polygons: [[ring(10, 20)]] },
				"Hard-Negative": { colour: [255, 0, 0], polygons: [[ring(30, 40)], [ring(50, 60)]] },
			}),
			"002_cells_for_app.geojson",
		);
		expect(overlay.fileName).toBe("002_cells_for_app.geojson");
		expect(overlay.classes.map((c) => [c.name, c.colour, c.cells.length])).toEqual([
			["Mitotic", "#5C14BA", 1],
			["Hard-Negative", "#FF0000", 2],
		]);
		expect(overlay.classes[0].cells[0][0][2]).toEqual([14, -24]);
		expect(overlay.skipped).toBe(0);
	});

	it("loses only a broken cell, not the rest of its class", () => {
		const overlay = parseCellOverlay(
			cellvit({
				Cell: {
					colour: [0, 255, 0],
					polygons: [
						[ring(0, 0)],
						[
							[
								[1, 1],
								[2, 2],
							],
						],
						[ring(8, 8)],
					],
				},
			}),
			"f",
		);
		expect(overlay.classes[0].cells).toHaveLength(2);
		expect(overlay.skipped).toBe(1);
	});

	it("reads single Polygon features from a FeatureCollection, and skips what isn't an outline", () => {
		const overlay = parseCellOverlay(
			JSON.stringify({
				type: "FeatureCollection",
				features: [
					{ type: "Feature", geometry: { type: "Polygon", coordinates: [ring(1, 1)] }, properties: { classification: { name: "Tumour", colorRGB: -65536 } } },
					{ type: "Feature", geometry: { type: "Polygon", coordinates: [ring(9, 9)] }, properties: { classification: { name: "Tumour", colorRGB: -65536 } } },
					{ type: "Feature", geometry: { type: "Point", coordinates: [3, 3] }, properties: {} },
				],
			}),
			"f",
		);
		expect(overlay.classes.map((c) => [c.name, c.colour, c.cells.length])).toEqual([["Tumour", "#FF0000", 2]]);
		expect(overlay.skipped).toBe(1);
	});

	it("keeps what the file says about its run, and only fields of the right type", () => {
		const text = (run: unknown) =>
			JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [ring(1, 1)] }, properties: {} }], run });
		expect(parseCellOverlay(text({ runId: "r1", model: "CellViT++ SAM-H x40", classifier: "midog", startedAt: 5, finishedAt: 9 }), "f").run).toEqual({
			runId: "r1",
			model: "CellViT++ SAM-H x40",
			classifier: "midog",
			startedAt: 5,
			finishedAt: 9,
		});
		expect(parseCellOverlay(text({ runId: 7, model: "", startedAt: "soon" }), "f").run).toEqual({});
		expect(parseCellOverlay(text(undefined), "f").run).toEqual({});
	});

	it("says so when there's nothing to lay over the slide", () => {
		expect(() => parseCellOverlay(JSON.stringify([{ type: "Feature", geometry: { type: "Point", coordinates: [1, 1] }, properties: {} }]), "f")).toThrow(
			"There are no cell outlines in this file",
		);
		expect(() => parseCellOverlay("not json", "f")).toThrow("This file isn't valid JSON");
		expect(() => parseCellOverlay('{"type":"Point","coordinates":[0,0]}', "f")).toThrow("This file isn't GeoJSON");
	});
});
