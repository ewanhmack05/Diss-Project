interface GroupCount {
	// null for the counts in no group.
	groupId: string | null;
	count: number;
}

interface SavedGroup {
	id: string | null;
	name: string;
	count: number;
}

// The Saved list's groups, in the collection's order, Ungrouped last, with how
// many the store found in each. Unfiltered, every group is listed - even an
// empty one - so it can still be opened, sent or deleted. Filtered, only those
// with a match. One whose name hasn't loaded is listed too, not lost.
function savedGroups(counts: readonly GroupCount[], groups: readonly { id: string; name: string }[], filtered: boolean): SavedGroup[] {
	const countOf = new Map(counts.map(({ groupId, count }) => [groupId, count]));
	const unnamed = counts.filter(({ groupId }) => groupId !== null && !groups.some((g) => g.id === groupId));
	const loose = countOf.get(null);
	return [
		...groups.filter((g) => !filtered || countOf.has(g.id)).map((g) => ({ id: g.id, name: g.name, count: countOf.get(g.id) ?? 0 })),
		...unnamed.map(({ groupId, count }) => ({ id: groupId, name: "Unnamed group", count })),
		...(loose ? [{ id: null, name: "Ungrouped", count: loose }] : []),
	];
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
export type { GroupCount, SavedGroup };
