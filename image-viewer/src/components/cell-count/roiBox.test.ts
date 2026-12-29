import { fromExtent } from "ol/geom/Polygon";
import { describe, expect, it } from "vitest";
import { RoiBoxColour, boxColour, roiColourOf, roiFeature, roiFromGeoJson, roiToGeoJson } from "./roiBox";

describe("roiBox", () => {
	it("goes by the box you've joined, not the one you'd picked", () => {
		const joined = roiToGeoJson(roiFeature(fromExtent([0, 0, 100, 50]), "#FB0909"));
		expect(boxColour(joined, "#168304")).toBe("#FB0909");
		expect(boxColour(null, "#168304")).toBe("#168304");
		expect(boxColour(null, "#16830480")).toBe("#168304");
	});

	it("keeps its colour through GeoJson, and saves nothing else about how it's drawn", () => {
		const roi = roiFeature(fromExtent([0, 0, 100, 50]), "#FB0909");
		roi.set("kind", "roi");

		const geoJson = roiToGeoJson(roi);
		const back = roiFromGeoJson(geoJson)!;

		expect(JSON.parse(geoJson).properties).toEqual({ colour: "#FB0909" });
		expect(back.getGeometry()!.getExtent()).toEqual([0, 0, 100, 50]);
		expect(back.get("colour")).toBe("#FB0909");
		expect(back.get("fillColour")).toBe("#FB09091a");
	});

	it("is cyan when it was saved without a colour", () => {
		const old = '{"type":"Feature","geometry":{"type":"Polygon","coordinates":[[[0,0],[0,5],[5,5],[0,0]]]},"properties":null}';
		expect(roiFromGeoJson(old)!.get("colour")).toBe(RoiBoxColour);
		expect(roiFromGeoJson("{}")).toBeNull();
	});

	it.each([
		["#fb0909", "#fb0909"],
		["#fb090980", "#fb0909"],
		["#fff", RoiBoxColour],
		["red", RoiBoxColour],
		[42, RoiBoxColour],
		[undefined, RoiBoxColour],
	])("draws %s as %s", (colour, drawn) => expect(roiColourOf(colour)).toBe(drawn));
});
