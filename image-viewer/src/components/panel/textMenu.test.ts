import { describe, expect, it, vi } from "vitest";
import { isWithin, textMenuItems } from "./textMenu";

const menu = (state: Partial<Parameters<typeof textMenuItems>[0]>) =>
	textMenuItems({ selected: false, empty: false, readOnly: false, onCut: vi.fn(), onCopy: vi.fn(), onPaste: vi.fn(), onSelectAll: vi.fn(), ...state }).map((item) => item.label);

describe("textMenuItems", () => {
	it("cuts and copies only what's highlighted", () => {
		expect(menu({ selected: true })).toEqual(["Cut", "Copy", "Paste", "Select all"]);
		expect(menu({})).toEqual(["Paste", "Select all"]);
	});

	it("only pastes into an empty box", () => {
		expect(menu({ empty: true })).toEqual(["Paste"]);
	});

	it("never changes a box that's read only", () => {
		expect(menu({ readOnly: true, selected: true })).toEqual(["Copy", "Select all"]);
		expect(menu({ readOnly: true, empty: true })).toEqual([]);
	});
});

describe("isWithin", () => {
	const lines = [
		{ left: 50, right: 100, top: 0, bottom: 10 },
		{ left: 0, right: 40, top: 10, bottom: 20 },
	];

	it("goes by each line, not the block they're in", () => {
		expect(isWithin(lines, 60, 5)).toBe(true);
		expect(isWithin(lines, 20, 15)).toBe(true);
		expect(isWithin(lines, 20, 5)).toBe(false);
		expect(isWithin([], 0, 0)).toBe(false);
	});
});
