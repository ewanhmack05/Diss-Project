import type Map from "ol/Map";
import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import type { Measurement } from "./ruler";
import { measurementMenuItems, zoomToMeasurement } from "./rulerMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));

describe("measurementMenuItems", () => {
	const menu = (over: { presenting?: boolean; viewOnly?: boolean; canSave?: boolean } = {}) => {
		const runs = { onZoom: vi.fn(), onCopy: vi.fn(), onConvert: vi.fn(), onRemove: vi.fn() };
		return { runs, items: measurementMenuItems({ presenting: false, viewOnly: false, canSave: true, ...runs, ...over }) };
	};

	it("has everything for someone who can edit", () => {
		expect(labels(menu().items)).toEqual(["Zoom to it", "Copy distance", "Convert to annotation", "Remove"]);
	});

	it("leaves out converting for view only, ended or not", () => {
		expect(labels(menu({ viewOnly: true, canSave: false }).items)).toEqual(["Zoom to it", "Copy distance", "Remove"]);
	});

	it("greys out converting with nowhere to save it", () => {
		expect(labels(menu({ canSave: false }).items)).toEqual(["Zoom to it", "Copy distance", "(Convert to annotation)", "Remove"]);
	});

	it("greys out only zooming while the host presents", () => {
		expect(labels(menu({ presenting: true }).items)).toEqual(["(Zoom to it)", "Copy distance", "Convert to annotation", "Remove"]);
	});

	it.each([
		["Zoom to it", "onZoom"],
		["Copy distance", "onCopy"],
		["Convert to annotation", "onConvert"],
		["Remove", "onRemove"],
	] as const)("%s runs %s and nothing else", (label, run) => {
		const { items, runs } = menu();
		items.find((item) => item.label === label)!.onSelect!();
		expect(Object.entries(runs).flatMap(([name, fn]) => fn.mock.calls.map(() => name))).toEqual([run]);
	});

	it("only marks Remove as dangerous", () => {
		expect(menu().items.filter((item) => item.danger).map((item) => item.label)).toEqual(["Remove"]);
	});
});

describe("zoomToMeasurement", () => {
	const line: Measurement = {
		id: "m",
		coordinates: [
			[1000, -3000],
			[3000, -2000],
		],
		pixelDistance: 2236,
		realDistanceMicrons: null,
		at: 0,
		slice: null,
	};
	const zoom = (measurement: Measurement, view: "2d" | "3d" = "2d") => {
		const fit = vi.fn();
		const map = { getSize: () => [1000, 800], getView: () => ({ fit }) } as unknown as Map;
		const actions = { setView: vi.fn(), showSlice: vi.fn(), showMeasurement: vi.fn() };
		zoomToMeasurement(measurement, map, { view, ...actions });
		return { ...actions, fit };
	};

	it("shows the line and fits it, whichever way it was drawn", () => {
		const { showMeasurement, fit } = zoom(line);
		expect(showMeasurement).toHaveBeenCalledWith("m");
		expect(fit.mock.calls[0][0]).toEqual([1000, -3000, 3000, -2000]);
	});

	it("leaves 3D, and stays put in 2D", () => {
		expect(zoom(line, "3d").setView).toHaveBeenCalledWith("2d");
		expect(zoom(line).setView).not.toHaveBeenCalled();
	});

	it("goes to its slice, the first one too, and to none on a flat slide", () => {
		expect(zoom({ ...line, slice: 0 }).showSlice).toHaveBeenCalledWith(0);
		expect(zoom(line).showSlice).not.toHaveBeenCalled();
	});
});
