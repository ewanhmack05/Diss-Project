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
	// There's something in the search box too.
	searching: boolean;
	onClear: () => void;
	onClearAll: () => void;
}

// A Filter button. With no filters on there's nothing to clear.
function filterButtonMenuItems({ active, searching, onClear, onClearAll }: FilterButtonMenu): MenuItem[] {
	if (active === 0) return [];
	return [{ label: "Clear filters", onSelect: onClear }, ...(searching ? [{ label: "Clear search and filters", onSelect: onClearAll }] : [])];
}

export { chipMenuItems, filterButtonMenuItems };
