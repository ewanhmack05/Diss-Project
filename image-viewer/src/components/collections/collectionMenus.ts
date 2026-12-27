import type { Collection } from "../../context/CollectionContext";
import type { MenuItem } from "../panel/menuItems";
import { dayOf, type SavedFilters } from "../saved/filters";
import { dayHeading } from "../saved/savedDates";
import type { DeletedRow } from "./history/changes";
import { canRestore, changeKind, changeText, type ChangeKind, type ChangeSet } from "./history/history";
import { isItemEntity } from "./history/itemVersions";
import { canRollBack } from "./history/rollback";
import { NOBODY, UNGROUPED, isOnlyShown, type Chip, type Person } from "./map/layers";

type Copy = (text: string, what: string) => void;

interface CollectionActions {
	onExport: () => void;
	// Null with messages off.
	onSend: (() => void) | null;
	onImport: () => void;
}

interface CollectionMenu extends CollectionActions {
	// Null unless the row's click does something else, like Reopen.
	onView?: (() => void) | null;
	onRename?: () => void;
	// Null unless it's one you host while you've a newer one going.
	onEnd?: (() => void) | null;
	onLeave?: () => void;
	onDelete?: () => void;
}

// A row on the Collections tab: your own, a session or someone else's. An ended
// session's name is fixed, annotation-store says no to changing it.
function collectionItems({ kind, ended, myRole }: Pick<Collection, "kind" | "ended" | "myRole">, menu: CollectionMenu): MenuItem[] {
	const { onView, onRename, onExport, onSend, onImport, onEnd, onLeave, onDelete } = menu;
	const session = kind === "session";
	const owner = myRole === "owner";
	return [
		...(onView ? [{ label: "View", onSelect: onView }] : []),
		...(owner && !ended ? [{ label: "Rename", onSelect: onRename }] : []),
		{ label: "Export", onSelect: onExport },
		...(onSend ? [{ label: "Send", onSelect: onSend }] : []),
		...(myRole !== "viewer" && !ended ? [{ label: "Import", onSelect: onImport }] : []),
		...(onEnd ? [{ label: "End", danger: true, onSelect: onEnd }] : []),
		...(session && !owner ? [{ label: "Leave", danger: true, onSelect: onLeave }] : []),
		// A live one is ended first, from Collaboration, so nobody's left in it.
		...(session && owner && ended ? [{ label: "Delete", danger: true, onSelect: onDelete }] : []),
	];
}

interface HereMenu extends CollectionActions {
	canEdit: boolean;
	// Null in your own.
	onBack: (() => void) | null;
}

// The one you're in, at the top of On the map.
function hereItems({ canEdit, onBack, onExport, onSend, onImport }: HereMenu): MenuItem[] {
	return [
		...(onBack ? [{ label: "Back to mine", onSelect: onBack }] : []),
		{ label: "Export", onSelect: onExport },
		...(onSend ? [{ label: "Send", onSelect: onSend }] : []),
		...(canEdit ? [{ label: "Import", onSelect: onImport }] : []),
	];
}

interface ChipMenu {
	// Its whole row, and what's off in it.
	row: readonly Chip[];
	hidden: ReadonlySet<string>;
	onOnly: () => void;
	onShowAll: () => void;
}

function showItems(key: string, only: string, all: string, { row, hidden, onOnly, onShowAll }: ChipMenu): MenuItem[] {
	// This shows them all, so there's no Show all beside it.
	if (isOnlyShown([...row], hidden, key)) return [{ label: "Show the rest again", onSelect: onOnly }];
	return [
		{ label: only, disabled: row.length < 2, onSelect: onOnly },
		{ label: all, disabled: hidden.size === 0, onSelect: onShowAll },
	];
}

// onMessage is null with messages off.
function personChipItems(person: Person, menu: ChipMenu, onMessage: ((userId: string) => void) | null): MenuItem[] {
	const { key, name, isMe } = person;
	const only = isMe ? "Only yours" : key === NOBODY ? "Only ones from before sign-in" : `Only ${name}`;
	return [
		...showItems(key, only, "Show all people", menu),
		...(onMessage && !isMe && key !== NOBODY ? [{ label: `Message ${name}`, onSelect: () => onMessage(key) }] : []),
	];
}

interface GroupChipMenu extends ChipMenu {
	canEdit: boolean;
	// How many of it can be picked, which hidden ones can't.
	shown: number;
	onOpen: () => void;
	onPick: () => void;
	// Null with messages off.
	onSend: (() => void) | null;
}

function groupChipItems({ key, name, count }: Chip, menu: GroupChipMenu): MenuItem[] {
	const { canEdit, shown, onOpen, onPick, onSend } = menu;
	if (key === UNGROUPED) return showItems(key, "Only ones in no group", "Show all groups", menu);
	return [
		...showItems(key, `Only ${name}`, "Show all groups", menu),
		{ label: "Open group", onSelect: onOpen },
		...(canEdit ? [{ label: "Select on map", disabled: shown === 0, onSelect: onPick }] : []),
		...(onSend ? [{ label: "Send", disabled: count === 0, onSelect: onSend }] : []),
	];
}

