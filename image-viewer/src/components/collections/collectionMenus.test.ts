import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { NO_FILTERS, type SavedFilters } from "../saved/filters";
import {
	changeItems,
	changeRowItems,
	collectionItems,
	deletedRowItems,
	groupChipItems,
	hereItems,
	personChipItems,
	skippedItems,
} from "./collectionMenus";
import type { ChangeSet } from "./history/history";
import { NOBODY, UNGROUPED, type Person } from "./map/layers";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const pick = (items: MenuItem[], label: string) => find(items, label).onSelect!();

describe("collectionItems", () => {
	const row = (over: Partial<Parameters<typeof collectionItems>[0]>, menu: Partial<Parameters<typeof collectionItems>[1]> = {}) =>
		labels(
			collectionItems(
				{ kind: "session", ended: null, myRole: "owner", ...over },
				{ onRename: vi.fn(), onExport: vi.fn(), onSend: vi.fn(), onImport: vi.fn(), onLeave: vi.fn(), onDelete: vi.fn(), ...menu },
			),
		);
	const ended = "2026-12-01T10:00:00Z";

	it("has your own and someone else's shared one", () => {
		expect(row({ kind: "personal" })).toEqual(["Rename", "Export", "Send", "Import"]);
		expect(row({ kind: "personal", myRole: "viewer" })).toEqual(["Export", "Send"]);
	});

	it("goes by what you can do in a session", () => {
		expect(row({ myRole: "editor" })).toEqual(["Export", "Send", "Import", "Leave"]);
		expect(row({ myRole: "viewer" })).toEqual(["Export", "Send", "Leave"]);
		expect(row({})).toEqual(["Rename", "Export", "Send", "Import"]);
		expect(row({}, { onView: vi.fn() })).toEqual(["View", "Rename", "Export", "Send", "Import"]);
		expect(row({}, { onEnd: vi.fn() })).toEqual(["Rename", "Export", "Send", "Import", "End"]);
	});

	it("can't rename or import into an ended one", () => {
		expect(row({ ended, myRole: "editor" })).toEqual(["Export", "Send", "Leave"]);
		expect(row({ ended })).toEqual(["Export", "Send", "Delete"]);
	});

	it("has no Send with messages off", () => {
		expect(row({}, { onSend: null })).toEqual(["Rename", "Export", "Import"]);
	});
});

describe("hereItems", () => {
	const here = (over: Partial<Parameters<typeof hereItems>[0]> = {}) =>
		labels(hereItems({ canEdit: true, onBack: vi.fn(), onExport: vi.fn(), onSend: vi.fn(), onImport: vi.fn(), ...over }));

	it("goes back to yours from anywhere else, and imports where you can edit", () => {
		expect(here({ onBack: null })).toEqual(["Export", "Send", "Import"]);
		expect(here()).toEqual(["Back to mine", "Export", "Send", "Import"]);
		expect(here({ canEdit: false })).toEqual(["Back to mine", "Export", "Send"]);
		expect(here({ onSend: null })).toEqual(["Back to mine", "Export", "Import"]);
	});
});

