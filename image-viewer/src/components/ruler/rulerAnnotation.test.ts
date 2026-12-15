import { describe, expect, it } from "vitest";
import type { Measurement } from "./ruler";
import { measurementAnnotation, measurementsGroup } from "./rulerAnnotation";

const measurement: Measurement = {
	id: "m",
	coordinates: [
		[10.04, -20],
		[13, -24.26],
	],
	pixelDistance: 5,
	realDistanceMicrons: 1234,
	at: 0,
	slice: null,
};
const look = { colour: "#FB0909", lineStyle: "dashed", lineThickness: 3 } as const;

describe("measurementAnnotation", () => {
	it("is a line between the two points, named with the length", () => {
		const annotation = measurementAnnotation(measurement, look, "new", "g");
		expect(annotation).toMatchObject({ ...look, id: "new", groupId: "g", shape: "line", label: "1.2 mm", notes: "" });
		expect(JSON.parse(annotation.geoJson).geometry).toEqual({
			type: "LineString",
			coordinates: [
				[10, -20],
				[13, -24.3],
			],
		});
	});

	it("is named in pixels when the slide has no pixel size", () => {
		expect(measurementAnnotation({ ...measurement, realDistanceMicrons: null }, look, "n", null).label).toBe("5 px");
	});

	it("goes on the slice it was measured on, or no slice on a flat slide", () => {
		expect(measurementAnnotation({ ...measurement, slice: 0 }, look, "n", null)).toMatchObject({ sliceFrom: 0, sliceTo: 0 });
		expect(measurementAnnotation(measurement, look, "n", null)).not.toHaveProperty("sliceFrom");
	});
});

describe("measurementsGroup", () => {
	it("finds it however it's typed", () => {
		const groups = [{ name: "Margins" }, { name: "measurements " }];
		expect(measurementsGroup(groups)).toBe(groups[1]);
	});

	it("doesn't take one that only mentions it", () => {
		expect(measurementsGroup([{ name: "Old measurements" }])).toBeUndefined();
	});
});
