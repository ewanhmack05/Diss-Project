// What's in a menu, and the parts of it that don't need a screen.

interface MenuItem {
	label: string;
	// What it does. One with items or ask opens those in the menu instead.
	onSelect?: () => void;
	danger?: boolean;
	disabled?: boolean;
	// More choices, shown in the menu's place with a way back.
	items?: MenuItem[];
	// Something typed first, like a name for a new group.
	ask?: { label: string; submit: string; onSave: (text: string) => void };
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

export { groupMenuItems, openedItems, opensPage };
export type { MenuItem };
