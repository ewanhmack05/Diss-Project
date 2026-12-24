import { describe, expect, it, vi } from "vitest";
import { chipMenuItems, filterButtonMenuItems } from "./filterMenus";

const all = ["H&E", "Ki-67", "x40"];
const labels = (items: { label: string }[]) => items.map((item) => item.label);

describe("chipMenuItems", () => {
	// What picking an item leaves on.
	const after = (label: string, value: string, picked: string[]) => {
		const onChange = vi.fn();
		chipMenuItems(value, all, picked, onChange)
			.find((item) => item.label === label)!
			.onSelect!();
		return onChange.mock.calls[0][0];
	};

	it("has all three when others are on", () => {
		const three = ["Only this one", "Everything but this one", "Clear this section"];
		expect(labels(chipMenuItems("H&E", all, ["H&E", "x40"], vi.fn()))).toEqual(three);
		expect(labels(chipMenuItems("H&E", all, ["x40"], vi.fn()))).toEqual(three);
		expect(after("Only this one", "H&E", ["H&E", "x40"])).toEqual(["H&E"]);
		expect(after("Everything but this one", "H&E", ["H&E", "x40"])).toEqual(["Ki-67", "x40"]);
		expect(after("Clear this section", "H&E", ["H&E", "x40"])).toEqual([]);
	});

	it("leaves out what a click does when none are on, or only this one", () => {
		expect(labels(chipMenuItems("H&E", all, [], vi.fn()))).toEqual(["Everything but this one"]);
		expect(labels(chipMenuItems("H&E", all, ["H&E"], vi.fn()))).toEqual(["Everything but this one"]);
	});

	it("leaves out Everything but when all the others are on already", () => {
		const two = ["Only this one", "Clear this section"];
		expect(labels(chipMenuItems("H&E", all, all, vi.fn()))).toEqual(two);
		expect(labels(chipMenuItems("H&E", all, ["Ki-67", "x40"], vi.fn()))).toEqual(two);
	});

	it("has nothing for the only chip in a section", () => {
		expect(chipMenuItems("H&E", ["H&E"], [], vi.fn())).toEqual([]);
		expect(chipMenuItems("H&E", ["H&E"], ["H&E"], vi.fn())).toEqual([]);
	});

	it("clears one that's on but has no chip, like a sent tag that's gone", () => {
		expect(labels(chipMenuItems("H&E", ["H&E"], ["gone"], vi.fn()))).toEqual(["Only this one", "Clear this section"]);
	});
});

describe("filterButtonMenuItems", () => {
	const menu = (active: number, searching: boolean) => filterButtonMenuItems({ active, onClear: vi.fn(), onClearAll: searching ? vi.fn() : undefined });

	it("clears the filters, and the search too when there is one", () => {
		expect(labels(menu(2, false))).toEqual(["Clear filters"]);
		expect(labels(menu(1, true))).toEqual(["Clear filters", "Clear search and filters"]);
	});

	it("has nothing with no filters on", () => {
		expect(menu(0, true)).toEqual([]);
	});

	it("narrows to your own, and back to everyone's", () => {
		const mine = (active: number, on: boolean) => labels(filterButtonMenuItems({ active, onClear: vi.fn(), mine: { on, onToggle: vi.fn() } }));
		expect(mine(0, false)).toEqual(["Only mine"]);
		expect(mine(1, false)).toEqual(["Only mine", "Clear filters"]);
		expect(mine(1, true)).toEqual(["Everyone's"]);
		expect(mine(2, true)).toEqual(["Everyone's", "Clear filters"]);
	});
});
