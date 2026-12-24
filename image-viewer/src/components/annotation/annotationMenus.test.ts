import { describe, expect, it, vi } from "vitest";
import { UNGROUPED, toggledOnly } from "../collections/map/layers";
import { groupMenuItems, type MenuItem } from "../panel/menuItems";
import {
	annotationMenuItems,
	colourMenuItems,
	detailsMenuItems,
	drawLike,
	foundMenuItems,
	groupHeadingItems,
	groupPageItems,
	memberMenuItems,
	onlyOnMapItems,
	pickedMenuItems,
	sliceMenuItems,
	type AnnotationMenu,
	type GroupHeadingMenu,
	type PickedMenu,
} from "./annotationMenus";

const labels = (items: MenuItem[] = []) => items.map((item) => item.label);
const off = (items: MenuItem[]) => labels(items.filter((item) => item.disabled));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const GROUPS = [
	{ id: "g", name: "Glands" },
	{ id: "m", name: "Mitoses" },
];
const groupItems = (groupId: string | null) => groupMenuItems({ groups: GROUPS, groupId, onMove: vi.fn(), onNew: vi.fn() });
const IN_GLANDS = ["Move to another group", "Take out of Glands"];

describe("annotationMenuItems", () => {
	const menu = (over: Partial<AnnotationMenu> = {}) =>
		annotationMenuItems({
			canEdit: true,
			inForm: false,
			counting: false,
			groupItems: groupItems(null),
			onEdit: vi.fn(),
			onRecolour: vi.fn(),
			onDraw: vi.fn(),
			onHistory: vi.fn(),
			onSend: vi.fn(),
			onDelete: vi.fn(),
			...over,
		});

	it("has everything on a row, in a group or not", () => {
		expect(labels(menu())).toEqual(["Edit", "Recolour", "Draw another like this", "Add to group", "History", "Send", "Delete"]);
		expect(labels(menu({ groupItems: groupItems("g") }))).toEqual(["Edit", "Recolour", "Draw another like this", ...IN_GLANDS, "History", "Send", "Delete"]);
		expect(off(menu())).toEqual([]);
	});

	it("recolours to a swatch by name", () => {
		const onRecolour = vi.fn();
		const { items } = find(menu({ onRecolour }), "Recolour");
		expect(labels(items)).toEqual(["Red", "Blue", "Pink", "Black", "Green", "Cyan", "Yellow", "White"]);
		find(items!, "Cyan").onSelect!();
		expect(onRecolour).toHaveBeenCalledWith("#06EAF9");
	});

	it("can't draw while counting", () => {
		expect(off(menu({ counting: true }))).toEqual(["Draw another like this"]);
		expect(off(menu({ counting: true, inForm: true }))).toEqual(["Draw another like this"]);
	});

	it("has no Send with messages off", () => {
		expect(labels(menu({ onSend: null }))).toEqual(["Edit", "Recolour", "Draw another like this", "Add to group", "History", "Delete"]);
	});

	it("only looks when it's view only", () => {
		expect(labels(menu({ canEdit: false }))).toEqual(["History", "Send"]);
		expect(labels(menu({ canEdit: false, onSend: null }))).toEqual(["History"]);
	});

	it("leaves out what the edit form does itself", () => {
		expect(labels(menu({ inForm: true }))).toEqual(["Draw another like this", "Add to group", "History", "Send", "Delete annotation"]);
		expect(labels(menu({ inForm: true, onSend: null, groupItems: groupItems("g") }))).toEqual(["Draw another like this", ...IN_GLANDS, "History", "Delete annotation"]);
	});
});

describe("drawLike", () => {
	it("takes the shape, colour and line, with the shape picked before the tab opens", () => {
		const calls: unknown[][] = [];
		const heard =
			(name: string) =>
			(...args: unknown[]) =>
				void calls.push([name, ...args]);
		const annotation = { id: "a", label: "Gland 4", shape: "polygon" as const, colour: "#3FA796", lineThickness: 4, lineStyle: "dashed" as const };
		drawLike(annotation, {
			setActiveTool: heard("shape"),
			setColour: heard("colour"),
			setLineThickness: heard("thickness"),
			setLineStyle: heard("style"),
			openDraw: heard("open"),
		});
		expect(calls).toEqual([["colour", "#3FA796"], ["thickness", 4], ["style", "dashed"], ["shape", "polygon"], ["open"]]);
	});
});

