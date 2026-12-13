import type { ShapeTool } from "../annotation/Tools";

// Turns the hand's pen into pointer events on the map's viewport, so the
// viewer's Draw interactions take it like any other pen. Events go on the
// viewport and bubble: OpenLayers listens for pointerdown there and, during a
// drag, for pointermove and pointerup on the document.
//
// How a pinch becomes events depends on the tool:
// - drag (freehand, or no tool, which pans): pinch is pointerdown, moving
//   drags, letting go is pointerup.
// - press-release (line, arrow, rectangle, circle): these are click-to-start,
//   click-to-finish in OpenLayers, and a drag would pan the map instead. So
//   pinching is a click where it starts and letting go a click where it ends -
//   pinch, move, let go. A pinch shorter than MIN_PRESS_MS is only the first
//   click, so a quick tap then another tap works too, and two quick clicks
//   never land close enough together to read as a double click (zoom).
// - click (polygon): each pinch is one click, letting go does nothing. Pinch
//   on the first point to close it.

type PenMode = "drag" | "press-release" | "click";

const PEN_POINTER_ID = 7001;
const MIN_PRESS_MS = 300;

function penMode(tool: ShapeTool | null): PenMode {
	if (tool === null || tool === "freehand") return "drag";
	if (tool === "polygon") return "click";
	return "press-release";
}

type PenEventType = "pointerdown" | "pointermove" | "pointerup";

function createPenBridge(viewport: HTMLElement) {
	let penDown = false;
	let pressed = false;
	let downAt = 0;
	let last = { x: 0, y: 0 };

	const send = (type: PenEventType, x: number, y: number) => {
		viewport.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				composed: true,
				pointerId: PEN_POINTER_ID,
				pointerType: "pen",
				isPrimary: true,
				clientX: x,
				clientY: y,
				button: type === "pointermove" ? -1 : 0,
				buttons: type === "pointerup" || (type === "pointermove" && !pressed) ? 0 : 1,
				pressure: pressed || type === "pointerdown" ? 0.5 : 0,
			}),
		);
	};
	const click = (x: number, y: number) => {
		send("pointerdown", x, y);
		send("pointerup", x, y);
	};

	return {
		// x, y in client pixels. t in milliseconds.
		update(x: number, y: number, down: boolean, mode: PenMode, t: number) {
			last = { x, y };
			send("pointermove", x, y);
			if (down && !penDown) {
				downAt = t;
				if (mode === "drag") {
					pressed = true;
					send("pointerdown", x, y);
				} else {
					click(x, y);
				}
			} else if (!down && penDown) {
				if (pressed) {
					pressed = false;
					send("pointerup", x, y);
				} else if (mode === "press-release" && t - downAt >= MIN_PRESS_MS) {
					click(x, y);
				}
			}
			penDown = down;
		},
		// Lets go of anything held, e.g. when the hand is lost or tracking stops.
		lift() {
			if (pressed) send("pointerup", last.x, last.y);
			pressed = false;
			penDown = false;
		},
	};
}

export { createPenBridge, penMode, PEN_POINTER_ID, MIN_PRESS_MS };
export type { PenMode };