interface ChangeMenu {
	me: string;
	canEdit: boolean;
	// Null with messages off.
	onMessage: ((userId: string) => void) | null;
	onRollBack: () => void;
	copy: Copy;
}

function messageItems({ userId, userName }: ChangeSet, { me, onMessage }: ChangeMenu): MenuItem[] {
	return onMessage && userId && userId !== me ? [{ label: `Message ${userName || "them"}`, onSelect: () => onMessage(userId) }] : [];
}

const copyDetailsItem = (changeSet: ChangeSet, copy: Copy): MenuItem => ({
	label: "Copy details",
	onSelect: () => copy(changeText(changeSet), "the details"),
});

// Opens its page, which says what would change and asks.
function rollBackItems(changeSet: ChangeSet, { canEdit, onRollBack }: ChangeMenu): MenuItem[] {
	return canRollBack(changeSet, canEdit) ? [{ label: "Put whole collection back to here…", danger: true, onSelect: onRollBack }] : [];
}

// A change opened up: its more button, and who, when and its ID.
function changeItems(changeSet: ChangeSet, menu: ChangeMenu): MenuItem[] {
	return [
		...messageItems(changeSet, menu),
		copyDetailsItem(changeSet, menu.copy),
		{ label: "Copy change ID", onSelect: () => menu.copy(changeSet.id, "the change ID") },
		...rollBackItems(changeSet, menu),
	];
}

const KINDS: Record<ChangeKind, string> = {
	add: "Things added",
	change: "Edits",
	delete: "Deletes",
	merge: "Merges",
	import: "Imports",
	restore: "Things put back",
	people: "People and sharing",
};

// Each one sets its own part of the filter and leaves the rest, so they add up.
// One that's already set does nothing.
function showOnlyItem({ userId, userName, what, created }: ChangeSet, me: string, filters: SavedFilters, onFilters: (filters: SavedFilters) => void, now: Date): MenuItem {
	const kind = changeKind(what);
	const day = dayOf(created);
	const heading = dayHeading(created, now);
	const isOnly = (picked: string[], value: string) => picked.length === 1 && picked[0] === value;
	const items: MenuItem[] = [
		{
			label: `Changes by ${userId === me ? "you" : userName || "them"}`,
			disabled: isOnly(filters.createdBy, userId),
			onSelect: () => onFilters({ ...filters, createdBy: [userId] }),
		},
		{ label: KINDS[kind], disabled: isOnly(filters.kinds, kind), onSelect: () => onFilters({ ...filters, kinds: [kind] }) },
		{
			label: `Changes from ${heading === "Today" || heading === "Yesterday" ? heading.toLowerCase() : heading}`,
			disabled: filters.from === day && filters.to === day,
			onSelect: () => onFilters({ ...filters, from: day, to: day }),
		},
	];
	return { label: "Show only", disabled: items.every((item) => item.disabled), items };
}

interface ChangeRowMenu extends ChangeMenu {
	// One's being put back.
	restoring: boolean;
	onPutBack: () => void;
	filters: SavedFilters;
	onFilters: (filters: SavedFilters) => void;
	// Null with no filters on.
	onClearFilters: (() => void) | null;
}

// A change in the History list.
function changeRowItems(changeSet: ChangeSet, menu: ChangeRowMenu, now: Date = new Date()): MenuItem[] {
	const { me, canEdit, restoring, onPutBack, filters, onFilters, onClearFilters, copy } = menu;
	return [
		...(canRestore(changeSet, canEdit) ? [{ label: "Put back", disabled: restoring, onSelect: onPutBack }] : []),
		...(onClearFilters ? [{ label: "Clear filters", onSelect: onClearFilters }] : []),
		showOnlyItem(changeSet, me, filters, onFilters, now),
		...messageItems(changeSet, menu),
		copyDetailsItem(changeSet, copy),
		...rollBackItems(changeSet, menu),
	];
}

// Something a change deleted, by name. onBringBack is null for people who can't,
// and once it's all been put back. Only what has a timeline can be.
function deletedRowItems({ entity, name }: DeletedRow, onBringBack: (() => void) | null, copy: Copy): MenuItem[] {
	return [
		...(onBringBack && isItemEntity(entity) ? [{ label: "Bring it back", onSelect: onBringBack }] : []),
		...(name ? [{ label: "Copy name", onSelect: () => copy(name, "the name") }] : []),
	];
}

interface Skipped {
	index: number;
	reason: string;
}

const skippedLine = ({ index, reason }: Skipped) => `Feature ${index + 1}: ${reason}`;

// What an import can't use - all of it, as only the first few are listed.
function skippedItems(skipped: readonly Skipped[], copy: Copy): MenuItem[] {
	return [{ label: "Copy the whole list", onSelect: () => copy(skipped.map(skippedLine).join("\n"), "the list") }];
}

export { changeItems, changeRowItems, collectionItems, deletedRowItems, groupChipItems, hereItems, personChipItems, skippedItems, skippedLine };
