import { describe, expect, it, vi } from "vitest";
import { groupMenuItems, openedItems, type MenuItem } from "./menuItems";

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
