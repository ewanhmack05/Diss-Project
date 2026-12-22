import { fromExtent } from "ol/geom/Polygon";
import { describe, expect, it } from "vitest";
import { RoiBoxColour, roiColourOf, roiFeature, roiFromGeoJson, roiToGeoJson } from "./roiBox";

describe("roiBox", () => {
	it("keeps its colour through GeoJson, and saves nothing else about how it's drawn", () => {
		const roi = roiFeature(fromExtent([0, 0, 100, 50]), "#FB0909");
		roi.set("kind", "roi");

		const geoJson = roiToGeoJson(roi);
		const back = roiFromGeoJson(geoJson);

		expect(JSON.parse(geoJson).properties).toEqual({ colour: "#FB0909" });
		expect(back.getGeometry()!.getExtent()).toEqual([0, 0, 100, 50]);
		expect(back.get("colour")).toBe("#FB0909");
		expect(back.get("fillColour")).toBe("#FB09091a");
	});

	it("is cyan when it was saved without a colour", () => {
		const old = '{"type":"Feature","geometry":{"type":"Polygon","coordinates":[[[0,0],[0,5],[5,5],[0,0]]]},"properties":null}';
		expect(roiFromGeoJson(old).get("colour")).toBe(RoiBoxColour);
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
