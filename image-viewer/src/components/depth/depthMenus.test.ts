import { describe, expect, it, vi } from "vitest";
import { defaultSettings, type VolumeSettings } from "../../context/SliceContext";
import type { MenuItem } from "../panel/menuItems";
import {
	blockViewItems,
	CLICK_SLOP_PX,
	gapItems,
	nameItems,
	opacityItems,
	placingItems,
	pressDoes,
	rangeItems,
	resetBlockItem,
	sliceItems,
	spaceItems,
	stretchItems,
	tissueItems,
	whereItems,
} from "./depthMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const pick = (items: MenuItem[], label: string) => find(items, label).onSelect!();

const COUNT = 24;
const makeBlock = (settings: Partial<VolumeSettings> = {}, locked = false) => ({
	settings: { ...defaultSettings(COUNT), ...settings },
	count: COUNT,
	locked,
	onChange: vi.fn(),
	onCut: vi.fn(),
	onResetView: vi.fn(),
});

describe("pressDoes", () => {
	const press = { button: 0, moved: 0, asked: false };

	it("clicks with the left button and opens a menu with the right", () => {
		expect(pressDoes(press)).toBe("click");
		expect(pressDoes({ ...press, button: 2 })).toBe("menu");
		expect(pressDoes({ ...press, button: 1 })).toBeNull();
	});

	it.each([0, 2])("does nothing with button %s once it's a drag", (button) => {
		expect(pressDoes({ ...press, button, moved: CLICK_SLOP_PX })).not.toBeNull();
		expect(pressDoes({ ...press, button, moved: CLICK_SLOP_PX + 0.1 })).toBeNull();
	});

	it("opens a menu for a left press the browser takes as a right-click", () => {
		expect(pressDoes({ ...press, asked: true })).toBe("menu");
		expect(pressDoes({ ...press, asked: true, moved: 20 })).toBeNull();
	});
});

describe("sliceItems", () => {
	const menu = (current: number) => {
		const runs = { onShow: vi.fn(), copy: vi.fn() };
		return { ...runs, items: sliceItems({ current, count: COUNT, ...runs }) };
	};

	it("goes to a slice, either end, or copies the number", () => {
		const { items, onShow, copy } = menu(6);
		expect(labels(items)).toEqual(["Go to slice…", "First slice", "Last slice", "Copy slice number"]);
		pick(items, "First slice");
		pick(items, "Last slice");
		expect(onShow.mock.calls).toEqual([[0], [23]]);
		pick(items, "Copy slice number");
		expect(copy).toHaveBeenCalledWith("Slice 7 of 24", "the slice number");
	});

	it("greys out the end you're at", () => {
		expect(labels(menu(0).items)).toContain("(First slice)");
		expect(labels(menu(23).items)).toContain("(Last slice)");
	});

	it("takes a typed slice, counting from 1", () => {
		const { items, onShow } = menu(6);
		const ask = find(items, "Go to slice…").ask!;
		expect(ask.label).toBe("Slice, 1 to 24");
		ask.onSave("1");
		ask.onSave("24");
		expect(onShow.mock.calls).toEqual([[0], [23]]);
	});

	it("only takes a slice there is", () => {
		const { valid } = find(menu(6).items, "Go to slice…").ask!;
		expect(["1", "12", "24"].map(valid!)).toEqual([true, true, true]);
		expect(["0", "25", "-3", "2.5", "1e1", "seven", ""].filter(valid!)).toEqual([]);
	});
});

describe("rangeItems", () => {
	it("starts, ends or stops at the slice you're on", () => {
		const block = makeBlock({ firstSlice: 4, lastSlice: 17 });
		const items = rangeItems(block, 6);
		expect(labels(items)).toEqual(["Draw all 24 slices", "Start at slice 7", "End at slice 7", "Only slice 7"]);
		for (const { onSelect } of items) onSelect!();
		expect(block.onChange.mock.calls).toEqual([
			[{ firstSlice: 0, lastSlice: 23 }],
			[{ firstSlice: 6, lastSlice: 17 }],
			[{ firstSlice: 4, lastSlice: 6 }],
			[{ firstSlice: 6, lastSlice: 6 }],
		]);
	});

	it("greys out drawing them all when they are", () => {
		expect(labels(rangeItems(makeBlock(), 6))[0]).toBe("(Draw all 24 slices)");
	});

	it("can't start past the last one drawn, or end before the first", () => {
		const block = makeBlock({ firstSlice: 4, lastSlice: 17 });
		expect(labels(rangeItems(block, 19))).toEqual(["Draw all 24 slices", "(Start at slice 20)", "End at slice 20", "Only slice 20"]);
		expect(labels(rangeItems(block, 1))).toEqual(["Draw all 24 slices", "Start at slice 2", "(End at slice 2)", "Only slice 2"]);
		pick(rangeItems(block, 19), "End at slice 20");
		expect(block.onChange).toHaveBeenCalledWith({ firstSlice: 4, lastSlice: 19 });
	});
});

