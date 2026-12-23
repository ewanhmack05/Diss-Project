import { describe, expect, it, vi } from "vitest";
import {
	historyMenuItems,
	pickedCountMenuItems,
	pickedSlidesMenuItems,
	selectAllItem,
	slideMenuItems,
	tagMenuItems,
	tagRowMenuItems,
	type PickedSlidesMenu,
	type SlideMenu,
	type TagMenu,
	type TagRowMenu,
} from "./slideMenu";
import { NO_GALLERY_FILTERS, filterSlides } from "./galleryFilters";
import { MAX_SLIDES_AT_ONCE } from "./slideTags";
import type { GallerySlide } from "./slides";
import type { MenuItem } from "../panel/menuItems";

const labels = (items: MenuItem[] = []) => items.map((item) => item.label);
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const idsUpTo = (count: number) => Array.from({ length: count }, (_, i) => String(i));
const allTags = ["H&E", "Ki-67", "Patient 12", "x40"];
const selectAll = selectAllItem(["a", "b"], vi.fn());

describe("slideMenuItems", () => {
	const menu = (over: Partial<SlideMenu> = {}) =>
		slideMenuItems({
			tags: ["H&E", "Patient 12"],
			allTags,
			onOpen: null,
			onSelect: vi.fn(),
			selectAll: null,
			onTag: vi.fn(),
			onUntag: vi.fn(),
			onCopyLink: vi.fn(),
			onCopyName: vi.fn(),
			onSource: vi.fn(),
			...over,
		});

	it("tags, selects and copies, and offers only tags the slide hasn't got", () => {
		const items = menu();
		expect(labels(items)).toEqual(["Add tag", "Take off a tag", "Select", "Copy link", "Copy name", "Source and licence"]);
		expect(labels(items[0].items)).toEqual(["New tag…", "Ki-67", "x40"]);
		expect(labels(items[1].items)).toEqual(["H&E", "Patient 12"]);
	});

	it("leaves out taking off with no tags, and the source with nobody to credit", () => {
		expect(labels(menu({ tags: [], onSource: null }))).toEqual(["Add tag", "Select", "Copy link", "Copy name"]);
	});

	it("lists what to take off even when there's only one", () => {
		const onUntag = vi.fn();
		const off = find(menu({ tags: ["H&E"], onUntag }), "Take off a tag");
		expect(labels(off.items)).toEqual(["H&E"]);
		off.items![0].onSelect!();
		expect(onUntag).toHaveBeenCalledWith("H&E");
	});

	it("opens it and selects all while selecting, when a click picks it", () => {
		expect(labels(menu({ onOpen: vi.fn(), onSelect: null, selectAll }))).toEqual([
			"Open",
			"Add tag",
			"Take off a tag",
			"Select all showing",
			"Copy link",
			"Copy name",
			"Source and licence",
		]);
	});

	it("has no selecting when it's docked", () => {
		expect(labels(menu({ onSelect: null }))).toEqual(["Add tag", "Take off a tag", "Copy link", "Copy name", "Source and licence"]);
	});

	it("has no tags for a guest, or when they couldn't be loaded", () => {
		expect(labels(menu({ allTags: null, onSelect: null }))).toEqual(["Copy link", "Copy name", "Source and licence"]);
	});
});

describe("pickedSlidesMenuItems", () => {
	const menu = (over: Partial<PickedSlidesMenu> = {}) =>
		pickedSlidesMenuItems({
			count: 3,
			on: [
				{ tag: "H&E", count: 2 },
				{ tag: "Patient 12", count: 1 },
			],
			allTags,
			onOpen: vi.fn(),
			selectAll,
			onUnselectAll: vi.fn(),
			onTag: vi.fn(),
			onUntag: vi.fn(),
			...over,
		});

	it("says how many it's for, and how many have each tag", () => {
		const onTag = vi.fn();
		const onUntag = vi.fn();
		const items = menu({ onTag, onUntag });
		expect(labels(items)).toEqual(["Add tag to 3 slides", "Take a tag off 3 slides", "Select all showing", "Unselect all", "Open"]);
		expect(labels(items[0].items)).toEqual(["New tag…", ...allTags]);
		expect(labels(items[1].items)).toEqual(["H&E (2)", "Patient 12 (1)"]);
		items[0].items![0].ask!.onSave("new");
		items[0].items![1].onSelect!();
		items[1].items![0].onSelect!();
		expect(onTag.mock.calls).toEqual([["new"], ["H&E"]]);
		expect(onUntag).toHaveBeenCalledWith("H&E");
	});

	it("doesn't offer a tag they all have", () => {
		expect(labels(menu({ on: [{ tag: "H&E", count: 3 }] })[0].items)).toEqual(["New tag…", "Ki-67", "Patient 12", "x40"]);
	});

	it("has nothing to take off when none has a tag, and no Open on the open one", () => {
		expect(labels(menu({ on: [] }))).toEqual(["Add tag to 3 slides", "Select all showing", "Unselect all", "Open"]);
		expect(labels(menu({ onOpen: null }))).not.toContain("Open");
	});
});

