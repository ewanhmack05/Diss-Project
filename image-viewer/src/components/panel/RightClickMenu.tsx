import { useCallback, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Rect } from "../colour-picker/popupPosition";
import Menu from "./Menu";
import type { MenuItem } from "./menuItems";

// computePopupPosition leaves 8px, which is a lot from a pointer.
const CLOSER_PX = 6;
const RIGHT_BUTTON = 2;
const TYPING = "input:not([type=checkbox]), textarea, select";

interface OpenAt {
	anchor: () => Rect;
	opener: HTMLElement | null;
	fontSize: string;
}

// A right-click (or the context menu key) on something in a panel opens its
// menu. Shift+right-click, and one in a box you type in, gets the browser's
// own. Put onContextMenu on the thing and popup anywhere beside it.
function useRightClickMenu(label: string, items: MenuItem[] | undefined) {
	const [at, setAt] = useState<OpenAt | null>(null);
	const close = useCallback(() => setAt(null), []);

	const onContextMenu = (event: MouseEvent<HTMLElement>) => {
		const target = event.target as Element;
		if (!items?.length || event.shiftKey || target.closest(TYPING)) return;
		event.preventDefault();
		const row = event.currentTarget;
		const rect = row.getBoundingClientRect();
		const { clientX, clientY } = event;
		const pointed = event.button === RIGHT_BUTTON;
		setAt({
			// From the keyboard there's no pointer to open at.
			anchor: () =>
				pointed
					? { top: clientY + CLOSER_PX, bottom: clientY - CLOSER_PX, left: clientX }
					: { top: rect.top + CLOSER_PX, bottom: rect.bottom - CLOSER_PX, left: rect.left },
			opener: target.closest("button") ?? row.querySelector("button"),
			// It goes on the page, where the panel's text size doesn't reach.
			fontSize: getComputedStyle(row).fontSize,
		});
	};

	const popup =
		at &&
		items &&
		items.length > 0 &&
		createPortal(<Menu label={label} items={items} anchor={at.anchor} opener={at.opener} fontSize={at.fontSize} onClose={close} />, document.body);

	return { onContextMenu, popup, isOpen: !!popup };
}

interface RowProps {
	label: string;
	items?: MenuItem[];
	className: string;
	children: ReactNode;
}

// A row with a right-click menu - the same one as its more button.
function RightClickRow({ label, items, className, children }: RowProps) {
	const { onContextMenu, popup, isOpen } = useRightClickMenu(label, items);
	return (
		<div className={`${className}${isOpen ? " menu-open" : ""}`} onContextMenu={onContextMenu}>
			{children}
			{popup}
		</div>
	);
}

export { RightClickRow, useRightClickMenu };
