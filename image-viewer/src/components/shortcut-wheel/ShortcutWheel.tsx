import { createRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useToolbarContext } from "../../context/ToolbarContext";
import { useDrawContext } from "../../context/DrawContext";
import { useCellCountDrawContext } from "../../context/CellCountDrawContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useAuthContext } from "../../context/AuthContext";
import { useSliceContext } from "../../context/SliceContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useToastContext } from "../../context/ToastContext";
import { isTypingTarget } from "../../typing";
import { DEFAULT_TOOLS, type ToolName } from "../toolbar/Toolbar";
import { useShortcutWheelContext } from "./ShortcutWheelContext";
import { blockedReason, runShortcut, type WheelState } from "./runShortcut";
import { WHEEL_SLOT_COUNT } from "./wheelConfig";
import { placeWheel, slotAt } from "./wheelGeometry";
import WheelFace, { HUB_RADIUS, WHEEL_RADIUS } from "./WheelFace";

interface OpenWheel {
	x: number;
	y: number;
	// Opened by a right press that's still down: letting go on a wedge runs it.
	holding: boolean;
	keyboard: boolean;
}

const MAP_SELECTOR = ".map-node";
// On the map, but not the slide.
const CORNER_SELECTOR = ".ol-overviewmap, .ol-scalebar";

function inMap(target: EventTarget | null): boolean {
	return target instanceof Element && !!target.closest(MAP_SELECTOR) && !target.closest(CORNER_SELECTOR);
}

