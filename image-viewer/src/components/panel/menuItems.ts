// What's in a menu, and the parts of it that don't need a screen.

interface MenuItem {
	label: string;
	// What it does. One with items or ask opens those in the menu instead.
	onSelect?: () => void;
	danger?: boolean;
	disabled?: boolean;
	// More choices, shown in the menu's place with a way back.
	items?: MenuItem[];
	// Something typed first, like a name for a new group. It can't be sent while
	// it isn't valid.
	ask?: { label: string; submit: string; valid?: (text: string) => boolean; onSave: (text: string) => void };
}

const opensPage = (item: MenuItem) => !!item.items || !!item.ask;

// The items opened on the way to what's showing, by label - the items are made
// again on every render. Stops at the last one still there.
function openedItems(items: readonly MenuItem[], path: readonly string[]): MenuItem[] {
	const opened: MenuItem[] = [];
	let here = items;
	for (const label of path) {
		const item = here.find((i) => i.label === label && opensPage(i) && !i.disabled);
		if (!item) break;
		opened.push(item);
		here = item.items ?? [];
	}
	return opened;
}

interface GroupMenu {
	groups: readonly { id: string; name: string }[];
	// The one it's in now, if any.
	groupId: string | null | undefined;
	onMove: (groupId: string | null) => void;
	// Makes a group with it in.
	onNew: (name: string) => void;
}

// Putting an annotation or a count in a group, moving it, or taking it out.
function groupMenuItems({ groups, groupId, onMove, onNew }: GroupMenu): MenuItem[] {
	const current = groups.find((g) => g.id === groupId);
	return [
		{
			label: current ? "Move to another group" : "Add to group",
			items: [
				{ label: "New group…", ask: { label: "New group name", submit: "Add", onSave: onNew } },
				...groups.filter((g) => g !== current).map((g) => ({ label: g.name, onSelect: () => onMove(g.id) })),
			],
		},
		...(current ? [{ label: `Take out of ${current.name}`, onSelect: () => onMove(null) }] : []),
	];
}

interface ManagedGroupMenu {
	// How many are picked.
	picked: number;
	onAddPicked?: () => void;
	// The list's own items, before Rename.
	menu?: MenuItem[];
	onRename?: () => void;
	// See mergeMenuItems.
	merge?: MenuItem[];
	onOpen?: () => void;
	onDelete?: () => void;
}

// A group on a Groups tab.
function managedGroupItems({ picked, onAddPicked, menu = [], onRename, merge = [], onOpen, onDelete }: ManagedGroupMenu): MenuItem[] {
	return [
		...(onAddPicked && picked > 0 ? [{ label: `Add ${picked.toLocaleString()} picked`, onSelect: onAddPicked }] : []),
		...menu,
		...(onRename ? [{ label: "Rename", onSelect: onRename }] : []),
		...merge,
		...(onOpen ? [{ label: "Notes and more", onSelect: onOpen }] : []),
		...(onDelete ? [{ label: "Delete group", danger: true, onSelect: onDelete }] : []),
	];
}

// Merging a group into one of the others. Nothing when there are none.
function mergeMenuItems<T extends { name: string }>(others: readonly T[], onMerge: (into: T) => void): MenuItem[] {
	return others.length > 0 ? [{ label: "Merge into", items: others.map((g) => ({ label: g.name, onSelect: () => onMerge(g) })) }] : [];
}

interface PickedGroupMenu {
	count: number;
	inAGroup: number;
	onUngroup: () => void;
	// Null on a Groups tab, which has a Clear button.
	onClear: (() => void) | null;
}

// What the picked annotations and picked counts both have.
function pickedGroupItems({ count, inAGroup, onUngroup, onClear }: PickedGroupMenu): MenuItem[] {
	return [
		...(inAGroup > 0 ? [{ label: `Take ${inAGroup === count ? "them" : inAGroup} out of their groups`, onSelect: onUngroup }] : []),
		...(onClear ? [{ label: "Clear picks", onSelect: onClear }] : []),
	];
}

type OpenGroups = ReadonlyMap<string | null, boolean>;

// Folds every group listed, or opens them all once they're folded. Nothing for
// a list of one, which a click folds.
function foldMenuItems(ids: readonly (string | null)[], openGroups: OpenGroups, startOpen: boolean, onOpenGroups: (openGroups: OpenGroups) => void): MenuItem[] {
	if (ids.length < 2) return [];
	const open = !ids.some((id) => openGroups.get(id) ?? startOpen);
	return [
		{
			label: open ? "Open every group" : "Fold every group",
			onSelect: () => onOpenGroups(new Map([...openGroups, ...ids.map((id): [string | null, boolean] => [id, open])])),
		},
	];
}

export { foldMenuItems, groupMenuItems, managedGroupItems, mergeMenuItems, openedItems, opensPage, pickedGroupItems };
export type { MenuItem, OpenGroups, PickedGroupMenu };
