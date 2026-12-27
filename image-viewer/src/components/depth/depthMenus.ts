import { defaultSettings, type Marking, type VolumeSettings } from "../../context/SliceContext";
import { sliceMenuItems } from "../annotation/annotationMenus";
import type { MenuItem } from "../panel/menuItems";
import { rangeFromInputs } from "./markers";
import { sliceLabel } from "./slices";

// A press that moves further than this is a drag.
const CLICK_SLOP_PX = 5;

interface Press {
	button: number;
	// The furthest it got from where it started, in pixels.
	moved: number;
	// The browser asked for a menu during it, like Ctrl+click on a Mac or a long press.
	asked: boolean;
}

// What letting go of a press on the block does. A right-drag moves the block,
// so its menu has to wait until then.
function pressDoes({ button, moved, asked }: Press): "click" | "menu" | null {
	if (moved > CLICK_SLOP_PX) return null;
	if (button === 2 || asked) return "menu";
	return button === 0 ? "click" : null;
}

// How the block's drawn, and changing it - see useBlock.
interface Block {
	settings: VolumeSettings;
	count: number;
	// Someone's presenting.
	locked: boolean;
	onChange: (change: Partial<VolumeSettings>) => void;
	// The same for anything with the cut in it, which breaks away from Follow.
	onCut: (change: Partial<VolumeSettings>) => void;
	onResetView: () => void;
}

const goToItem = (slice: number, current: number, onShow: (slice: number) => void): MenuItem => ({
	label: `Go to slice ${slice + 1}`,
	disabled: slice === current,
	onSelect: () => onShow(slice),
});

interface SliceMenu {
	current: number;
	count: number;
	onShow: (slice: number) => void;
	copy: (text: string, what: string) => void;
}

// The slice number, its slider and the marks. Slices count from 0, and from 1 in words.
function sliceItems({ current, count, onShow, copy }: SliceMenu): MenuItem[] {
	const typed = (text: string) => rangeFromInputs(text, text, count);
	return [
		{
			label: "Go to slice…",
			ask: { label: `Slice, 1 to ${count}`, submit: "Go", valid: (text) => typed(text) !== null, onSave: (text) => onShow(typed(text)!.sliceFrom) },
		},
		{ label: "First slice", disabled: current === 0, onSelect: () => onShow(0) },
		{ label: "Last slice", disabled: current === count - 1, onSelect: () => onShow(count - 1) },
		{ label: "Copy slice number", onSelect: () => copy(sliceLabel(current, count), "the slice number") },
	];
}

function drawAllItem({ settings, count, onChange }: Block): MenuItem {
	return {
		label: `Draw all ${count} slices`,
		disabled: settings.firstSlice === 0 && settings.lastSlice === count - 1,
		onSelect: () => onChange({ firstSlice: 0, lastSlice: count - 1 }),
	};
}

// Slices drawn, from the slice showing or the one pointed at.
function rangeItems(block: Block, slice: number): MenuItem[] {
	const { firstSlice, lastSlice } = block.settings;
	return [
		drawAllItem(block),
		...sliceMenuItems({ sliceFrom: firstSlice, sliceTo: lastSlice }, slice, ({ sliceFrom, sliceTo }) =>
			block.onChange({ firstSlice: sliceFrom!, lastSlice: sliceTo! }),
		),
	];
}

// Puts some of the settings back, greyed out when they already are.
function resetItem(label: string, { settings, count }: Block, keys: (keyof VolumeSettings)[], onReset: (change: Partial<VolumeSettings>) => void): MenuItem {
	const defaults = defaultSettings(count);
	return {
		label,
		disabled: keys.every((key) => settings[key] === defaults[key]),
		onSelect: () => onReset(Object.fromEntries(keys.map((key) => [key, defaults[key]]))),
	};
}

const resetBlockItem = (block: Block) => resetItem("Reset block settings", block, Object.keys(block.settings) as (keyof VolumeSettings)[], block.onCut);
const whereItems = (block: Block) => [resetItem("Reset to 50%", block, ["cutPosition"], block.onCut)];
const opacityItems = (block: Block) => [resetItem("Reset to 100%", block, ["opacity"], block.onChange)];
const stretchItems = (block: Block) => [resetItem("Reset to x1", block, ["stretch", "trueDepth"], block.onChange)];
const gapItems = (block: Block) => [resetItem("Reset to none", block, ["spacing"], block.onChange)];

// In the panel's more button as well.
function blockViewItems({ settings, locked, onChange, onResetView }: Block): MenuItem[] {
	return [
		{ label: "Reset view", disabled: locked, onSelect: onResetView },
		{ label: settings.guides ? "Hide outline and grid" : "Show outline and grid", disabled: locked, onSelect: () => onChange({ guides: !settings.guides }) },
	];
}

interface TissueMenu {
	block: Block;
	// The one pointed at.
	slice: number;
	current: number;
	onShow: (slice: number) => void;
	// Null for people who can only look.
	onMark: (() => void) | null;
	// Null for anyone but a host with others there.
	onPoint: (() => void) | null;
}

function tissueItems({ block, slice, current, onShow, onMark, onPoint }: TissueMenu): MenuItem[] {
	return [
		goToItem(slice, current, onShow),
		...(onMark ? [{ label: "Mark a box from here", onSelect: onMark }] : []),
		...(onPoint ? [{ label: "Point everyone here", onSelect: onPoint }] : []),
		{ label: "Slices drawn", items: rangeItems(block, slice) },
		{ label: "Reset view", onSelect: block.onResetView },
	];
}

// The space round the block.
function spaceItems(block: Block, onFlat: () => void): MenuItem[] {
	return [{ label: "Back to 2D", onSelect: onFlat }, ...blockViewItems(block), drawAllItem(block), resetBlockItem(block)];
}

// Anywhere in the 3D view while a box is being placed.
function placingItems({ stage }: NonNullable<Marking>, onMarking: (marking: Marking) => void): MenuItem[] {
	return [
		{ label: "Start the box again", disabled: stage === "first", onSelect: () => onMarking({ stage: "first" }) },
		{ label: "Cancel the box", onSelect: () => onMarking(null) },
	];
}

interface NameMenu {
	name: string;
	// The one they're on, if it's known.
	slice: number | null | undefined;
	current: number;
	onShow: (slice: number) => void;
	// Null for anyone but the host.
	onAsk: (() => void) | null;
}

// Someone's name in the 3D view.
function nameItems({ name, slice, current, onShow, onAsk }: NameMenu): MenuItem[] {
	return [
		...(typeof slice === "number" ? [goToItem(slice, current, onShow)] : []),
		...(onAsk ? [{ label: `Ask ${name} to look here`, onSelect: onAsk }] : []),
	];
}

export {
	blockViewItems,
	CLICK_SLOP_PX,
	gapItems,
	nameItems,
	opacityItems,
	placingItems,
	pressDoes,
	rangeItems,
	resetBlockItem,
	sliceItems,
	spaceItems,
	stretchItems,
	tissueItems,
	whereItems,
};
export type { Block, Press };
