import { describe, expect, it, vi } from "vitest";
import { groupMenuItems, managedGroupItems, mergeMenuItems, type MenuItem } from "../panel/menuItems";
import { compareCounts } from "./comparison/compare";
import {
	countColourItems,
	countDetailsItems,
	countGroupItems,
	countGroupPageItems,
	countGroupTextItems,
	countManagedItems,
	countMenuItems,
	dotItems,
	foundCountItems,
	groupMapItem,
	memberCountItems,
	recentCountItems,
	resultsItems,
	tallyItems,
	togglesForOnly,
	viewCountItem,
	type CountGroupMenu,
	type CountMenu,
} from "./countMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const pick = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!.onSelect!();
// What picking one copies.
const copied = (make: (copy: (text: string, what: string) => void) => MenuItem[], label: string) => {
	const copy = vi.fn();
	pick(make(copy), label);
	return copy.mock.calls[0];
};
const GROUPS = [
	{ id: "m", name: "Tumour margin" },
	{ id: "c", name: "Tumour core" },
];
const groupItems = (groupId: string | null) => groupMenuItems({ groups: GROUPS, groupId, onMove: vi.fn(), onNew: vi.fn() });
const IN_MARGIN = ["Move to another group", "Take out of Tumour margin"];
const found = { viewing: false, canView: true, onView: vi.fn(), onEdit: vi.fn() };

describe("countMenuItems", () => {
	const menu = (over: Partial<CountMenu> = {}) =>
		labels(countMenuItems({ canEdit: true, first: { label: "Edit" }, groupItems: groupItems("m"), onHistory: vi.fn(), onSend: vi.fn(), onDelete: vi.fn(), ...over }));

	it("has everything on a row, in a group or not", () => {
		expect(menu()).toEqual(["Edit", ...IN_MARGIN, "History", "Send", "Delete"]);
		expect(menu({ groupItems: groupItems(null) })).toEqual(["Edit", "Add to group", "History", "Send", "Delete"]);
	});

	it("only looks when it's view only, and guests can't send", () => {
		expect(menu({ canEdit: false })).toEqual(["History", "Send"]);
		expect(menu({ canEdit: false, onSend: null })).toEqual(["History"]);
	});

	it("views instead of editing in the edit form", () => {
		expect(menu({ first: viewCountItem(found) })).toEqual(["View on map", ...IN_MARGIN, "History", "Send", "Delete"]);
		expect(menu({ first: viewCountItem({ ...found, viewing: true }) })[0]).toBe("Hide from map");
		expect(menu({ first: viewCountItem({ ...found, canView: false }) })[0]).toBe("(View on map)");
	});
});

describe("one listed somewhere else", () => {
	it("is viewed, edited or moved in an open group", () => {
		expect(labels(memberCountItems(found, groupItems("m")))).toEqual(["View on map", "Edit", "Move to another group"]);
		expect(labels(memberCountItems({ ...found, viewing: true }, groupItems("m")))[0]).toBe("Hide from map");
		expect(labels(memberCountItems({ ...found, canView: false }, groupItems("m")))[0]).toBe("(View on map)");
		expect(labels(memberCountItems(found, groupItems(null)))).toEqual(["View on map", "Edit", "Add to group"]);
	});

	it("isn't moved when it's only been found", () => {
		expect(labels(foundCountItems(found))).toEqual(["View on map", "Edit"]);
	});

	it("is sent or copied when it's the last one saved", () => {
		const recent = (over = {}, onSend: (() => void) | null = vi.fn()) => labels(recentCountItems({ ...found, ...over }, 42, onSend, vi.fn()));
		expect(recent()).toEqual(["View on map", "Edit", "Send", "Copy count"]);
		expect(recent({ viewing: true })).toEqual(["Hide from map", "Edit", "Send", "Copy count"]);
		expect(recent({ canView: false })).toEqual(["(View on map)", "Edit", "Send", "Copy count"]);
		expect(recent({}, null)).toEqual(["View on map", "Edit", "Copy count"]);
		expect(copied((copy) => recentCountItems(found, 1234, null, copy), "Copy count")).toEqual(["1234", "the count"]);
	});
});