describe("chips", () => {
	const ana: Person = { key: "ana", name: "Ana Ruiz", count: 3, isMe: false };
	const me: Person = { key: "me", name: "You", count: 2, isMe: true };
	const before: Person = { key: NOBODY, name: "Before sign-in", count: 1, isMe: false };
	const chips = (row: Person[], ...hidden: string[]) => ({ row, hidden: new Set(hidden), onOnly: vi.fn(), onShowAll: vi.fn() });
	const row = [me, ana, before];

	it("shows only someone, or everyone once some are hidden", () => {
		expect(labels(personChipItems(ana, chips(row, "me"), vi.fn()))).toEqual(["Only Ana Ruiz", "Show all people", "Message Ana Ruiz"]);
		expect(labels(personChipItems(ana, chips(row), vi.fn()))).toEqual(["Only Ana Ruiz", "(Show all people)", "Message Ana Ruiz"]);
		expect(labels(personChipItems(ana, chips(row, "me", NOBODY), vi.fn()))).toEqual(["Show the rest again", "Message Ana Ruiz"]);
		expect(labels(personChipItems(ana, chips([ana]), vi.fn()))).toEqual(["(Only Ana Ruiz)", "(Show all people)", "Message Ana Ruiz"]);
	});

	it("only messages someone else with an account", () => {
		const onMessage = vi.fn();
		pick(personChipItems(ana, chips(row), onMessage), "Message Ana Ruiz");
		expect(onMessage).toHaveBeenCalledWith("ana");
		expect(labels(personChipItems(me, chips(row, "ana"), onMessage))).toEqual(["Only yours", "Show all people"]);
		expect(labels(personChipItems(before, chips(row, "ana"), onMessage))).toEqual(["Only ones from before sign-in", "Show all people"]);
		expect(labels(personChipItems(ana, chips(row, "me"), null))).toEqual(["Only Ana Ruiz", "Show all people"]);
	});

	const tumour = { key: "g1", name: "Tumour", count: 4 };
	const none = { key: UNGROUPED, name: "None", count: 1 };
	const group = (over: Partial<Parameters<typeof groupChipItems>[1]> = {}, chip = tumour) =>
		labels(
			groupChipItems(chip, {
				row: [tumour, none],
				hidden: new Set<string>(),
				onOnly: vi.fn(),
				onShowAll: vi.fn(),
				canEdit: true,
				shown: 4,
				onOpen: vi.fn(),
				onPick: vi.fn(),
				onSend: vi.fn(),
				...over,
			}),
		);

	it("picks and sends a group", () => {
		expect(group()).toEqual(["Only Tumour", "(Show all groups)", "Open group", "Select on map", "Send"]);
		expect(group({ hidden: new Set(["g1"]), shown: 0 })).toEqual(["Only Tumour", "Show all groups", "Open group", "(Select on map)", "Send"]);
		expect(group({ hidden: new Set([UNGROUPED]) })).toEqual(["Show the rest again", "Open group", "Select on map", "Send"]);
		expect(group({ shown: 0 }, { ...tumour, count: 0 })).toEqual(["Only Tumour", "(Show all groups)", "Open group", "(Select on map)", "(Send)"]);
	});

	it("leaves out what can't be done", () => {
		expect(group({ canEdit: false })).toEqual(["Only Tumour", "(Show all groups)", "Open group", "Send"]);
		expect(group({ onSend: null })).toEqual(["Only Tumour", "(Show all groups)", "Open group", "Select on map"]);
		expect(group({ hidden: new Set(["g1", "g2"]) }, none)).toEqual(["Show the rest again"]);
		expect(group({}, none)).toEqual(["Only ones in no group", "(Show all groups)"]);
	});
});

