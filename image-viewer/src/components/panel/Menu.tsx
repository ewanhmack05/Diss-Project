import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { computePopupPosition, type Rect, type Size } from "../colour-picker/popupPosition";
import Icon from "../../icons/Icon";
import chevronLeftSvg from "../../icons/chevron-left.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import { openedItems, opensPage, type MenuItem } from "./menuItems";
import { censorText } from "../../textFilter";

// annotation-store's limit on a group's name, and on a tag.
const MAX_TYPED = 64;

interface MenuProps {
	label: string;
	items: MenuItem[];
	// What it opens beside, from how big it turned out.
	anchor: (size: Size) => Rect;
	// Gets the focus back once it closes.
	opener: HTMLElement | null;
	// A press on the opener is the opener's to deal with, like the more button.
	openerToggles?: boolean;
	// The opener is a box being typed in - it keeps the focus, as leaving it could
	// save or close it. Up or down goes into the menu.
	keepsFocus?: boolean;
	fontSize?: string;
	onClose: () => void;
}

// An open menu, from a more button or a right-click. Arrow keys move through
// it, and Escape, scrolling or a press anywhere else closes it.
function Menu({ label, items, anchor, opener, openerToggles, keepsFocus, fontSize, onClose }: MenuProps) {
	const box = useRef<HTMLDivElement>(null);
	const [path, setPath] = useState<string[]>([]);
	const opened = openedItems(items, path);
	const page = opened.at(-1);
	const listed = page?.items ?? items;

	// Set here rather than as a style prop, as it depends on the size it comes out.
	useLayoutEffect(() => {
		const menu = box.current!;
		const size = { width: menu.offsetWidth, height: menu.offsetHeight };
		const { top, left } = computePopupPosition(anchor(size), size, { width: window.innerWidth, height: window.innerHeight });
		menu.style.top = `${top}px`;
		menu.style.left = `${left}px`;
	}, [anchor, opened.length, listed.length]);

	useLayoutEffect(() => {
		if (keepsFocus) return;
		// Past the back button, if there's something to pick.
		const focusable = box.current!.querySelectorAll<HTMLElement>("input, .pn-menu-list button:not(:disabled)");
		(focusable[0] ?? box.current!).focus({ preventScroll: true });
	}, [opened.length, keepsFocus]);

	const close = useCallback(() => {
		opener?.focus({ preventScroll: true });
		onClose();
	}, [opener, onClose]);

	// Capture, so a key here doesn't also clear what's picked or cancel a
	// drawing on the map.
	useEffect(() => {
		const outside = (event: Event) => {
			const target = event.target as Node;
			// The menu of a box in this one is on top of it, not outside it.
			if (!keepsFocus && target instanceof Element && target.closest("[data-text-menu]")) return false;
			return !box.current?.contains(target) && !(openerToggles && opener?.contains(target));
		};
		const onPress = (event: Event) => {
			if (outside(event)) onClose();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				close();
				return;
			}
			const active = document.activeElement;
			if (keepsFocus && active === opener) {
				if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return onClose();
				event.preventDefault();
				event.stopPropagation();
				box.current?.querySelector("button")?.focus();
				return;
			}
			if (active instanceof HTMLInputElement || !box.current?.contains(active)) return;
			const buttons = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
			const at = buttons.indexOf(active as HTMLElement);
			const moves: Record<string, () => void> = {
				ArrowDown: () => buttons[(at + 1) % buttons.length]?.focus(),
				ArrowUp: () => buttons.at(at <= 0 ? -1 : at - 1)?.focus(),
				Home: () => buttons[0]?.focus(),
				End: () => buttons.at(-1)?.focus(),
				ArrowLeft: () => setPath((current) => current.slice(0, -1)),
				ArrowRight: () => active?.hasAttribute("data-opens") && (active as HTMLElement).click(),
				Tab: close,
			};
			const move = moves[event.key];
			if (!move) return;
			event.preventDefault();
			event.stopPropagation();
			move();
		};
		window.addEventListener("pointerdown", onPress, true);
		window.addEventListener("wheel", onPress, true);
		window.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("resize", onClose);
		window.addEventListener("blur", onClose);
		return () => {
			window.removeEventListener("pointerdown", onPress, true);
			window.removeEventListener("wheel", onPress, true);
			window.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("resize", onClose);
			window.removeEventListener("blur", onClose);
		};
	}, [opener, openerToggles, keepsFocus, onClose, close]);

	const back = page && (
		<button type="button" className="pn-menu-back" onClick={() => setPath(path.slice(0, opened.length - 1))}>
			<Icon svg={chevronLeftSvg} size={12} />
			{censorText(page.label)}
		</button>
	);

	return (
		<div
			ref={box}
			className="pn-menu themed-scroll"
			style={{ fontSize }}
			tabIndex={-1}
			data-text-menu={keepsFocus || undefined}
			onMouseDown={keepsFocus ? (event) => event.preventDefault() : undefined}
			// React passes these up to what it was opened from otherwise, and a tag's
			// inside a card that opens on a click.
			onClick={(event) => event.stopPropagation()}
			onContextMenu={(event) => {
				event.stopPropagation();
				event.preventDefault();
			}}
		>
			{back}
			{page?.ask ? (
				<AskForm
					{...page.ask}
					onSave={(text) => {
						close();
						page.ask!.onSave(text);
					}}
				/>
			) : (
				<ul className="pn-menu-list" role="menu" aria-label={censorText(page?.label ?? label)}>
					{listed.map((item, i) => (
						<li key={i} role="none">
							<button
								type="button"
								role="menuitem"
								className={item.danger ? "danger" : undefined}
								disabled={item.disabled}
								aria-haspopup={opensPage(item) ? (item.ask ? "dialog" : "menu") : undefined}
								data-opens={opensPage(item) || undefined}
								onClick={() => {
									if (opensPage(item)) return setPath([...opened.map((o) => o.label), item.label]);
									close();
									item.onSelect?.();
								}}
							>
								<span className="pn-menu-label">{censorText(item.label)}</span>
								{opensPage(item) && <Icon svg={chevronRightSvg} size={12} />}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

function AskForm({ label, submit, valid, onSave }: NonNullable<MenuItem["ask"]>) {
	const [typed, setTyped] = useState("");
	const text = typed.trim();
	const ok = text !== "" && (valid?.(text) ?? true);
	const save = (event: FormEvent) => {
		event.preventDefault();
		if (ok) onSave(text);
	};
	return (
		<form className="pn-menu-ask" onSubmit={save}>
			<input
				className="pn-field"
				aria-label={label}
				placeholder={label}
				value={typed}
				maxLength={MAX_TYPED}
				onChange={(e) => setTyped(e.target.value)}
			/>
			<button type="submit" className="pn-btn pn-btn-primary" disabled={!ok}>
				{submit}
			</button>
		</form>
	);
}

export default Menu;