describe("countDetailsItems", () => {
	const facts: [string, string][] = [
		["Count", "42"],
		["Region", "None"],
	];
	const withNotes: [string, string][] = [...facts, ["Notes", "Check\nthis"]];
	const make = (given: [string, string][]) => (copy: (text: string, what: string) => void) => countDetailsItems("Margin north", 42, given, copy);

	it("copies the count, its notes or the lot", () => {
		expect(labels(make(withNotes)(vi.fn()))).toEqual(["Copy count", "Copy notes", "Copy all details"]);
		expect(copied(make(withNotes), "Copy count")).toEqual(["42", "the count"]);
		expect(copied(make(withNotes), "Copy notes")).toEqual(["Check\nthis", "the notes"]);
		expect(copied(make(withNotes), "Copy all details")).toEqual(["Margin north\nCount: 42\nRegion: None\nNotes: Check\nthis", "the details"]);
	});

	it("has no notes to copy without any", () => {
		expect(labels(make(facts)(vi.fn()))).toEqual(["Copy count", "Copy all details"]);
	});
});

describe("groups", () => {
	const map = (shown = false, empty = false) => groupMapItem(shown, empty, vi.fn());
	const heading = (over: Partial<CountGroupMenu> = {}) =>
		labels(countGroupItems({ onOpen: vi.fn(), map: map(), onShow: vi.fn(), onSend: vi.fn(), onDelete: vi.fn(), empty: false, ...over }));

	it("has everything on a heading", () => {
		expect(heading()).toEqual(["Open group", "Show on the map", "Show in the list", "Send", "Delete group"]);
		expect(heading({ map: map(true) })[1]).toBe("Hide from the map");
	});

	it("only opens or deletes an empty one", () => {
		expect(heading({ map: map(false, true), empty: true })).toEqual(["Open group", "(Show on the map)", "(Show in the list)", "(Send)", "Delete group"]);
	});

	it("can still hide one that's been emptied", () => {
		expect(labels([map(true, true)])).toEqual(["Hide from the map"]);
	});

	it("doesn't open, send or delete Ungrouped", () => {
		expect(heading({ onOpen: null, onSend: null, onDelete: null })).toEqual(["Show on the map", "Show in the list"]);
	});

	it("still shows on the map for people who can only look", () => {
		expect(heading({ onDelete: null })).toEqual(["Open group", "Show on the map", "Show in the list", "Send"]);
		expect(heading({ onDelete: null, onSend: null })).toEqual(["Open group", "Show on the map", "Show in the list"]);
	});

	it("has what the group's page doesn't", () => {
		expect(labels(countGroupPageItems(map(), vi.fn()))).toEqual(["Show on the map", "Delete group"]);
		expect(labels(countGroupPageItems(map(true), vi.fn()))).toEqual(["Hide from the map", "Delete group"]);
		expect(labels(countGroupPageItems(map(false, true), vi.fn()))).toEqual(["(Show on the map)", "Delete group"]);
		expect(labels(countGroupPageItems(map(), null))).toEqual(["Show on the map"]);
	});

	it("copies its name and notes", () => {
		const group = { name: "Tumour margin", notes: "North edge" };
		expect(labels(countGroupTextItems(group, vi.fn()))).toEqual(["Copy notes", "Copy group name"]);
		expect(labels(countGroupTextItems({ ...group, notes: "" }, vi.fn()))).toEqual(["Copy group name"]);
		expect(copied((copy) => countGroupTextItems(group, copy), "Copy notes")).toEqual(["North edge", "the notes"]);
		expect(copied((copy) => countGroupTextItems(group, copy), "Copy group name")).toEqual(["Tumour margin", "the group name"]);
	});

	it("has the lot on the Groups tab", () => {
		const tab = (picked: number, empty = false) =>
			labels(
				managedGroupItems({
					picked,
					onAddPicked: vi.fn(),
					menu: countManagedItems(empty, vi.fn(), vi.fn()),
					onRename: vi.fn(),
					merge: mergeMenuItems(GROUPS, vi.fn()),
					onOpen: vi.fn(),
					onDelete: vi.fn(),
				}),
			);
		const rest = ["Rename", "Merge into", "Notes and more", "Delete group"];
		expect(tab(2)).toEqual(["Add 2 picked", "Only this on the map", "Send", ...rest]);
		expect(tab(0)).toEqual(["Only this on the map", "Send", ...rest]);
		expect(tab(2, true)).toEqual(["Add 2 picked", "(Only this on the map)", "(Send)", ...rest]);
		expect(labels(countManagedItems(false, vi.fn(), null))).toEqual(["Only this on the map"]);
	});

	it("switches only what it has to for one on its own", () => {
		expect(togglesForOnly(new Set(), "m")).toEqual(["m"]);
		expect(togglesForOnly(new Set(["m", "c"]), "m")).toEqual(["c"]);
		expect(togglesForOnly(new Set(["c"]), "m")).toEqual(["c", "m"]);
		expect(togglesForOnly(new Set(["m"]), "m")).toEqual([]);
	});
});

