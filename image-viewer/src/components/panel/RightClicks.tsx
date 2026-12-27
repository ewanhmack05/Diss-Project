import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useToastContext } from "../../context/ToastContext";
import type { Rect } from "../colour-picker/popupPosition";
import Menu from "./Menu";
import type { MenuItem } from "./menuItems";
import { pointerAnchor } from "./RightClickMenu";
import { isWithin, textMenuItems, TYPING_BOX } from "./textMenu";

type TypingBox = HTMLInputElement | HTMLTextAreaElement;

interface OpenText {
	label: string;
	items: MenuItem[];
	anchor: () => Rect;
	box: TypingBox | null;
	fontSize: string;
}

function isOnHighlighted(event: MouseEvent): boolean {
	const selection = window.getSelection();
	if (!selection || selection.isCollapsed || !selection.containsNode(event.target as Node, true)) return false;
	return isWithin(selection.getRangeAt(0).getClientRects(), event.clientX, event.clientY);
}

// Right-clicks everywhere: Copy on highlighted text and the usual four in a box
// you type in, ahead of whatever menu is under them. Where nothing opens, the
// browser's own is held back. Shift+right-click still gets it. One per page.
function RightClicks() {
	const [open, setOpen] = useState<OpenText | null>(null);
	const close = useCallback(() => setOpen(null), []);
	const { addToast } = useToastContext();

	useEffect(() => {
		const boxItems = (box: TypingBox) => {
			// A number box doesn't say what's highlighted in it, so go by the page.
			const selected = box.selectionStart === null ? !!window.getSelection()?.toString() : box.selectionStart !== box.selectionEnd;
			// execCommand goes through the box as typing does, so its undo and React both notice.
			const paste = () =>
				Promise.resolve(navigator.clipboard?.readText())
					.then((text) => {
						if (text === undefined) throw new Error("No clipboard");
						box.focus();
						document.execCommand("insertText", false, text);
					})
					.catch(() => addToast("The browser didn't allow pasting from here - use Ctrl+V", "error"));
			return textMenuItems({
				selected,
				empty: box.value === "",
				readOnly: box.readOnly,
				onCut: () => document.execCommand("cut"),
				onCopy: () => document.execCommand("copy"),
				onPaste: () => void paste(),
				onSelectAll: () => box.select(),
			});
		};

		// Capture, so these win over the menu of whatever they're in.
		const onText = (event: MouseEvent) => {
			setOpen(null);
			if (event.shiftKey || !(event.target instanceof Element)) return;
			const box = event.target.closest<TypingBox>(TYPING_BOX);
			if (!box && !isOnHighlighted(event)) return;
			event.preventDefault();
			event.stopPropagation();
			if (box?.disabled) return;
			box?.focus({ preventScroll: true });
			const items = box ? boxItems(box) : [{ label: "Copy", onSelect: () => document.execCommand("copy") }];
			if (items.length === 0) return;
			const at = box ?? event.target;
			setOpen({ label: box ? "Text options" : "Highlighted text", items, anchor: pointerAnchor(event, at), box, fontSize: getComputedStyle(at).fontSize });
		};
		// Last of all, so anything with a menu has already said so.
		const holdBack = (event: MouseEvent) => {
			if (!event.shiftKey) event.preventDefault();
		};
		window.addEventListener("contextmenu", onText, true);
		window.addEventListener("contextmenu", holdBack);
		return () => {
			window.removeEventListener("contextmenu", onText, true);
			window.removeEventListener("contextmenu", holdBack);
		};
	}, [addToast]);

	if (!open) return null;
	return createPortal(
		<Menu label={open.label} items={open.items} anchor={open.anchor} opener={open.box} keepsFocus={!!open.box} fontSize={open.fontSize} onClose={close} />,
		document.body,
	);
}

export default RightClicks;