// Right-click on the map opens a ring of 8 shortcuts around the pointer. Hold
// and let go on one, or click and then click one. Escape, a click off it or
// the hub closes it. Shift+right-click still gets the browser's own menu.
// From the keyboard, the menu key or Shift+F10 opens it over the map's middle
// while nothing else has focus. See docs/shortcut-wheel.md.
function ShortcutWheel({ tools = DEFAULT_TOOLS }: { tools?: ToolName[] }) {
	const { slots } = useShortcutWheelContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	const { setActiveTool } = useDrawContext();
	const { counting } = useCellCountDrawContext();
	const { canEdit } = useCollectionContext();
	const { user } = useAuthContext();
	const { volume } = useSliceContext();
	const { setSelectedAnnotationId, setViewedAnnotationId } = useAnnotationStoreContext();
	const { addToast } = useToastContext();

	const [open, setOpenState] = useState<OpenWheel | null>(null);
	const [active, setActive] = useState<number | null>(null);
	// The window listeners read this, so they don't have to come and go with it.
	const openRef = useRef<OpenWheel | null>(null);
	const faceRef = useRef<HTMLDivElement>(null);
	const returnFocus = useRef<HTMLElement | null>(null);
	const buttonRefs = useRef(Array.from({ length: WHEEL_SLOT_COUNT }, () => createRef<HTMLButtonElement>())).current;

	const setOpen = useCallback((next: OpenWheel | null) => {
		openRef.current = next;
		setOpenState(next);
	}, []);

	const openAt = useCallback(
		(x: number, y: number, holding: boolean, keyboard: boolean) => {
			if (!openRef.current) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			const placed = placeWheel(x, y, WHEEL_RADIUS, window.innerWidth, window.innerHeight);
			setActive(keyboard ? 0 : null);
			setOpen({ ...placed, holding, keyboard });
		},
		[setOpen],
	);

	const close = useCallback(() => {
		setOpen(null);
		setActive(null);
		const back = returnFocus.current;
		returnFocus.current = null;
		if (back && back.isConnected && faceRef.current?.contains(document.activeElement)) back.focus();
	}, [setOpen]);

	const state: WheelState = { tools, guest: !!user.guest, volume: !!volume, canEdit, counting };
	const blocked = slots.map((slot) => (slot ? blockedReason(slot, state) : null));

	const choose = (slot: number) => {
		const shortcut = slots[slot];
		close();
		if (!shortcut) return;
		const result = runShortcut(shortcut, state, {
			raiseTool,
			setPanelTab,
			setActiveTool,
			leaveSaved: () => {
				setSelectedAnnotationId(null);
				setViewedAnnotationId(null);
			},
		});
		if (!result.ran) addToast(result.reason, "info");
	};

	useEffect(() => {
		// Capture, so OpenLayers never sees the right press - its Draw takes any
		// button, so a right-click used to add a point to a polygon or lasso.
		const onDown = (event: globalThis.PointerEvent) => {
			if (event.button !== 2 || event.shiftKey || openRef.current || !inMap(event.target)) return;
			event.preventDefault();
			event.stopPropagation();
			openAt(event.clientX, event.clientY, true, false);
		};
		const onContextMenu = (event: globalThis.MouseEvent) => {
			if (openRef.current) {
				event.preventDefault();
				return;
			}
			if (event.shiftKey || !inMap(event.target)) return;
			// A long press on a touch screen ends up here without a pointer press first.
			event.preventDefault();
			openAt(event.clientX, event.clientY, false, false);
		};
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (openRef.current) return;
			if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
			const target = event.target;
			if (isTypingTarget(target) || !(target === document.body || inMap(target))) return;
			const map = document.querySelector(MAP_SELECTOR)?.getBoundingClientRect();
			if (!map) return;
			event.preventDefault();
			openAt(map.left + map.width / 2, map.top + map.height / 2, false, true);
		};
		const onResize = () => {
			if (openRef.current) close();
		};
		window.addEventListener("pointerdown", onDown, true);
		window.addEventListener("contextmenu", onContextMenu, true);
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("resize", onResize);
		window.addEventListener("blur", onResize);
		return () => {
			window.removeEventListener("pointerdown", onDown, true);
			window.removeEventListener("contextmenu", onContextMenu, true);
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("resize", onResize);
			window.removeEventListener("blur", onResize);
		};
	}, [openAt, close]);

	// Focus goes into the wheel, so the keys work straight away.
	useLayoutEffect(() => {
		if (!open) return;
		if (open.keyboard) buttonRefs[0].current?.focus();
		else faceRef.current?.focus({ preventScroll: true });
		// Only on opening, not on every move.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open?.x, open?.y, open?.keyboard]);

	if (!open) return null;

	const offset = (event: { clientX: number; clientY: number }) => ({ dx: event.clientX - open.x, dy: event.clientY - open.y });

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const { dx, dy } = offset(event);
		setActive(slotAt(dx, dy, HUB_RADIUS, WHEEL_SLOT_COUNT));
	};

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 2) return;
		// Another right press moves it there.
		event.preventDefault();
		openAt(event.clientX, event.clientY, true, false);
	};

	const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 2 || !open.holding) return;
		const { dx, dy } = offset(event);
		const slot = slotAt(dx, dy, HUB_RADIUS, WHEEL_SLOT_COUNT);
		// Let go without moving off the hub - it stays open for a click.
		if (slot === null) setOpen({ ...open, holding: false });
		else choose(slot);
	};

	const onClick = (event: MouseEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		const { dx, dy } = offset(event);
		const slot = Math.hypot(dx, dy) > WHEEL_RADIUS ? null : slotAt(dx, dy, HUB_RADIUS, WHEEL_SLOT_COUNT);
		if (slot === null) close();
		else choose(slot);
	};

	const focusSlot = (slot: number) => {
		setActive(slot);
		buttonRefs[slot].current?.focus();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const last = WHEEL_SLOT_COUNT - 1;
		const digit = Number(event.key);
		if (event.key === "Escape" || event.key === "Tab") {
			event.preventDefault();
			close();
		} else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
			event.preventDefault();
			focusSlot(active === null ? 0 : (active + 1) % WHEEL_SLOT_COUNT);
		} else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
			event.preventDefault();
			focusSlot(active === null ? last : (active + last) % WHEEL_SLOT_COUNT);
		} else if (event.key === "Home") {
			event.preventDefault();
			focusSlot(0);
		} else if (event.key === "End") {
			event.preventDefault();
			focusSlot(last);
		} else if (Number.isInteger(digit) && digit >= 1 && digit <= WHEEL_SLOT_COUNT) {
			event.preventDefault();
			choose(digit - 1);
		}
	};

	return (
		<div
			className="shortcut-wheel"
			onPointerMove={onPointerMove}
			onPointerDown={onPointerDown}
			onPointerUp={onPointerUp}
			onClick={onClick}
			onContextMenu={(event) => event.preventDefault()}
		>
			<div
				ref={faceRef}
				className="shortcut-wheel-menu"
				role="menu"
				aria-label="Shortcut wheel"
				tabIndex={-1}
				style={{ left: open.x - WHEEL_RADIUS, top: open.y - WHEEL_RADIUS, width: 2 * WHEEL_RADIUS, height: 2 * WHEEL_RADIUS }}
				onKeyDown={onKeyDown}
			>
				<WheelFace
					slots={slots}
					active={active}
					blocked={blocked}
					buttons={{ refs: buttonRefs, onChoose: choose, onFocusSlot: setActive, describedBy: "shortcut-wheel-help" }}
				/>
				<span id="shortcut-wheel-help" className="shortcut-wheel-help">
					Arrow keys to move round, Enter or 1 to 8 to pick, Escape to close.
				</span>
			</div>
		</div>
	);
}

export default ShortcutWheel;
