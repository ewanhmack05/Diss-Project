import type { CellCountDot } from "../../interfaces/CellCount";
import { detailsMenuItems } from "../annotation/annotationMenus";
import type { MenuItem } from "../panel/menuItems";
import { formatDistancePixels } from "../ruler/ruler";
import type { ComparisonSummary } from "./comparison/compare";
import type { countFacts } from "./countFacts";

type Copy = (text: string, what: string) => void;

const copyCountItem = (count: number, copy: Copy): MenuItem => ({ label: "Copy count", onSelect: () => copy(String(count), "the count") });

interface CountMenu {
	canEdit: boolean;
	// Edit on its row, or viewing it from its edit form.
	first: MenuItem;
	// See groupMenuItems.
	groupItems: MenuItem[];
	onHistory: () => void;
	// Null with messages off.
	onSend: (() => void) | null;
	onDelete: () => void;
}

// A saved count - its row, or the top of its edit form.
function countMenuItems({ canEdit, first, groupItems, onHistory, onSend, onDelete }: CountMenu): MenuItem[] {
	const shared = [{ label: "History", onSelect: onHistory }, ...(onSend ? [{ label: "Send", onSelect: onSend }] : [])];
	return canEdit ? [first, ...groupItems, ...shared, { label: "Delete", danger: true, onSelect: onDelete }] : shared;
}

interface FoundMenu {
	viewing: boolean;
	// Not one with no dots or location.
	canView: boolean;
	onView: () => void;
	onEdit: () => void;
}

const viewCountItem = ({ viewing, canView, onView }: Omit<FoundMenu, "onEdit">): MenuItem => ({
	label: viewing ? "Hide from map" : "View on map",
	disabled: !canView,
	onSelect: onView,
});

// One found while adding to a group.
function foundCountItems({ onEdit, ...view }: FoundMenu): MenuItem[] {
	return [viewCountItem(view), { label: "Edit", onSelect: onEdit }];
}

// One inside an open group. Taking it out is the cross beside it, so only the
// first of groupMenuItems.
function memberCountItems(found: FoundMenu, groupItems: MenuItem[]): MenuItem[] {
	return [...foundCountItems(found), ...groupItems.slice(0, 1)];
}

// The last one saved, on the New tab.
function recentCountItems(found: FoundMenu, count: number, onSend: (() => void) | null, copy: Copy): MenuItem[] {
	return [...foundCountItems(found), ...(onSend ? [{ label: "Send", onSelect: onSend }] : []), copyCountItem(count, copy)];
}

// A count's details, saved or not.
function countDetailsItems(name: string, count: number, facts: ReturnType<typeof countFacts>, copy: Copy): MenuItem[] {
	const notes = facts.some(([term]) => term === "Notes") ? "Notes" : null;
	return [copyCountItem(count, copy), ...detailsMenuItems(name, facts, notes, copy)];
}

// Draws a whole group, or stops. One that's shown can be hidden even once it's empty.
function groupMapItem(shown: boolean, empty: boolean, onToggle: () => void): MenuItem {
	return { label: shown ? "Hide from the map" : "Show on the map", disabled: empty && !shown, onSelect: onToggle };
}

interface CountGroupMenu {
	// Null for Ungrouped, like onSend and onDelete.
	onOpen: (() => void) | null;
	// See groupMapItem.
	map: MenuItem;
	onShow: () => void;
	// Null with messages off too.
	onSend: (() => void) | null;
	// Null for people who can only look too.
	onDelete: (() => void) | null;
	empty: boolean;
}

// A group's heading in the Saved list, after Pick these - that one's in the list,
// as only it knows what's on the page.
function countGroupItems({ onOpen, map, onShow, onSend, onDelete, empty }: CountGroupMenu): MenuItem[] {
	return [
		...(onOpen ? [{ label: "Open group", onSelect: onOpen }] : []),
		map,
		{ label: "Show in the list", disabled: empty, onSelect: onShow },
		...(onSend ? [{ label: "Send", disabled: empty, onSelect: onSend }] : []),
		...(onDelete ? [{ label: "Delete group", danger: true, onSelect: onDelete }] : []),
	];
}

