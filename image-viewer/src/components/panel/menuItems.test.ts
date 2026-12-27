import { describe, expect, it, vi } from "vitest";
import { foldMenuItems, groupMenuItems, managedGroupItems, mergeMenuItems, openedItems, pickedGroupItems, type MenuItem } from "./menuItems";

const GROUPS = [
	{ id: "a", name: "Margins" },
	{ id: "b", name: "Vessels" },
];
const labels = (items: MenuItem[] = []) => items.map((item) => item.label);

describe("groupMenuItems", () => {
	it("offers every group, and a new one, for something in none", () => {
		const menu = groupMenuItems({ groups: GROUPS, groupId: null, onMove: vi.fn(), onNew: vi.fn() });
		expect(labels(menu)).toEqual(["Add to group"]);
		expect(labels(menu[0].items)).toEqual(["New group…", "Margins", "Vessels"]);
	});

	it("leaves out the group it's in, and offers to take it out", () => {
		const onMove = vi.fn();
		const menu = groupMenuItems({ groups: GROUPS, groupId: "a", onMove, onNew: vi.fn() });
		expect(labels(menu)).toEqual(["Move to another group", "Take out of Margins"]);
		expect(labels(menu[0].items)).toEqual(["New group…", "Vessels"]);
		menu[0].items![1].onSelect!();
		menu[1].onSelect!();
		expect(onMove.mock.calls).toEqual([["b"], [null]]);
	});

	it("treats a deleted group as none", () => {
		expect(labels(groupMenuItems({ groups: GROUPS, groupId: "gone", onMove: vi.fn(), onNew: vi.fn() }))).toEqual(["Add to group"]);
	});

	it("still offers a new group when there are none", () => {
		const onNew = vi.fn();
		const [add] = groupMenuItems({ groups: [], groupId: undefined, onMove: vi.fn(), onNew });
		add.items![0].ask!.onSave("Tumour");
		expect(onNew).toHaveBeenCalledWith("Tumour");
	});
});

describe("managedGroupItems", () => {
	const own = [{ label: "Pick these" }];

	it("adds what's picked, then the list's own, then the rest", () => {
		const all = { onAddPicked: vi.fn(), menu: own, onRename: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn() };
		expect(labels(managedGroupItems({ picked: 3, ...all }))).toEqual(["Add 3 picked", "Pick these", "Rename", "Notes and more", "Delete group"]);
		expect(labels(managedGroupItems({ picked: 0, ...all }))).toEqual(["Pick these", "Rename", "Notes and more", "Delete group"]);
	});

	it("merges between Rename and Notes and more", () => {
		const merge = mergeMenuItems(GROUPS, vi.fn());
		expect(labels(managedGroupItems({ picked: 0, onRename: vi.fn(), merge, onOpen: vi.fn() }))).toEqual(["Rename", "Merge into", "Notes and more"]);
	});

	it("is only the list's own for Ungrouped", () => {
		expect(labels(managedGroupItems({ picked: 3, menu: own }))).toEqual(["Pick these"]);
		expect(managedGroupItems({ picked: 3 })).toEqual([]);
	});
});

describe("mergeMenuItems", () => {
	it("offers every other group", () => {
		const onMerge = vi.fn();
		const [merge] = mergeMenuItems(GROUPS, onMerge);
		expect(labels(merge.items)).toEqual(["Margins", "Vessels"]);
		merge.items![1].onSelect!();
		expect(onMerge).toHaveBeenCalledWith(GROUPS[1]);
	});

	it("has nothing with no other group", () => {
		expect(mergeMenuItems([], vi.fn())).toEqual([]);
	});
});

describe("pickedGroupItems", () => {
	const menu = (inAGroup: number, onClear: (() => void) | null) => labels(pickedGroupItems({ count: 3, inAGroup, onUngroup: vi.fn(), onClear }));

	it("takes out the ones in a group, and clears in Saved", () => {
		expect(menu(3, vi.fn())).toEqual(["Take them out of their groups", "Clear picks"]);
		expect(menu(2, vi.fn())).toEqual(["Take 2 out of their groups", "Clear picks"]);
		expect(menu(0, vi.fn())).toEqual(["Clear picks"]);
	});

	it("has nothing on a Groups tab when none are in one", () => {
		expect(menu(3, null)).toEqual(["Take them out of their groups"]);
		expect(menu(0, null)).toEqual([]);
	});
});

describe("foldMenuItems", () => {
	it("folds them all while any's open, then opens them all", () => {
		const onOpenGroups = vi.fn();
		const [fold] = foldMenuItems(["a", null], new Map([["gone", true], ["a", true]]), false, onOpenGroups);
		expect(fold.label).toBe("Fold every group");
		fold.onSelect!();
		const folded = onOpenGroups.mock.calls[0][0];
		expect(folded).toEqual(new Map<string | null, boolean>([["gone", true], ["a", false], [null, false]]));
		const [open] = foldMenuItems(["a", null], folded, true, onOpenGroups);
		expect(open.label).toBe("Open every group");
		open.onSelect!();
		expect(onOpenGroups.mock.calls[1][0].get(null)).toBe(true);
	});

	it("goes by how they start until they're touched", () => {
		expect(labels(foldMenuItems(["a", "b"], new Map(), true, vi.fn()))).toEqual(["Fold every group"]);
		expect(labels(foldMenuItems(["a", "b"], new Map(), false, vi.fn()))).toEqual(["Open every group"]);
	});

	it("leaves a list of one to a click", () => {
		expect(foldMenuItems(["a"], new Map(), true, vi.fn())).toEqual([]);
	});
});

describe("openedItems", () => {
	const items = groupMenuItems({ groups: [{ id: "x", name: "New group…" }], groupId: null, onMove: vi.fn(), onNew: vi.fn() });

	it("is empty at the top", () => {
		expect(openedItems(items, [])).toEqual([]);
	});

	it("follows the path, and isn't caught out by a group with the same name", () => {
		const opened = openedItems(items, ["Add to group", "New group…"]);
		expect(labels(opened)).toEqual(["Add to group", "New group…"]);
		expect(opened[1].ask).toBeDefined();
	});

	it("stops where the menu has changed since", () => {
		expect(openedItems(items, ["Move to another group", "New group…"])).toEqual([]);
		expect(labels(openedItems(items, ["Add to group", "Gone"]))).toEqual(["Add to group"]);
	});

	it("never opens a disabled one", () => {
		expect(openedItems([{ label: "More", disabled: true, items: [] }], ["More"])).toEqual([]);
	});
});