describe("selectAllItem", () => {
	it("picks everything the search and filters let through, past the first page", () => {
		const slides = idsUpTo(60).map((id) => ({ id: `s${id}`, fileName: "", kind: Number(id) < 40 ? "brightfield" : "fluorescence" }) as GallerySlide);
		const showing = filterSlides(slides, "s", { ...NO_GALLERY_FILTERS, kinds: ["brightfield"] }, { summaries: new Map(), people: new Map() });
		const onPick = vi.fn();
		selectAllItem(
			showing.map(({ id }) => id),
			onPick,
		).onSelect!();
		expect(onPick).toHaveBeenCalledWith(idsUpTo(40).map((id) => `s${id}`));
	});

	it("is greyed out past what the store takes at once, and with nothing showing", () => {
		expect(selectAllItem(idsUpTo(MAX_SLIDES_AT_ONCE), vi.fn()).disabled).toBe(false);
		expect(selectAllItem(idsUpTo(MAX_SLIDES_AT_ONCE + 1), vi.fn()).disabled).toBe(true);
		expect(selectAllItem([], vi.fn()).disabled).toBe(true);
	});
});

describe("pickedCountMenuItems", () => {
	it("selects all or none, with nothing to unselect until something's picked", () => {
		const onUnselectAll = vi.fn();
		const some = pickedCountMenuItems(2, selectAll, onUnselectAll);
		expect(labels(some)).toEqual(["Select all showing", "Unselect all"]);
		expect(some[1].disabled).toBe(false);
		some[1].onSelect!();
		expect(onUnselectAll).toHaveBeenCalled();
		expect(pickedCountMenuItems(0, selectAll, vi.fn())[1].disabled).toBe(true);
	});
});

describe("tagMenuItems", () => {
	const menu = (over: Partial<TagMenu> = {}) =>
		tagMenuItems({ tag: "H&E", isOnlyFilter: false, onShow: vi.fn(), onUntag: vi.fn(), onSend: vi.fn(), onManage: vi.fn(), ...over });

	it("shows its slides, takes it off, sends it and goes to the tag list", () => {
		expect(labels(menu())).toEqual(["Show slides with H&E", "Take off this slide", "Send", "Manage tags"]);
		expect(menu()[0].disabled).toBe(false);
	});

	it("can't show just the tag that's showing", () => {
		expect(menu({ isOnlyFilter: true })[0].disabled).toBe(true);
	});

	it("leaves out the tag list when docked, sending with messages off, and taking off when tags can't be changed", () => {
		expect(labels(menu({ onManage: null }))).toEqual(["Show slides with H&E", "Take off this slide", "Send"]);
		expect(labels(menu({ onSend: null }))).toEqual(["Show slides with H&E", "Take off this slide", "Manage tags"]);
		expect(labels(menu({ onUntag: null }))).toEqual(["Show slides with H&E", "Send", "Manage tags"]);
	});
});

describe("tagRowMenuItems", () => {
	const menu = (over: Partial<TagRowMenu> = {}) =>
		tagRowMenuItems({ here: 2, onSelectSlides: vi.fn(), onRename: vi.fn(), onSend: vi.fn(), onDelete: vi.fn(), ...over });

	it("has no Show slides, as a click does that, and no Send with messages off", () => {
		expect(labels(menu())).toEqual(["Select its slides", "Rename", "Send", "Delete"]);
		expect(labels(menu({ onSend: null }))).toEqual(["Select its slides", "Rename", "Delete"]);
	});

	it("can't select slides that aren't here, or more than can be tagged at once", () => {
		expect(menu()[0].disabled).toBe(false);
		expect(menu({ here: 0 })[0].disabled).toBe(true);
		expect(menu({ here: MAX_SLIDES_AT_ONCE + 1 })[0].disabled).toBe(true);
	});
});

describe("historyMenuItems", () => {
	const menu = (tags: string[], onShow = vi.fn()) => historyMenuItems({ tags }, allTags, onShow, vi.fn());

	it("shows the slides with its tag", () => {
		const onShow = vi.fn();
		const items = menu(["H&E"], onShow);
		expect(labels(items)).toEqual(["Show slides with H&E", "Copy text"]);
		items[0].onSelect!();
		expect(onShow).toHaveBeenCalledWith("H&E");
	});

	it("asks which when there are several", () => {
		const onShow = vi.fn();
		const items = menu(["H&E", "gone", "Ki-67"], onShow);
		expect(labels(items)).toEqual(["Show slides with a tag", "Copy text"]);
		expect(labels(items[0].items)).toEqual(["H&E", "Ki-67"]);
		items[0].items![1].onSelect!();
		expect(onShow).toHaveBeenCalledWith("Ki-67");
	});

	it("only copies once the tag's gone, and shows the one that's left of a rename", () => {
		expect(labels(menu(["gone"]))).toEqual(["Copy text"]);
		expect(labels(menu(["gone", "x40"]))).toEqual(["Show slides with x40", "Copy text"]);
	});
});
