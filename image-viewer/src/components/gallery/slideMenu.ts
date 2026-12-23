import type { MenuItem } from "../panel/menuItems";
import { MAX_SLIDES_AT_ONCE, slidesText, type SlideTagChange } from "./slideTags";

function addTagItem(label: string, tags: readonly string[], onTag: (tag: string) => void): MenuItem {
	return {
		label,
		items: [
			{ label: "New tag…", ask: { label: "New tag", submit: "Add", onSave: onTag } },
			...tags.map((tag) => ({ label: tag, onSelect: () => onTag(tag) })),
		],
	};
}

// Every slide showing, on every page. Greyed out past what can be tagged at once.
function selectAllItem(showing: string[], onPick: (slideIds: string[]) => void): MenuItem {
	return {
		label: "Select all showing",
		disabled: showing.length === 0 || showing.length > MAX_SLIDES_AT_ONCE,
		onSelect: () => onPick(showing),
	};
}

interface SlideMenu {
	tags: readonly string[];
	// Every tag there is. Null where tags can't be changed - a guest, or they
	// haven't loaded.
	allTags: readonly string[] | null;
	// Null when a click opens it, or it's the open one.
	onOpen: (() => void) | null;
	// Starts selecting, with it picked. Null while selecting, and where slides
	// can't be selected, as when it's docked.
	onSelect: (() => void) | null;
	// Null when not selecting.
	selectAll: MenuItem | null;
	onTag: (tag: string) => void;
	onUntag: (tag: string) => void;
	onCopyLink: () => void;
	onCopyName: () => void;
	// Null for a slide with nobody to credit - see slideCredit.
	onSource: (() => void) | null;
}

// One slide - its card, its picture in the filmstrip, or the open one's details.
function slideMenuItems({ tags, allTags, onOpen, onSelect, selectAll, onTag, onUntag, onCopyLink, onCopyName, onSource }: SlideMenu): MenuItem[] {
	return [
		...(onOpen ? [{ label: "Open", onSelect: onOpen }] : []),
		...(allTags
			? [
					addTagItem(
						"Add tag",
						allTags.filter((tag) => !tags.includes(tag)),
						onTag,
					),
				]
			: []),
		...(allTags && tags.length > 0 ? [{ label: "Take off a tag", items: tags.map((tag) => ({ label: tag, onSelect: () => onUntag(tag) })) }] : []),
		...(onSelect ? [{ label: "Select", onSelect }] : []),
		...(selectAll ? [selectAll] : []),
		{ label: "Copy link", onSelect: onCopyLink },
		{ label: "Copy name", onSelect: onCopyName },
		...(onSource ? [{ label: "Source and licence", onSelect: onSource }] : []),
	];
}

interface PickedSlidesMenu {
	count: number;
	// The tags any of them have, with how many - see tagsOnSlides.
	on: readonly { tag: string; count: number }[];
	allTags: readonly string[];
	// Null when the one that was right-clicked is open already.
	onOpen: (() => void) | null;
	selectAll: MenuItem;
	onUnselectAll: () => void;
	onTag: (tag: string) => void;
	onUntag: (tag: string) => void;
}

// One of several picked slides. Tagging does all of them.
function pickedSlidesMenuItems({ count, on, allTags, onOpen, selectAll, onUnselectAll, onTag, onUntag }: PickedSlidesMenu): MenuItem[] {
	const onAll = on.filter((tag) => tag.count === count).map(({ tag }) => tag);
	return [
		addTagItem(
			`Add tag to ${slidesText(count)}`,
			allTags.filter((tag) => !onAll.includes(tag)),
			onTag,
		),
		...(on.length > 0
			? [
					{
						label: `Take a tag off ${slidesText(count)}`,
						items: on.map(({ tag, count: having }) => ({ label: `${tag} (${having.toLocaleString("en-GB")})`, onSelect: () => onUntag(tag) })),
					},
				]
			: []),
		selectAll,
		{ label: "Unselect all", onSelect: onUnselectAll },
		...(onOpen ? [{ label: "Open", onSelect: onOpen }] : []),
	];
}

// The count in the picked bar.
function pickedCountMenuItems(picked: number, selectAll: MenuItem, onUnselectAll: () => void): MenuItem[] {
	return [selectAll, { label: "Unselect all", disabled: picked === 0, onSelect: onUnselectAll }];
}

interface TagMenu {
	tag: string;
	// It's the only filter on already.
	isOnlyFilter: boolean;
	onShow: () => void;
	// Null where tags can't be changed.
	onUntag: (() => void) | null;
	// Null with messages off.
	onSend: (() => void) | null;
	// Null where there's no tag list, as when it's docked.
	onManage: (() => void) | null;
}

// A tag on a slide's card.
function tagMenuItems({ tag, isOnlyFilter, onShow, onUntag, onSend, onManage }: TagMenu): MenuItem[] {
	return [
		{ label: `Show slides with ${tag}`, disabled: isOnlyFilter, onSelect: onShow },
		...(onUntag ? [{ label: "Take off this slide", onSelect: onUntag }] : []),
		...(onSend ? [{ label: "Send", onSelect: onSend }] : []),
		...(onManage ? [{ label: "Manage tags", onSelect: onManage }] : []),
	];
}

interface TagRowMenu {
	// How many of its slides are on this tile server.
	here: number;
	onSelectSlides: () => void;
	onRename: () => void;
	// Null with messages off.
	onSend: (() => void) | null;
	onDelete: () => void;
}

// A tag in the tag list, for its more button too.
function tagRowMenuItems({ here, onSelectSlides, onRename, onSend, onDelete }: TagRowMenu): MenuItem[] {
	return [
		{ label: "Select its slides", disabled: here === 0 || here > MAX_SLIDES_AT_ONCE, onSelect: onSelectSlides },
		{ label: "Rename", onSelect: onRename },
		...(onSend ? [{ label: "Send", onSelect: onSend }] : []),
		{ label: "Delete", danger: true, onSelect: onDelete },
	];
}

// A change in the tag history. Only the tags that are still there can be shown.
function historyMenuItems(change: Pick<SlideTagChange, "tags">, allTags: readonly string[], onShow: (tag: string) => void, onCopy: () => void): MenuItem[] {
	const still = change.tags.filter((tag) => allTags.includes(tag));
	const show = (tag: string, label: string): MenuItem => ({ label, onSelect: () => onShow(tag) });
	return [
		...(still.length === 1 ? [show(still[0], `Show slides with ${still[0]}`)] : []),
		...(still.length > 1 ? [{ label: "Show slides with a tag", items: still.map((tag) => show(tag, tag)) }] : []),
		{ label: "Copy text", onSelect: onCopy },
	];
}

export { historyMenuItems, pickedCountMenuItems, pickedSlidesMenuItems, selectAllItem, slideMenuItems, tagMenuItems, tagRowMenuItems };
export type { PickedSlidesMenu, SlideMenu, TagMenu, TagRowMenu };
