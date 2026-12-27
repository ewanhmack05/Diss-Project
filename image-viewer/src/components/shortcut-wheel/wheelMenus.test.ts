import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { DEFAULT_SLOTS, slotIds, swapSlots, type WheelSlots } from "./wheelConfig";
import { rowItems, wedgeItems } from "./wheelMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;

// 3 is a circle rather than a rectangle, and 7 is empty.
const slots: WheelSlots = DEFAULT_SLOTS.map((slot, i) => (i === 2 ? { kind: "shape", shape: "circle" } : i === 6 ? null : slot));
const menu = (slot: number, over: WheelSlots = slots) => ({ slots: over, slot, onSet: vi.fn(), onSwap: vi.fn() });

describe("wedgeItems", () => {
	it("changes a slot to anything but what it is", () => {
		const m = menu(2);
		const items = wedgeItems(m);
		expect(labels(items)).toEqual(["Change to", "Swap with", "Back to default (Rectangle)", "Empty this slot"]);
		const [draw, open] = find(items, "Change to").items!;
		expect(draw.label).toBe("Draw");
		expect(labels(draw.items!)).toEqual(["Line", "Freehand", "Polygon", "Arrow", "Rectangle"]);
		expect(open.label).toBe("Open");
		expect(open.items).toHaveLength(11);
		find(draw.items!, "Line").onSelect!();
		expect(m.onSet).toHaveBeenLastCalledWith(2, { kind: "shape", shape: "line" });
		find(items, "Empty this slot").onSelect!();
		expect(m.onSet).toHaveBeenLastCalledWith(2, null);
	});

	it("can't empty an empty one", () => {
		const items = wedgeItems(menu(6));
		expect(labels(items)).toEqual(["Change to", "Swap with", "Back to default (Navigation)"]);
		expect(find(items, "Change to").items!.map((group) => group.items!.length)).toEqual([6, 11]);
	});
});

describe("rowItems", () => {
	it("leaves out what the dropdown does", () => {
		const m = menu(2);
		const items = rowItems(m);
		expect(labels(items)).toEqual(["Swap with", "Back to default (Rectangle)"]);
		find(items, "Back to default (Rectangle)").onSelect!();
		expect(m.onSet).toHaveBeenCalledWith(2, { kind: "shape", shape: "rectangle" });
	});

	it("greys the default when it's already that", () => {
		expect(labels(rowItems(menu(0)))).toEqual(["Swap with", "(Back to default (Freehand))"]);
	});

	it("swaps with any other slot, in one go", () => {
		const m = menu(2);
		const others = find(rowItems(m), "Swap with").items!;
		expect(labels(others)).toEqual([
			"1 top: Freehand",
			"2 top right: Polygon",
			"4 bottom right: Ruler",
			"5 bottom: Annotations",
			"6 bottom left: Gallery",
			"7 left: Empty",
			"8 top left: Adjustments",
		]);
		find(others, "7 left: Empty").onSelect!();
		expect(m.onSwap).toHaveBeenCalledExactlyOnceWith(2, 6);
		expect(m.onSet).not.toHaveBeenCalled();
	});

	it("greys a swap with one that has the same in it", () => {
		const twice = slots.map((slot, i) => (i === 1 ? slots[0] : slot));
		expect(labels(find(rowItems(menu(0, twice)), "Swap with").items!)[0]).toBe("(2 top right: Freehand)");
	});
});

describe("swapSlots", () => {
	it("moves both and nothing else", () => {
		expect(slotIds(swapSlots(slots, 2, 6))).toEqual([
			"shape:freehand",
			"shape:polygon",
			null,
			"panel:ruler",
			"panel:annotations",
			"panel:gallery",
			"shape:circle",
			"panel:adjustments",
		]);
		expect(swapSlots(swapSlots(slots, 2, 6), 6, 2)).toEqual(slots);
	});
});