describe("on the Groups tab", () => {
	const found = { viewing: false, onView: vi.fn(), onShow: vi.fn() };
	const member = (groupId: string | null, viewing = false) =>
		labels(memberMenuItems({ ...found, viewing, onEdit: vi.fn(), groupItems: groupItems(groupId), onDelete: vi.fn() }));

	it("leaves taking a member out to the cross beside it", () => {
		expect(member("g")).toEqual(["View on map", "Show in Saved", "Edit", "Move to another group", "Delete"]);
		expect(member(null)).toEqual(["View on map", "Show in Saved", "Edit", "Add to group", "Delete"]);
		expect(member("g", true)[0]).toBe("Stop viewing");
	});

	it("only finds one that isn't in it yet", () => {
		expect(labels(foundMenuItems(found))).toEqual(["View on map", "Show in Saved"]);
		expect(labels(foundMenuItems({ ...found, viewing: true }))).toEqual(["Stop viewing", "Show in Saved"]);
	});
});

describe("onlyOnMapItems", () => {
	const row = [
		{ key: "g", name: "Glands", count: 3 },
		{ key: "m", name: "Mitoses", count: 0 },
		{ key: UNGROUPED, name: "None", count: 2 },
	];
	const only = (hidden: string[], key = "g", name = "Glands", chips = row) => labels(onlyOnMapItems(chips, new Set(hidden), key, name, vi.fn()));

	it("shows only this one, then the rest again", () => {
		expect(only([])).toEqual(["Only Glands on the map"]);
		expect(only(["g"])).toEqual(["Only Glands on the map"]);
		expect(only(["m", UNGROUPED])).toEqual(["Show the rest again"]);
		expect(only([], UNGROUPED, "ungrouped")).toEqual(["Only ungrouped on the map"]);
	});

	it("goes there and back", () => {
		const hidden = toggledOnly(row, new Set(["g"]), "g");
		expect(hidden).toEqual(new Set(["m", UNGROUPED]));
		expect(toggledOnly(row, hidden, "g")).toEqual(new Set());
	});

	it("has nothing with no others to hide, or for an empty Ungrouped", () => {
		expect(only([], "g", "Glands", row.slice(0, 1))).toEqual([]);
		expect(only([], UNGROUPED, "ungrouped", row.slice(0, 2))).toEqual([]);
	});
});

describe("groupHeadingItems", () => {
	const only = [{ label: "Only Glands on the map" }];
	const fold = [{ label: "Fold every group" }];
	const saved = (over: Partial<GroupHeadingMenu> = {}) => groupHeadingItems({ onOpen: vi.fn(), onPick: vi.fn(), shown: 3, only, fold, onSend: vi.fn(), ...over });

	it("has everything in the Saved list", () => {
		expect(labels(saved())).toEqual(["Open group", "Pick these", "Only Glands on the map", "Fold every group", "Send"]);
		expect(labels(saved({ onSend: null }))).toEqual(["Open group", "Pick these", "Only Glands on the map", "Fold every group"]);
		expect(off(saved())).toEqual([]);
	});

	it("can't pick what isn't on the map", () => {
		expect(off(saved({ shown: 0 }))).toEqual(["Pick these"]);
	});

	it("has no picking for people who can only look", () => {
		expect(labels(saved({ onPick: null }))).toEqual(["Open group", "Only Glands on the map", "Fold every group", "Send"]);
		expect(labels(saved({ onPick: null, onSend: null }))).toEqual(["Open group", "Only Glands on the map", "Fold every group"]);
	});

	it("doesn't open or send Ungrouped", () => {
		expect(labels(saved({ onOpen: null, onSend: null }))).toEqual(["Pick these", "Only Glands on the map", "Fold every group"]);
		expect(labels(saved({ onOpen: null, onSend: null, onPick: null }))).toEqual(["Only Glands on the map", "Fold every group"]);
	});

	it("has nothing to pick or send in an empty one on the Groups tab", () => {
		const tab = groupHeadingItems({ onOpen: null, onPick: vi.fn(), shown: 0, only, onSend: vi.fn(), nothingToSend: true });
		expect(labels(tab)).toEqual(["Pick these", "Only Glands on the map", "Send"]);
		expect(off(tab)).toEqual(["Pick these", "Send"]);
	});
});

describe("groupPageItems", () => {
	const only = [{ label: "Only Glands on the map" }];
	const page = (editable: boolean, count: number) => groupPageItems({ editable, only, count, onDeleteAnnotations: vi.fn(), onDeleteGroup: vi.fn() });

	it("has both deletes for editors", () => {
		expect(labels(page(true, 14))).toEqual(["Only Glands on the map", "Delete its 14 annotations", "Delete the group, keep its annotations"]);
		expect(off(page(true, 14))).toEqual([]);
		expect(off(page(true, 0))).toEqual(["Delete its 0 annotations"]);
	});

	it("has neither for people who can only look", () => {
		expect(labels(page(false, 14))).toEqual(["Only Glands on the map"]);
	});
});

