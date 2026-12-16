import type { MenuItem } from "../panel/menuItems";

interface SlideMenu {
	isOpen: boolean;
	// Null when not selecting slides.
	picked: boolean | null;
	tags: readonly string[];
	// Every tag there is. Null where tags can't be changed - a guest, or they
	// haven't loaded.
	allTags: readonly string[] | null;
	onOpen: () => void;
	// Null where slides can't be selected, as when it's docked.
	onPick: (() => void) | null;
	onTag: (tag: string) => void;
	onUntag: (tag: string) => void;
	onCopyLink: () => void;
	// Null for a slide with nobody to credit - see slideCredit.
	onSource: (() => void) | null;
}

// A slide's right-click menu, on its card or in the filmstrip.
function slideMenuItems({ isOpen, picked, tags, allTags, onOpen, onPick, onTag, onUntag, onCopyLink, onSource }: SlideMenu): MenuItem[] {
	const untag = (tag: string, label: string): MenuItem => ({ label, onSelect: () => onUntag(tag) });
	return [
		{ label: isOpen ? "Open now" : "Open", disabled: isOpen, onSelect: onOpen },
		...(allTags
			? [
					{
						label: "Add tag",
						items: [
							{ label: "New tag…", ask: { label: "New tag", submit: "Add", onSave: onTag } },
							...allTags.filter((tag) => !tags.includes(tag)).map((tag) => ({ label: tag, onSelect: () => onTag(tag) })),
						],
					},
				]
			: []),
		...(allTags && tags.length === 1 ? [untag(tags[0], `Take off ${tags[0]}`)] : []),
		...(allTags && tags.length > 1 ? [{ label: "Take off a tag", items: tags.map((tag) => untag(tag, tag)) }] : []),
		...(onPick ? [{ label: picked ? "Unselect" : "Select", onSelect: onPick }] : []),
		{ label: "Copy link", onSelect: onCopyLink },
		...(onSource ? [{ label: "Source and licence", onSelect: onSource }] : []),
	];
}

export { slideMenuItems };
export type { SlideMenu };
