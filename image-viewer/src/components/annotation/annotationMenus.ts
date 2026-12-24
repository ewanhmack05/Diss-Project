import type { SliceRange } from "../../interfaces/Annotation";
import { isOnlyShown, type Chip } from "../collections/map/layers";
import type { MenuItem } from "../panel/menuItems";
import type { annotationFacts } from "./annotationFacts";
import { NamedColours, type LineStyleName, type ShapeTool } from "./Tools";

const plural = (n: number) => `${n} ${n === 1 ? "annotation" : "annotations"}`;

interface AnnotationMenu {
	canEdit: boolean;
	// Its edit form, which changes its colour itself.
	inForm: boolean;
	// A cell count has the clicks on the map.
	counting: boolean;
	// See groupMenuItems.
	groupItems: MenuItem[];
	onEdit: () => void;
	onRecolour: (colour: string) => void;
	onDraw: () => void;
	onHistory: () => void;
	// Null with messages off.
	onSend: (() => void) | null;
	onDelete: () => void;
}

// A saved annotation - its row, or the foot of its edit form.
function annotationMenuItems(menu: AnnotationMenu): MenuItem[] {
	const { canEdit, inForm, counting, groupItems, onEdit, onRecolour, onDraw, onHistory, onSend, onDelete } = menu;
	const shared = [{ label: "History", onSelect: onHistory }, ...(onSend ? [{ label: "Send", onSelect: onSend }] : [])];
	if (!canEdit) return shared;
	return [
		...(inForm
			? []
			: [
					{ label: "Edit", onSelect: onEdit },
					{ label: "Recolour", items: NamedColours.map(({ name, colour }) => ({ label: name, onSelect: () => onRecolour(colour) })) },
				]),
		{ label: "Draw another like this", disabled: counting, onSelect: onDraw },
		...groupItems,
		...shared,
		{ label: inForm ? "Delete annotation" : "Delete", danger: true, onSelect: onDelete },
	];
}

interface DrawnLike {
	shape: ShapeTool;
	colour: string;
	lineThickness: number;
	lineStyle: LineStyleName;
}

interface DrawActions {
	setActiveTool: (shape: ShapeTool) => void;
	setColour: (colour: string) => void;
	setLineThickness: (thickness: number) => void;
	setLineStyle: (style: LineStyleName) => void;
	// To the Draw tab, as its own button goes - see AnnotationsPanel.
	openDraw: () => void;
}

// The Draw tab with its shape, colour and line. Not its label, notes or group.
function drawLike({ shape, colour, lineThickness, lineStyle }: DrawnLike, actions: DrawActions): void {
	actions.setColour(colour);
	actions.setLineThickness(lineThickness);
	actions.setLineStyle(lineStyle);
	// Before the tab opens, as it starts on Line otherwise.
	actions.setActiveTool(shape);
	actions.openDraw();
}

interface FoundMenu {
	viewing: boolean;
	onView: () => void;
	onShow: () => void;
}

// One found while adding to a group, to check it's the right one.
function foundMenuItems({ viewing, onView, onShow }: FoundMenu): MenuItem[] {
	return [
		{ label: viewing ? "Stop viewing" : "View on map", onSelect: onView },
		{ label: "Show in Saved", onSelect: onShow },
	];
}

interface MemberMenu extends FoundMenu {
	onEdit: () => void;
	groupItems: MenuItem[];
	onDelete: () => void;
}

// One inside an open group on the Groups tab. Taking it out is the cross
// beside it, so only the first of groupMenuItems.
function memberMenuItems({ onEdit, groupItems, onDelete, ...found }: MemberMenu): MenuItem[] {
	return [
		...foundMenuItems(found),
		{ label: "Edit", onSelect: onEdit },
		...groupItems.slice(0, 1),
		{ label: "Delete", danger: true, onSelect: onDelete },
	];
}

// Only this group on the map, or the rest back on. row is the On the map tab's
// groups. Nothing when there are no others to hide, or it's Ungrouped with
// nothing in it.
function onlyOnMapItems(row: Chip[], hidden: ReadonlySet<string>, key: string, name: string, onToggle: () => void): MenuItem[] {
	if (row.length < 2 || !row.some((chip) => chip.key === key)) return [];
	return [{ label: isOnlyShown(row, hidden, key) ? "Show the rest again" : `Only ${name} on the map`, onSelect: onToggle }];
}

