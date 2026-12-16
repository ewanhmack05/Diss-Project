import { describe, expect, it, vi } from "vitest";
import { slideMenuItems, type SlideMenu } from "./slideMenu";

const menu = (over: Partial<SlideMenu> = {}) =>
	slideMenuItems({
		isOpen: false,
		picked: null,
		tags: [],
		allTags: ["H&E", "x40"],
		onOpen: vi.fn(),
		onPick: vi.fn(),
		onTag: vi.fn(),
		onUntag: vi.fn(),
		onCopyLink: vi.fn(),
		onSource: null,
		...over,
	});
const labels = (items: { label: string }[] = []) => items.map((item) => item.label);

describe("slideMenuItems", () => {
	it("offers only tags the slide hasn't got", () => {
		const items = menu({ tags: ["H&E"] });
		expect(labels(items)).toEqual(["Open", "Add tag", "Take off H&E", "Select", "Copy link"]);
		expect(labels(items[1].items)).toEqual(["New tag…", "x40"]);
	});

	it("lists them when there's more than one to take off", () => {
		const onUntag = vi.fn();
		const off = menu({ tags: ["H&E", "x40"], onUntag }).find((item) => item.label === "Take off a tag")!;
		expect(labels(off.items)).toEqual(["H&E", "x40"]);
		off.items![1].onSelect!();
		expect(onUntag).toHaveBeenCalledWith("x40");
	});

	it("has no tags for a guest, and no selecting when docked", () => {
		expect(labels(menu({ tags: ["H&E"], allTags: null, onPick: null }))).toEqual(["Open", "Copy link"]);
	});

	it("links to where a credited slide's from", () => {
		const onSource = vi.fn();
		menu({ onSource }).find((item) => item.label === "Source and licence")!.onSelect!();
		expect(onSource).toHaveBeenCalled();
	});

	it("can't open the open one, and unselects a selected one", () => {
		const items = menu({ isOpen: true, picked: true });
		expect(items[0]).toMatchObject({ label: "Open now", disabled: true });
		expect(labels(items)).toContain("Unselect");
	});
});
