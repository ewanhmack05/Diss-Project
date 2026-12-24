import type { MenuItem } from "../panel/menuItems";

// A filter chip. all is every chip in its section and picked the ones that are
// on. Whatever a click on it already does, or wouldn't change anything, is left
// out.
function chipMenuItems<T>(value: T, all: readonly T[], picked: readonly T[], onChange: (picked: T[]) => void): MenuItem[] {
	const others = all.filter((other) => other !== value);
	const narrowed = picked.some((other) => other !== value);
	return [
		...(narrowed ? [{ label: "Only this one", onSelect: () => onChange([value]) }] : []),
		...(others.every((other) => picked.includes(other)) ? [] : [{ label: "Everything but this one", onSelect: () => onChange(others) }]),
		...(narrowed ? [{ label: "Clear this section", onSelect: () => onChange([]) }] : []),
	];
}

interface FilterButtonMenu {
	// How many filters are on.
	active: number;
	onClear: () => void;
	// Clears the search box too. Left out when there's nothing in it.
	onClearAll?: () => void;
	// Just your own. Left out where that isn't a filter.
	mine?: { on: boolean; onToggle: () => void };
}

// A Filter button. With no filters on there's nothing to clear, and with only
// your own on, everyone's clears it.
function filterButtonMenuItems({ active, onClear, onClearAll, mine }: FilterButtonMenu): MenuItem[] {
	return [
		...(mine ? [{ label: mine.on ? "Everyone's" : "Only mine", onSelect: mine.onToggle }] : []),
		...(active > (mine?.on ? 1 : 0) ? [{ label: "Clear filters", onSelect: onClear }] : []),
		...(active > 0 && onClearAll ? [{ label: "Clear search and filters", onSelect: onClearAll }] : []),
	];
}

export { chipMenuItems, filterButtonMenuItems };