describe("countColourItems", () => {
	it("copies its code, and matches the other one when there is one", () => {
		const onMatch = vi.fn();
		const items = countColourItems("#3fa796", { name: "box", onMatch }, vi.fn());
		expect(labels(items)).toEqual(["Copy colour code", "Match the box colour"]);
		pick(items, "Match the box colour");
		expect(onMatch).toHaveBeenCalled();
		expect(labels(countColourItems("#3fa796", { name: "dot", onMatch }, vi.fn()))[1]).toBe("Match the dot colour");
		expect(labels(countColourItems("#3fa796", null, vi.fn()))).toEqual(["Copy colour code"]);
		expect(copied((copy) => countColourItems("#3fa796", null, copy), "Copy colour code")).toEqual(["#3FA796", "the colour code"]);
	});
});

describe("while counting", () => {
	it("discards only a count of your own", () => {
		expect(labels(tallyItems(5, vi.fn(), vi.fn()))).toEqual(["Copy count", "Discard this count"]);
		expect(labels(tallyItems(5, null, vi.fn()))).toEqual(["Copy count"]);
	});

	it("goes to a dot, or copies its position as it's listed", () => {
		const dot = { x: 1200.4, y: -845.6 };
		expect(labels(dotItems(dot, vi.fn(), vi.fn()))).toEqual(["Go to this dot", "Copy position"]);
		expect(copied((copy) => dotItems(dot, vi.fn(), copy), "Copy position")).toEqual(["1200 px, -846 px", "the position"]);
	});
});

describe("resultsItems", () => {
	const summary = compareCounts(
		[
			{ connectionId: "a", dots: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
			{ connectionId: "b", dots: [{ x: 1, y: 0 }, { x: 200, y: 0 }, { x: 300, y: 0 }] },
		],
		6,
	);
	const make = (copy: (text: string, what: string) => void) => resultsItems(["Ana\tRuiz", "Ben Okafor"], summary, copy);

	it("copies the table as rows for a spreadsheet", () => {
		expect(labels(make(vi.fn()))).toEqual(["Copy table", "Copy agreement"]);
		expect(copied(make, "Copy table")).toEqual(["Name\tCount\tMissed\tOnly them\nAna Ruiz\t2\t2\t1\nBen Okafor\t3\t1\t2", "the table"]);
	});

	it("copies the agreement", () => {
		expect(copied(make, "Copy agreement")).toEqual(["25% agreement, 1 of 4 cells found by everyone", "the agreement"]);
	});
});