interface GroupHeadingMenu {
	// Null for Ungrouped, and on the Groups tab, which has Notes and more.
	onOpen: (() => void) | null;
	// Null for people who can't pick.
	onPick: (() => void) | null;
	// How many of it are on the map.
	shown: number;
	// See onlyOnMapItems.
	only: MenuItem[];
	// See foldMenuItems.
	fold?: MenuItem[];
	// Null for Ungrouped, and with messages off.
	onSend: (() => void) | null;
	nothingToSend?: boolean;
}

// A group's heading in the Saved list, and most of its menu on the Groups tab.
function groupHeadingItems({ onOpen, onPick, shown, only, fold = [], onSend, nothingToSend = false }: GroupHeadingMenu): MenuItem[] {
	return [
		...(onOpen ? [{ label: "Open group", onSelect: onOpen }] : []),
		...(onPick ? [{ label: "Pick these", disabled: shown === 0, onSelect: onPick }] : []),
		...only,
		...fold,
		...(onSend ? [{ label: "Send", disabled: nothingToSend, onSelect: onSend }] : []),
	];
}

interface GroupPageMenu {
	editable: boolean;
	only: MenuItem[];
	count: number;
	onDeleteAnnotations: () => void;
	onDeleteGroup: () => void;
}

// A group's own page.
function groupPageItems({ editable, only, count, onDeleteAnnotations, onDeleteGroup }: GroupPageMenu): MenuItem[] {
	if (!editable) return only;
	return [
		...only,
		{ label: `Delete its ${plural(count)}`, danger: true, disabled: count === 0, onSelect: onDeleteAnnotations },
		{ label: "Delete the group, keep its annotations", danger: true, onSelect: onDeleteGroup },
	];
}

interface PickedMenu {
	count: number;
	inAGroup: number;
	// Null with messages off.
	onSend: (() => void) | null;
	onUngroup: () => void;
	// Null on the Groups tab, which has a Clear button.
	onClear: (() => void) | null;
	onDelete: () => void;
}

// Everything picked, together.
function pickedMenuItems({ count, inAGroup, onSend, onUngroup, onClear, onDelete }: PickedMenu): MenuItem[] {
	return [
		...(onSend ? [{ label: `Send ${plural(count)}`, onSelect: onSend }] : []),
		...(inAGroup > 0 ? [{ label: `Take ${inAGroup === count ? "them" : inAGroup} out of their groups`, onSelect: onUngroup }] : []),
		...(onClear ? [{ label: "Clear picks", onSelect: onClear }] : []),
		{ label: `Delete ${plural(count)}`, danger: true, onSelect: onDelete },
	];
}

type Copy = (text: string, what: string) => void;

// An open row's details. term is the line pointed at, or null for between them.
function detailsMenuItems(name: string, facts: ReturnType<typeof annotationFacts>, term: string | null, copy: Copy): MenuItem[] {
	const line = facts.find(([known]) => known === term);
	const lineText = ([known, value]: [string, string]) => `${known}: ${value}`;
	return [
		...(line
			? [
					line[0] === "Notes"
						? { label: "Copy notes", onSelect: () => copy(line[1], "the notes") }
						: { label: "Copy this line", onSelect: () => copy(lineText(line), "the line") },
				]
			: []),
		{ label: "Copy all details", onSelect: () => copy([name, ...facts.map(lineText)].join("\n"), "the details") },
	];
}

// An annotation's own colour, in its edit form.
function colourMenuItems(colour: string, onDraw: () => void, copy: Copy): MenuItem[] {
	return [
		{ label: "Draw in this colour", onSelect: onDraw },
		{ label: "Copy colour code", onSelect: () => copy(colour.toUpperCase(), "the colour code") },
	];
}

// Its slices, from the one showing. Both from 0, and said from 1.
function sliceMenuItems({ sliceFrom, sliceTo }: SliceRange, current: number, onMove: (range: SliceRange) => void): MenuItem[] {
	const slice = `slice ${current + 1}`;
	const only = { label: `Only ${slice}`, onSelect: () => onMove({ sliceFrom: current, sliceTo: current }) };
	if (sliceFrom === null || sliceTo === null) return [only];
	return [
		{ label: `Start at ${slice}`, disabled: current > sliceTo, onSelect: () => onMove({ sliceFrom: current, sliceTo }) },
		{ label: `End at ${slice}`, disabled: current < sliceFrom, onSelect: () => onMove({ sliceFrom, sliceTo: current }) },
		only,
	];
}

export {
	annotationMenuItems,
	colourMenuItems,
	detailsMenuItems,
	drawLike,
	foundMenuItems,
	groupHeadingItems,
	groupPageItems,
	memberMenuItems,
	onlyOnMapItems,
	pickedMenuItems,
	plural,
	sliceMenuItems,
};
export type { AnnotationMenu, GroupHeadingMenu, PickedMenu };
