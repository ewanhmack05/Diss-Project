import type { Annotation } from "../../../interfaces/Annotation";
import { groupItems, type Grouped, type GroupMeta } from "../../panel/grouping";
import { matchesSearch, passes, type SavedFilters } from "../../saved/filters";
import { isFiltered } from "../../saved/paging";

// Newest first, then the higher id, as annotation-store sorts them. Each date
// is only read once - there can be tens of thousands.
function newestFirst(annotations: readonly Annotation[]): Annotation[] {
	return annotations
		.map((annotation) => ({ annotation, at: Date.parse(annotation.created) || 0 }))
		.sort((a, b) => b.at - a.at || (a.annotation.id < b.annotation.id ? 1 : -1))
		.map(({ annotation }) => annotation);
}

// The Saved tab's groups, each with everything in it that gets past the search
// and filters, Ungrouped last. With nothing narrowing it every group is listed,
// empty ones too.
function savedSections(sorted: readonly Annotation[], search: string, filters: SavedFilters, groups: readonly GroupMeta[]): Grouped<Annotation>[] {
	const narrowed = isFiltered(search, filters);
	const matching = narrowed ? sorted.filter((a) => passes(a, filters) && matchesSearch(a, search)) : sorted;
	const filled = groupItems(matching, (a) => a.groupId, groups);
	if (narrowed) return filled;
	return [
		...groups.map(({ id, name }) => filled.find((section) => section.id === id) ?? { id, name, items: [] }),
		...filled.filter((section) => section.id === null),
	];
}

// Which group one's in and which of its pages, or null if it isn't listed.
function placeOf(sections: readonly Grouped<Annotation>[], id: string, pageSize: number): { groupId: string | null; page: number } | null {
	for (const section of sections) {
		const at = section.items.findIndex((a) => a.id === id);
		if (at >= 0) return { groupId: section.id, page: Math.floor(at / pageSize) };
	}
	return null;
}

export { newestFirst, savedSections, placeOf };
