import { groupItems } from "../../panel/grouping";

interface CountGroupMeta {
	id: string;
	name: string;
	count: number;
}

interface SavedGroup<T> {
	// null for the counts in no group.
	id: string | null;
	name: string;
	// The group's own count, not how many are on this page.
	count: number;
	items: T[];
}

// The Saved list's groups, in the collection's order, Ungrouped last.
// Unfiltered, every group is listed - even one with nothing on this page -
// so it can still be opened, sent or deleted. Filtered, only those with a match.
function savedGroups<T>(
	items: readonly T[],
	groupOf: (item: T) => string | null | undefined,
	groups: readonly CountGroupMeta[],
	looseCount: number,
	filtered: boolean,
): SavedGroup<T>[] {
	const grouped = groupItems(items, groupOf, groups);
	const byId = new Map(grouped.map((group) => [group.id, group.items]));
	const listed: SavedGroup<T>[] = groups
		.filter((group) => !filtered || byId.has(group.id))
		.map((group) => ({ id: group.id, name: group.name, count: group.count, items: byId.get(group.id) ?? [] }));
	const loose = byId.get(null);
	if (loose) listed.push({ id: null, name: "Ungrouped", count: Math.max(looseCount, loose.length), items: loose });
	return listed;
}

// A saved count's line under its label - short, and only what it has.
function countMeta(parts: { count: number; withRoi: boolean; people: number; tallyOnly: boolean; slice: string | null; by: string | null; date: string }): string {
	return [
		String(parts.count),
		parts.withRoi && "ROI",
		parts.people > 0 && `${parts.people} ${parts.people === 1 ? "person" : "people"}`,
		parts.slice,
		parts.tallyOnly && "Tally only",
		parts.by,
		parts.date,
	]
		.filter(Boolean)
		.join(" · ");
}

// The colour most of a count's dots are - what its swatch mostly shows.
function mainColour(colours: readonly { colour: string; count: number }[]): string | null {
	let best: { colour: string; count: number } | null = null;
	for (const entry of colours) if (!best || entry.count > best.count) best = entry;
	return best?.colour ?? null;
}

// The picked counts as they are now - someone may have moved one since it was
// picked - without any that have been deleted.
function currentPicks<T extends { id: string }>(picked: Iterable<T>, live: readonly T[], isDeleted: (id: string) => boolean): T[] {
	const byId = new Map(live.map((item) => [item.id, item]));
	return [...picked].filter((item) => !isDeleted(item.id)).map((item) => byId.get(item.id) ?? item);
}

export { savedGroups, countMeta, mainColour, currentPicks };
export type { SavedGroup };