describe("pickedMenuItems", () => {
	const menu = (over: Partial<PickedMenu> = {}) =>
		labels(pickedMenuItems({ count: 3, inAGroup: 2, onSend: vi.fn(), onUngroup: vi.fn(), onClear: vi.fn(), onDelete: vi.fn(), ...over }));

	it("has the lot in Saved", () => {
		expect(menu()).toEqual(["Send 3 annotations", "Take 2 out of their groups", "Clear picks", "Delete 3 annotations"]);
		expect(menu({ inAGroup: 3 })[1]).toBe("Take them out of their groups");
		expect(menu({ inAGroup: 0 })).toEqual(["Send 3 annotations", "Clear picks", "Delete 3 annotations"]);
		expect(menu({ onSend: null })).toEqual(["Take 2 out of their groups", "Clear picks", "Delete 3 annotations"]);
	});

	it("leaves clearing to the button on the Groups tab", () => {
		expect(menu({ onClear: null })).toEqual(["Send 3 annotations", "Take 2 out of their groups", "Delete 3 annotations"]);
		expect(menu({ onClear: null, inAGroup: 0 })).toEqual(["Send 3 annotations", "Delete 3 annotations"]);
		expect(menu({ onClear: null, onSend: null })).toEqual(["Take 2 out of their groups", "Delete 3 annotations"]);
	});
});

describe("detailsMenuItems", () => {
	const facts: [string, string][] = [
		["Shape", "Polygon"],
		["Notes", "Check this\nand this"],
		["Saved by", "Ana Ruiz"],
	];
	const copied = (term: string | null, label: string) => {
		const copy = vi.fn();
		find(detailsMenuItems("Gland 4", facts, term, copy), label).onSelect!();
		return copy.mock.calls[0];
	};

	it("copies the line pointed at", () => {
		expect(labels(detailsMenuItems("Gland 4", facts, "Saved by", vi.fn()))).toEqual(["Copy this line", "Copy all details"]);
		expect(copied("Saved by", "Copy this line")).toEqual(["Saved by: Ana Ruiz", "the line"]);
	});

	it("copies the notes on their own", () => {
		expect(labels(detailsMenuItems("Gland 4", facts, "Notes", vi.fn()))).toEqual(["Copy notes", "Copy all details"]);
		expect(copied("Notes", "Copy notes")).toEqual(["Check this\nand this", "the notes"]);
	});

	it("copies the lot, and only that between lines", () => {
		expect(labels(detailsMenuItems("Gland 4", facts, null, vi.fn()))).toEqual(["Copy all details"]);
		expect(copied(null, "Copy all details")).toEqual(["Gland 4\nShape: Polygon\nNotes: Check this\nand this\nSaved by: Ana Ruiz", "the details"]);
	});
});

describe("colourMenuItems", () => {
	it("draws in it, or copies its code", () => {
		const copy = vi.fn();
		const items = colourMenuItems("#3fa796", vi.fn(), copy);
		expect(labels(items)).toEqual(["Draw in this colour", "Copy colour code"]);
		items[1].onSelect!();
		expect(copy).toHaveBeenCalledWith("#3FA796", "the colour code");
	});
});

describe("sliceMenuItems", () => {
	const all = (sliceFrom: number | null, sliceTo: number | null, current: number) => {
		const onMove = vi.fn();
		const items = sliceMenuItems({ sliceFrom, sliceTo }, current, onMove);
		for (const item of items) item.onSelect!();
		return { items, moves: onMove.mock.calls.map(([range]) => [range.sliceFrom, range.sliceTo]) };
	};

	it("moves either end to the slice showing, counted from 1", () => {
		const { items, moves } = all(3, 20, 11);
		expect(labels(items)).toEqual(["Start at slice 12", "End at slice 12", "Only slice 12"]);
		expect(off(items)).toEqual([]);
		expect(moves).toEqual([
			[11, 20],
			[3, 11],
			[11, 11],
		]);
	});

	it("can't start after its last, or end before its first", () => {
		expect(off(all(3, 20, 23).items)).toEqual(["Start at slice 24"]);
		expect(off(all(3, 20, 1).items)).toEqual(["End at slice 2"]);
		expect(off(all(3, 20, 20).items)).toEqual([]);
		expect(off(all(3, 20, 3).items)).toEqual([]);
	});

	it("only goes to one slice from every slice", () => {
		const { items, moves } = all(null, null, 11);
		expect(labels(items)).toEqual(["Only slice 12"]);
		expect(moves).toEqual([[11, 11]]);
	});
});
