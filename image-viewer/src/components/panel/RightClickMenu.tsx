import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Rect } from "../colour-picker/popupPosition";
import Menu from "./Menu";
import type { MenuItem } from "./menuItems";

// computePopupPosition leaves 8px, which is a lot from a pointer.
const CLOSER_PX = 6;
const RIGHT_BUTTON = 2;

// Where a menu opens for a right-click. From the keyboard there's no pointer to
// open at, so it goes by what it was on.
function pointerAnchor(event: { button: number; clientX: number; clientY: number }, on: Element): () => Rect {
	const { button, clientX, clientY } = event;
	const { top, bottom, left } = on.getBoundingClientRect();
	return () =>
		button === RIGHT_BUTTON
			? { top: clientY + CLOSER_PX, bottom: clientY - CLOSER_PX, left: clientX }
			: { top: top + CLOSER_PX, bottom: bottom - CLOSER_PX, left };
}

interface OpenAt {
	target: Element;
	anchor: () => Rect;
	opener: HTMLElement | null;
	fontSize: string;
}

// A right-click (or the context menu key) on something in a panel opens its
// menu. The innermost thing with one wins. Shift+right-click gets the browser's
// own, and boxes you type in and highlighted text have theirs (see
// RightClicks.tsx). Put onContextMenu on the thing and popup anywhere beside
// it. items can be worked out from what was pointed at.
function useRightClickMenu(label: string, given: MenuItem[] | undefined | ((target: Element) => MenuItem[])) {
	const [at, setAt] = useState<OpenAt | null>(null);
	const close = useCallback(() => setAt(null), []);
	const itemsFor = (target: Element) => (typeof given === "function" ? given(target) : given);
	const items = at && itemsFor(at.target);

	const onContextMenu = (event: MouseEvent<Element> | globalThis.MouseEvent) => {
		const target = event.target as Element;
		if (event.shiftKey || event.defaultPrevented || !itemsFor(target)?.length) return;
		event.preventDefault();
		const row = event.currentTarget as Element;
		setAt({
			target,
			anchor: pointerAnchor(event, row),
			opener: target.closest<HTMLElement>("button, a, input, select, [tabindex]") ?? row.querySelector("button"),
			// It goes on the page, where the panel's text size doesn't reach. The
			// panel's rather than the row's, as a tag or a chip is smaller.
			fontSize: getComputedStyle(row.closest(".draggable-panel, .saved-filter-popup, .ol-overviewmap, .volume-view") ?? row).fontSize,
		});
	};

	const popup =
		at &&
		items &&
		items.length > 0 &&
		createPortal(<Menu label={label} items={items} anchor={at.anchor} opener={at.opener} fontSize={at.fontSize} onClose={close} />, document.body);

	return { onContextMenu, popup, isOpen: !!popup };
}

// The same for something React didn't make, like the overview. Gives back the popup.
function useRightClickMenuOn(element: HTMLElement | null, label: string, given: MenuItem[] | undefined) {
	const { onContextMenu, popup } = useRightClickMenu(label, given);
	// Every render, as the items can be different.
	useEffect(() => {
		element?.addEventListener("contextmenu", onContextMenu);
		return () => element?.removeEventListener("contextmenu", onContextMenu);
	});
	return popup;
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

export { pointerAnchor, RightClickRow, useRightClickMenu, useRightClickMenuOn };
