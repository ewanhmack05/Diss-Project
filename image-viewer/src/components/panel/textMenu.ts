import type { MenuItem } from "./menuItems";

// Boxes you type in. Sliders, tick boxes, colours and dropdowns are inputs
// too, but there's no text in them to cut or paste. Nor in one with
// data-own-menu, which only shows something to copy.
const NOT_TYPED = ["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"];
const TYPING_BOX = `input${NOT_TYPED.map((type) => `:not([type=${type}])`).join("")}:not([data-own-menu]), textarea`;

interface TextMenu {
	// Some of its text is highlighted.
	selected: boolean;
	empty: boolean;
	// Can be read and copied, but not changed.
	readOnly: boolean;
	onCut: () => void;
	onCopy: () => void;
	onPaste: () => void;
	onSelectAll: () => void;
}

function textMenuItems({ selected, empty, readOnly, onCut, onCopy, onPaste, onSelectAll }: TextMenu): MenuItem[] {
	return [
		...(selected && !readOnly ? [{ label: "Cut", onSelect: onCut }] : []),
		...(selected ? [{ label: "Copy", onSelect: onCopy }] : []),
		...(readOnly ? [] : [{ label: "Paste", onSelect: onPaste }]),
		...(empty ? [] : [{ label: "Select all", onSelect: onSelectAll }]),
	];
}

interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

const isWithin = (boxes: Iterable<Box>, x: number, y: number) => [...boxes].some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);

export { isWithin, textMenuItems, TYPING_BOX };