// A group's own page. onDelete is null for people who can only look.
function countGroupPageItems(map: MenuItem, onDelete: (() => void) | null): MenuItem[] {
	return [map, ...(onDelete ? [{ label: "Delete group", danger: true, onSelect: onDelete }] : [])];
}

// Its name and notes, for people who can only read them.
function countGroupTextItems({ name, notes }: { name: string; notes: string }, copy: Copy): MenuItem[] {
	return [
		...(notes ? [{ label: "Copy notes", onSelect: () => copy(notes, "the notes") }] : []),
		{ label: "Copy group name", onSelect: () => copy(name, "the group name") },
	];
}

// A group on the Groups tab, or Ungrouped with a null onSend. The rest of its
// menu is managedGroupItems.
function countManagedItems(empty: boolean, onOnly: () => void, onSend: (() => void) | null): MenuItem[] {
	return [
		{ label: "Only this on the map", disabled: empty, onSelect: onOnly },
		...(onSend ? [{ label: "Send", disabled: empty, onSelect: onSend }] : []),
	];
}

// The groups to switch on or off so only one's drawn.
function togglesForOnly(shown: ReadonlySet<string>, key: string): string[] {
	return [...[...shown].filter((other) => other !== key), ...(shown.has(key) ? [] : [key])];
}

// The dot or box colour. match is the other one, when there is one.
function countColourItems(colour: string, match: { name: string; onMatch: () => void } | null, copy: Copy): MenuItem[] {
	return [
		{ label: "Copy colour code", onSelect: () => copy(colour.toUpperCase(), "the colour code") },
		...(match ? [{ label: `Match the ${match.name} colour`, onSelect: match.onMatch }] : []),
	];
}

// The running count. onDiscard is only for one you're counting on your own.
function tallyItems(count: number, onDiscard: (() => void) | null, copy: Copy): MenuItem[] {
	return [copyCountItem(count, copy), ...(onDiscard ? [{ label: "Discard this count", danger: true, onSelect: onDiscard }] : [])];
}

const positionText = ({ x, y }: Pick<CellCountDot, "x" | "y">) => `${formatDistancePixels(x)}, ${formatDistancePixels(y)}`;

// One click in a count's History.
function dotItems(dot: Pick<CellCountDot, "x" | "y">, onGo: () => void, copy: Copy): MenuItem[] {
	return [
		{ label: "Go to this dot", onSelect: onGo },
		{ label: "Copy position", onSelect: () => copy(positionText(dot), "the position") },
	];
}

const agreementPercent = ({ agreement }: Pick<ComparisonSummary, "agreement">) => `${Math.round(agreement * 100)}%`;

// Tab separated, so it pastes into a spreadsheet as rows. names are in the same
// order as the summary's counters.
function resultsTable(names: string[], { counters }: ComparisonSummary): string {
	const rows = counters.map(({ count, missed, onlyThem }, i) => [names[i].replace(/\s+/g, " "), count, missed, onlyThem]);
	return [["Name", "Count", "Missed", "Only them"], ...rows].map((row) => row.join("\t")).join("\n");
}

// A comparison's results.
function resultsItems(names: string[], summary: ComparisonSummary, copy: Copy): MenuItem[] {
	const agreement = `${agreementPercent(summary)} agreement, ${summary.agreed} of ${summary.cells.length} cells found by everyone`;
	return [
		{ label: "Copy table", onSelect: () => copy(resultsTable(names, summary), "the table") },
		{ label: "Copy agreement", onSelect: () => copy(agreement, "the agreement") },
	];
}

export {
	agreementPercent,
	copyCountItem,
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
	positionText,
	recentCountItems,
	resultsItems,
	tallyItems,
	togglesForOnly,
	viewCountItem,
};
export type { CountGroupMenu, CountMenu, FoundMenu };
