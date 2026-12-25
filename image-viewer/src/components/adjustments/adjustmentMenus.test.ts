import { describe, expect, it, vi } from "vitest";
import type { ImageAdjustmentPreset } from "../../interfaces/ImageAdjustment";
import type { MenuItem } from "../panel/menuItems";
import { imagePresetItems, ownPresetItems, sessionPresetItems, sliderItems, type PresetMenu } from "./adjustmentMenus";
import { DEFAULT_ADJUSTMENTS, type ImageAdjustmentValues } from "./adjustments";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const pick = (items: MenuItem[], label: string) => find(items, label).onSelect!();

describe("sliderItems", () => {
	const TONE: (keyof ImageAdjustmentValues)[] = ["brightness", "contrast", "gamma"];
	const COLOUR: (keyof ImageAdjustmentValues)[] = ["red", "green", "blue"];
	const menu = (slider: keyof ImageAdjustmentValues, moved: Partial<ImageAdjustmentValues>) => {
		const runs = { onChange: vi.fn(), copy: vi.fn() };
		const tone = TONE.includes(slider);
		const values = { ...DEFAULT_ADJUSTMENTS, ...moved };
		return { ...runs, items: sliderItems({ slider, group: tone ? "tone" : "colour", sliders: tone ? TONE : COLOUR, values, ...runs }) };
	};

	it("puts back just the one, or its group, and leaves the rest", () => {
		const moved = { brightness: 0.3, gamma: 1.8, red: 1.4 };
		const { items, onChange } = menu("brightness", moved);
		expect(labels(items)).toEqual(["Reset to 0.00", "Reset tone sliders", "Copy value"]);
		pick(items, "Reset to 0.00");
		expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ADJUSTMENTS, gamma: 1.8, red: 1.4 });
		pick(items, "Reset tone sliders");
		expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ADJUSTMENTS, red: 1.4 });
	});

	it("rests gamma and the colours at 1.00", () => {
		expect(labels(menu("gamma", { gamma: 2 }).items)).toEqual(["Reset to 1.00", "Reset tone sliders", "Copy value"]);
		const { items, onChange } = menu("red", { brightness: 0.3, red: 0, blue: 2 });
		expect(labels(items)).toEqual(["Reset to 1.00", "Reset colour sliders", "Copy value"]);
		pick(items, "Reset colour sliders");
		expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_ADJUSTMENTS, brightness: 0.3 });
	});

	it("greys out a reset with nothing to do", () => {
		expect(labels(menu("contrast", { gamma: 2 }).items)).toEqual(["(Reset to 0.00)", "Reset tone sliders", "Copy value"]);
		// The other group doesn't count.
		expect(labels(menu("contrast", { red: 2 }).items)).toEqual(["(Reset to 0.00)", "(Reset tone sliders)", "Copy value"]);
	});

	it("copies the number as it's shown", () => {
		const { items, copy } = menu("green", { green: 1.5 });
		pick(items, "Copy value");
		expect(copy).toHaveBeenCalledWith("1.50", "the green value");
	});
});

const preset: ImageAdjustmentPreset = { imageAdjustmentId: "p1", adjustmentName: "Faint nuclei", adjustments: '{"contrast":0.4}', created: "2026-01-01T00:00:00.000Z" };
const same = { ...preset, imageAdjustmentId: "p2" };

const makeMenu = (over: Partial<PresetMenu> = {}) => ({
	presets: [],
	status: "ready" as const,
	sessionPresets: [],
	imagePresets: [],
	savePresetToYours: vi.fn(),
	savePresetToImage: vi.fn(),
	sharePreset: vi.fn(),
	renamePreset: vi.fn(),
	updatePreset: vi.fn(),
	deletePreset: vi.fn(),
	userId: "me",
	guest: false,
	inSession: true,
	canEdit: true,
	...over,
});

const CHANGES = ["Rename…", "Update from sliders", "Delete preset"];

describe("sessionPresetItems", () => {
	const shared = { ...preset, collectionId: "s1" };

	it("saves a copy, and changes it for people who can edit", () => {
		const menu = makeMenu();
		const items = sessionPresetItems(shared, menu);
		expect(labels(items)).toEqual(["Save to your presets", "Save to this image", ...CHANGES]);
		for (const { onSelect } of items) onSelect?.();
		find(items, "Rename…").ask!.onSave("Pale nuclei");
		for (const run of [menu.savePresetToYours, menu.savePresetToImage, menu.updatePreset, menu.deletePreset]) {
			expect(run).toHaveBeenCalledExactlyOnceWith(shared);
		}
		expect(menu.renamePreset).toHaveBeenCalledExactlyOnceWith(shared, "Pale nuclei");
	});

	it("only saves a copy for view only, and has nothing for a guest", () => {
		expect(labels(sessionPresetItems(shared, makeMenu({ canEdit: false })))).toEqual(["Save to your presets", "Save to this image"]);
		expect(sessionPresetItems(shared, makeMenu({ canEdit: false, guest: true, status: "loading" }))).toEqual([]);
	});

	it("says where there's a copy already", () => {
		expect(labels(sessionPresetItems(shared, makeMenu({ presets: [same], imagePresets: [same] })))).toEqual(["(In your presets)", "(Saved to this image)", ...CHANGES]);
	});

	it.each(["loading", "error"] as const)("doesn't say you have it while yours are %s", (status) => {
		expect(labels(sessionPresetItems(shared, makeMenu({ status, presets: [same] })))[0]).toBe("(Save to your presets)");
	});
});

describe("imagePresetItems", () => {
	const mine = { ...preset, slideId: "000", userId: "me" };
	// The store leaves out whose it is.
	const theirs = { ...mine, userId: "" };

	it("changes your own, whatever you can do in the session", () => {
		expect(labels(imagePresetItems(mine, makeMenu({ canEdit: false })))).toEqual(["Save to your presets", ...CHANGES]);
	});

	it("only saves a copy of someone else's", () => {
		const menu = makeMenu();
		const items = imagePresetItems(theirs, menu);
		expect(labels(items)).toEqual(["Save to your presets"]);
		pick(items, "Save to your presets");
		expect(menu.savePresetToYours).toHaveBeenCalledWith(theirs);
		expect(labels(imagePresetItems(theirs, makeMenu({ presets: [same] })))).toEqual(["(In your presets)"]);
	});

	it("has nothing for a guest", () => {
		expect(imagePresetItems(theirs, makeMenu({ guest: true, status: "loading" }))).toEqual([]);
	});
});

describe("ownPresetItems", () => {
	it("shares it in a session you can edit", () => {
		const menu = makeMenu();
		const items = ownPresetItems(preset, menu);
		expect(labels(items)).toEqual(["Share with this session", "Save to this image", ...CHANGES]);
		pick(items, "Share with this session");
		expect(menu.sharePreset).toHaveBeenCalledWith(preset);
	});

	it("says where there's a copy already", () => {
		expect(labels(ownPresetItems(preset, makeMenu({ sessionPresets: [same], imagePresets: [same] })))).toEqual([
			"(Shared with this session)",
			"(Saved to this image)",
			...CHANGES,
		]);
	});

	it.each([{ inSession: false }, { canEdit: false }])("has nothing to share with for %o", (over) => {
		expect(labels(ownPresetItems(preset, makeMenu(over)))).toEqual(["Save to this image", ...CHANGES]);
	});
});
