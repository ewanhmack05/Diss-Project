import { describe, expect, it } from "vitest";
import { exposureConstraints, loadExposure, pickExposureControl, saveExposure, sliderToValue, valueToSlider } from "./exposure";

describe("pickExposureControl", () => {
	it("prefers exposure time when the camera can go manual", () => {
		const c = pickExposureControl(
			{ exposureMode: ["continuous", "manual"], exposureTime: { min: 1, max: 10000, step: 1 }, brightness: { min: 0, max: 255, step: 1 } },
			{ exposureTime: 312 },
		);
		expect(c).toMatchObject({ kind: "exposureTime", min: 1, max: 10000, value: 312, log: true, manual: true });
	});

	it("falls back to compensation, then brightness", () => {
		expect(pickExposureControl({ exposureTime: { min: 1, max: 100 }, exposureCompensation: { min: -3, max: 3, step: 0.5 } }, {})).toMatchObject({
			kind: "exposureCompensation",
			value: 0,
			log: false,
			manual: false,
		});
		expect(pickExposureControl({ brightness: { min: 0, max: 255, step: 1 } }, { brightness: 128 })?.kind).toBe("brightness");
	});

	it("is null for a camera with no control", () => {
		expect(pickExposureControl({}, {})).toBeNull();
		expect(pickExposureControl({ brightness: { min: 5, max: 5 } }, {})).toBeNull();
	});

	it("makes up a step when the camera gives none", () => {
		expect(pickExposureControl({ brightness: { min: 0, max: 200 } }, {})?.step).toBe(2);
	});
});

describe("slider", () => {
	const time = pickExposureControl({ exposureMode: ["manual"], exposureTime: { min: 1, max: 10000, step: 1 } }, {})!;
	const bright = pickExposureControl({ brightness: { min: 0, max: 255, step: 1 } }, {})!;

	it("moves along exposure time by ratio, so the short end isn't squashed", () => {
		expect(sliderToValue(time, 0)).toBe(1);
		expect(sliderToValue(time, 0.5)).toBe(100);
		expect(sliderToValue(time, 1)).toBe(10000);
	});

	it("moves along brightness evenly, snapped to its step", () => {
		expect(sliderToValue(bright, 0.5)).toBe(128);
		expect(sliderToValue(bright, -1)).toBe(0);
	});

	it("goes back to the same slider position", () => {
		for (const t of [0, 0.25, 0.5, 1]) expect(valueToSlider(time, sliderToValue(time, t))).toBeCloseTo(t, 3);
	});
});

describe("exposureConstraints", () => {
	const time = pickExposureControl({ exposureMode: ["manual"], exposureTime: { min: 1, max: 10000 } }, {})!;
	it("switches to manual for exposure time, and back to auto with null", () => {
		expect(exposureConstraints(time, 50)).toEqual({ advanced: [{ exposureMode: "manual", exposureTime: 50 }] });
		expect(exposureConstraints(time, null)).toEqual({ advanced: [{ exposureMode: "continuous" }] });
	});
});

describe("saved exposure", () => {
	it("round trips per camera, and null clears it", () => {
		const data: Record<string, string> = {};
		const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] };
		expect(loadExposure(storage, "cam")).toBeNull();
		saveExposure(storage, "cam", 42);
		expect(loadExposure(storage, "cam")).toBe(42);
		expect(loadExposure(storage, "other")).toBeNull();
		saveExposure(storage, "cam", null);
		expect(loadExposure(storage, "cam")).toBeNull();
	});
});
