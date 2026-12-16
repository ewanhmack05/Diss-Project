import { describe, expect, it } from "vitest";
import LineString from "ol/geom/LineString";
import Polygon from "ol/geom/Polygon";
import type { Annotation } from "../../interfaces/Annotation";
import { formatLongDate } from "../saved/savedDates";
import { annotationFacts, sizeFacts } from "./annotationFacts";

const annotation: Annotation = {
	id: "a",
	label: "Tumour",
	notes: "",
	colour: "#ff0000",
	shape: "rectangle",
	lineStyle: "dashed",
	lineThickness: 3,
	geoJson: "",
	created: "2026-09-30T10:00:00Z",
};

describe("annotationFacts", () => {
	it("leaves out what an annotation doesn't have", () => {
		expect(annotationFacts(annotation, "me")).toEqual([
			["Shape", "Rectangle"],
			["Line", "3px dashed"],
			["Saved", formatLongDate(annotation.created)],
		]);
	});

	it("has the slices, notes and who saved it when there are any", () => {
		const full = { ...annotation, notes: "Check this", createdById: "x", createdByName: "Sam", sliceFrom: 3, sliceTo: 8 };
		const facts = Object.fromEntries(annotationFacts(full, "me"));
		expect(facts).toMatchObject({ Slices: "slices 4 to 9", Notes: "Check this", "Saved by": "Sam" });
		expect(Object.fromEntries(annotationFacts(full, "x"))["Saved by"]).toBe("You");
	});
});

describe("sizeFacts", () => {
	const box = new Polygon([
		[
			[0, 0],
			[100, 0],
			[100, -200],
			[0, -200],
			[0, 0],
		],
	]);

	it("measures a closed shape in microns, each axis by its own pixel size", () => {
		expect(sizeFacts(box, 0.5, 0.25)).toEqual([
			["Area", "2,500 µm²"],
			["Perimeter", "200 µm"],
		]);
	});

	it("uses pixels when the slide has no pixel size", () => {
		expect(sizeFacts(box, null, null)).toEqual([
			["Area", "20,000 px²"],
			["Perimeter", "600 px"],
		]);
	});

	it("gives a line its length and no area", () => {
		const line = new LineString([
			[0, 0],
			[30, -40],
		]);
		expect(sizeFacts(line, 0.5, 0.5)).toEqual([["Length", "25 µm"]]);
	});

	it("leaves the shape on the map as it was", () => {
		sizeFacts(box, 0.5, 0.25);
		expect(box.getArea()).toBe(20000);
	});
});