describe("a change", () => {
	const now = new Date(2026, 11, 25, 12);
	const change: ChangeSet = {
		id: "0c9d2f3a-1111-2222-3333-444455556666",
		collectionId: "c1",
		userId: "ana",
		userName: "Ana Ruiz",
		what: "delete annotations",
		created: new Date(2026, 11, 24, 0, 30).toISOString(),
		deleted: 12,
	};
	const menu = (over: Partial<Parameters<typeof changeRowItems>[1]> = {}) => ({
		me: "me",
		canEdit: true,
		restoring: false,
		onPutBack: vi.fn(),
		filters: NO_FILTERS,
		onFilters: vi.fn(),
		onClearFilters: null,
		onMessage: vi.fn(),
		onRollBack: vi.fn(),
		copy: vi.fn(),
		...over,
	});
	const rollBack = "Put whole collection back to here…";

	it("puts back what's still deleted, for editors", () => {
		const m = menu();
		const items = changeRowItems(change, m, now);
		expect(labels(items)).toEqual(["Put back", "Show only", "Message Ana Ruiz", "Copy details", rollBack]);
		pick(items, "Put back");
		pick(items, rollBack);
		expect(m.onPutBack).toHaveBeenCalledOnce();
		expect(m.onRollBack).toHaveBeenCalledOnce();
		expect(labels(changeRowItems({ ...change, deleted: 0 }, menu(), now))).toEqual(["Show only", "Message Ana Ruiz", "Copy details", rollBack]);
		expect(labels(changeRowItems(change, menu({ restoring: true }), now))[0]).toBe("(Put back)");
		expect(labels(changeRowItems(change, menu({ canEdit: false }), now))).toEqual(["Show only", "Message Ana Ruiz", "Copy details"]);
	});

	it("never messages yourself, nobody, or anyone with messages off", () => {
		const without = ["Put back", "Show only", "Copy details", rollBack];
		expect(labels(changeRowItems(change, menu({ me: "ana" }), now))).toEqual(without);
		expect(labels(changeRowItems({ ...change, userId: "" }, menu(), now))).toEqual(without);
		expect(labels(changeRowItems(change, menu({ onMessage: null }), now))).toEqual(without);
	});

	it("narrows the list to ones like it, on top of what's already picked", () => {
		const filters: SavedFilters = { ...NO_FILTERS, kinds: ["delete"] };
		const m = menu({ filters, onClearFilters: vi.fn() });
		const items = changeRowItems(change, m, now);
		expect(labels(items)[1]).toBe("Clear filters");
		const only = find(items, "Show only").items!;
		expect(labels(only)).toEqual(["Changes by Ana Ruiz", "(Deletes)", "Changes from yesterday"]);
		pick(only, "Changes by Ana Ruiz");
		expect(m.onFilters).toHaveBeenLastCalledWith({ ...filters, createdBy: ["ana"] });
		pick(only, "Changes from yesterday");
		expect(m.onFilters).toHaveBeenLastCalledWith({ ...filters, from: "2026-12-24", to: "2026-12-24" });
	});

	it("says you for your own, and the date for older ones", () => {
		const older = { ...change, what: "change annotation", created: new Date(2026, 11, 3, 9).toISOString() };
		expect(labels(find(changeRowItems(older, menu({ me: "ana" }), now), "Show only").items!)).toEqual(["Changes by you", "Edits", "Changes from 3 Dec"]);
	});

	it("greys Show only once there's nothing left to narrow", () => {
		const filters: SavedFilters = { ...NO_FILTERS, createdBy: ["ana"], kinds: ["delete"], from: "2026-12-24", to: "2026-12-24" };
		expect(labels(changeRowItems(change, menu({ filters }), now))).toContain("(Show only)");
	});

	it("copies its ID in full once it's open, and leaves Put back to the button", () => {
		const m = menu();
		const items = changeItems(change, m);
		expect(labels(items)).toEqual(["Message Ana Ruiz", "Copy details", "Copy change ID", rollBack]);
		pick(items, "Copy change ID");
		expect(m.copy).toHaveBeenCalledWith(change.id, "the change ID");
		expect(labels(changeItems(change, menu({ me: "ana", canEdit: false })))).toEqual(["Copy details", "Copy change ID"]);
	});
});

describe("deletedRowItems", () => {
	const row = { entity: "annotation", id: "a1", name: "Region 7" };

	it("only brings back what has a timeline, for people who can", () => {
		expect(labels(deletedRowItems(row, vi.fn(), vi.fn()))).toEqual(["Bring it back", "Copy name"]);
		expect(labels(deletedRowItems({ ...row, entity: "group" }, vi.fn(), vi.fn()))).toEqual(["Copy name"]);
		expect(labels(deletedRowItems(row, null, vi.fn()))).toEqual(["Copy name"]);
		expect(labels(deletedRowItems({ ...row, name: null }, vi.fn(), vi.fn()))).toEqual(["Bring it back"]);
		expect(deletedRowItems({ ...row, name: null }, null, vi.fn())).toEqual([]);
	});
});

describe("skippedItems", () => {
	it("copies all of them, not just the 20 listed", () => {
		const copy = vi.fn();
		const skipped = Array.from({ length: 30 }, (_, index) => ({ index, reason: "No shape" }));
		pick(skippedItems(skipped, copy), "Copy the whole list");
		const text = copy.mock.calls[0][0] as string;
		expect(text.split("\n")).toHaveLength(30);
		expect(text.split("\n")[29]).toBe("Feature 30: No shape");
	});
});
