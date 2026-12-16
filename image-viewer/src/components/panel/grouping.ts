// Grouping a list's items under their groups, for GroupedList.

interface GroupMeta {
	id: string;
	name: string;
}

interface Grouped<T> {
	// The group's id, or null for the items in no group.
	id: string | null;
	name: string;
	items: T[];
}

// The groups in their own order, each with its items, and the items in no
// group (or in one that's gone) last. Groups with nothing here are left out.
function groupItems<T>(items: readonly T[], groupOf: (item: T) => string | null | undefined, groups: readonly GroupMeta[]): Grouped<T>[] {
	const known = new Set(groups.map((group) => group.id));
	const byGroup = new Map<string | null, T[]>();
	for (const item of items) {
		const id = groupOf(item);
		const key = id && known.has(id) ? id : null;
		const inGroup = byGroup.get(key);
		if (inGroup) inGroup.push(item);
		else byGroup.set(key, [item]);
	}
	const grouped: Grouped<T>[] = groups.filter((group) => byGroup.has(group.id)).map((group) => ({ id: group.id, name: group.name, items: byGroup.get(group.id)! }));
	const loose = byGroup.get(null);
	if (loose) grouped.push({ id: null, name: "Ungrouped", items: loose });
	return grouped;
}

// The colour most of them use - a group's swatch, since groups have no
// colour of their own. Ties go to the one seen first.
function mostUsedColour<T>(items: readonly T[], colourOf: (item: T) => string | null | undefined): string | null {
	const counts = new Map<string, number>();
	let best: string | null = null;
	for (const item of items) {
		const colour = colourOf(item);
		if (!colour) continue;
		const count = (counts.get(colour) ?? 0) + 1;
		counts.set(colour, count);
		if (best === null || count > counts.get(best)!) best = colour;
	}
	return best;
}

// What a group's lookup offers: things not already in it whose label has the
// search in it, newest first as given, at most limit.
function lookupMatches<T extends { label: string }>(items: readonly T[], search: string, inGroup: (item: T) => boolean, limit: number): T[] {
	const words = search.trim().toLowerCase();
	if (!words) return [];
	const found: T[] = [];
	for (const item of items) {
		if (found.length === limit) break;
		if (!inGroup(item) && item.label.toLowerCase().includes(words)) found.push(item);
	}
	return found;
}

export { groupItems, mostUsedColour, lookupMatches };
export type { GroupMeta, Grouped };