describe("the block's resets", () => {
	it.each([
		["Reset to 100%", opacityItems, { opacity: 0.6 }, { opacity: 1 }],
		["Reset to x1", stretchItems, { stretch: 2 }, { stretch: 1, trueDepth: false }],
		["Reset to x1", stretchItems, { trueDepth: true }, { stretch: 1, trueDepth: false }],
		["Reset to none", gapItems, { spacing: 1.5 }, { spacing: 0 }],
	])("%s", (label, itemsFor, from, to) => {
		const block = makeBlock(from);
		expect(labels(itemsFor(block))).toEqual([label]);
		pick(itemsFor(block), label);
		expect(block.onChange).toHaveBeenCalledWith(to);
		expect(labels(itemsFor(makeBlock()))).toEqual([`(${label})`]);
	});

	it("moves the cut the way the slider does, which breaks away from Follow", () => {
		const block = makeBlock({ cut: "x", cutPosition: 0.35 });
		pick(whereItems(block), "Reset to 50%");
		expect(block.onCut).toHaveBeenCalledWith({ cutPosition: 0.5 });
		expect(block.onChange).not.toHaveBeenCalled();
		expect(labels(whereItems(makeBlock({ cut: "x" })))).toEqual(["(Reset to 50%)"]);
	});

	it("puts all of them back at once", () => {
		const block = makeBlock({ cut: "y", cutPosition: 0.2, opacity: 0.3, spacing: 2, firstSlice: 5, guides: false });
		resetBlockItem(block).onSelect!();
		expect(block.onCut).toHaveBeenCalledWith(defaultSettings(COUNT));
		expect(resetBlockItem(makeBlock()).disabled).toBe(true);
	});
});

describe("tissueItems", () => {
	const menu = (over: Partial<Parameters<typeof tissueItems>[0]> = {}) => {
		const runs = { onShow: vi.fn(), onMark: vi.fn(), onPoint: vi.fn() };
		const block = makeBlock();
		return { runs, block, items: tissueItems({ block, slice: 8, current: 6, ...runs, ...over }) };
	};

	it("has everything for a host with others there", () => {
		const { items, runs, block } = menu();
		expect(labels(items)).toEqual(["Go to slice 9", "Mark a box from here", "Point everyone here", "Slices drawn", "Reset view"]);
		for (const { onSelect } of items) onSelect?.();
		expect(runs.onShow).toHaveBeenCalledWith(8);
		expect(runs.onMark).toHaveBeenCalledOnce();
		expect(runs.onPoint).toHaveBeenCalledOnce();
		expect(block.onResetView).toHaveBeenCalledOnce();
	});

	it("only points for the host, and only marks for people who can edit", () => {
		expect(labels(menu({ onPoint: null }).items)).toEqual(["Go to slice 9", "Mark a box from here", "Slices drawn", "Reset view"]);
		expect(labels(menu({ onPoint: null, onMark: null }).items)).toEqual(["Go to slice 9", "Slices drawn", "Reset view"]);
	});

	it("sets the slices drawn from the one pointed at, not the one showing", () => {
		expect(labels(find(menu().items, "Slices drawn").items!)).toEqual(["(Draw all 24 slices)", "Start at slice 9", "End at slice 9", "Only slice 9"]);
	});

	it("can't go to the slice you're on", () => {
		expect(labels(menu({ current: 8 }).items)[0]).toBe("(Go to slice 9)");
	});
});

describe("spaceItems", () => {
	it("goes back to 2D, and has what the more button has", () => {
		const block = makeBlock({ opacity: 0.5 });
		const onFlat = vi.fn();
		const items = spaceItems(block, onFlat);
		expect(labels(items)).toEqual(["Back to 2D", "Reset view", "Hide outline and grid", "(Draw all 24 slices)", "Reset block settings"]);
		expect(labels(items)).toEqual(expect.arrayContaining(labels(blockViewItems(block))));
		pick(items, "Back to 2D");
		expect(onFlat).toHaveBeenCalledOnce();
		pick(items, "Hide outline and grid");
		expect(block.onChange).toHaveBeenCalledWith({ guides: false });
	});

	it("shows the outline and grid again", () => {
		const block = makeBlock({ guides: false });
		pick(spaceItems(block, vi.fn()), "Show outline and grid");
		expect(block.onChange).toHaveBeenCalledWith({ guides: true });
	});
});

describe("blockViewItems", () => {
	it("is greyed out in the more button while someone presents", () => {
		expect(labels(blockViewItems(makeBlock({}, true)))).toEqual(["(Reset view)", "(Hide outline and grid)"]);
	});
});

describe("placingItems", () => {
	const first = { x: 10, y: 20, slice: 3 };

	it("starts again or cancels", () => {
		const onMarking = vi.fn();
		const items = placingItems({ stage: "second", first, box: null }, onMarking);
		expect(labels(items)).toEqual(["Start the box again", "Cancel the box"]);
		for (const { onSelect } of items) onSelect!();
		expect(onMarking.mock.calls).toEqual([[{ stage: "first" }], [null]]);
	});

	it("has nothing to start again before the first corner", () => {
		expect(labels(placingItems({ stage: "first" }, vi.fn()))).toEqual(["(Start the box again)", "Cancel the box"]);
	});
});

describe("nameItems", () => {
	const menu = (over: Partial<Parameters<typeof nameItems>[0]> = {}) =>
		nameItems({ name: "Ana Ruiz", slice: 13, current: 6, onShow: vi.fn(), onAsk: null, ...over });

	it("goes to their slice, and lets the host ask them to look", () => {
		const onShow = vi.fn();
		const onAsk = vi.fn();
		const items = menu({ onShow, onAsk });
		expect(labels(items)).toEqual(["Go to slice 14", "Ask Ana Ruiz to look here"]);
		for (const { onSelect } of items) onSelect!();
		expect(onShow).toHaveBeenCalledWith(13);
		expect(onAsk).toHaveBeenCalledOnce();
		expect(labels(menu())).toEqual(["Go to slice 14"]);
	});

	it("is greyed out on the same slice, and left out when theirs isn't known", () => {
		expect(labels(menu({ current: 13 }))).toEqual(["(Go to slice 14)"]);
		expect(menu({ slice: null })).toEqual([]);
	});
});
