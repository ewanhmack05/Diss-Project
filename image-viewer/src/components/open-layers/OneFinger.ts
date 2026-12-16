import type MapBrowserEvent from "ol/MapBrowserEvent";
import { shiftKeyOnly } from "ol/events/condition";
import type PointerInteraction from "ol/interaction/Pointer";

// What a finger does with the tool:
// drag - draws while it's down, so two fingers have to mean pan and zoom
// tap - places corners, and a drag still pans
// move - carries something already on the map
type FingerUse = "drag" | "tap" | "move";

const isFingerOrPen = (event: MapBrowserEvent) => ["touch", "pen"].includes((event.originalEvent as PointerEvent).pointerType);

// A finger or pen draws a two-point shape in one drag. A mouse still clicks
// twice, or holds Shift to drag.
function dragDraws(event: MapBrowserEvent): boolean {
	return shiftKeyOnly(event) || isFingerOrPen(event);
}

// OpenLayers' pointer interactions follow whichever finger moved last, so a
// second one makes the shape jump between them. This keeps a tool to one
// finger or pen. A second finger always moves the map instead, however late it
// lands - except while a pen's down, when it's a palm.
function oneFinger<T extends PointerInteraction>(tool: T, use: FingerUse): T {
	const handle = tool.handleEvent.bind(tool);
	// Protected in OpenLayers' types.
	const inner = tool as unknown as { handlingDownUpSequence: boolean; handleUpEvent: (event: MapBrowserEvent) => boolean };

	let owner: number | null = null;
	let penDown = false;
	let pinching = false;

	const drop = (event: MapBrowserEvent) => {
		owner = null;
		inner.handlingDownUpSequence = false;
		// Translate won't pick anything up again until it's been let go.
		if (use === "move") inner.handleUpEvent(event);
		if (use !== "drag") return;
		// Throws away what's drawn so far, in Draw and DragBox alike.
		tool.setActive(false);
		tool.setActive(true);
	};

	const onDown = (event: MapBrowserEvent, id: number, pen: boolean, pointers: PointerEvent[]): boolean => {
		// A palm usually lands before the pen does, so the pen takes over.
		if (pointers.length > 1 && !pen) {
			if (owner !== null && penDown) return false;
			if (owner !== null) drop(event);
			pinching = true;
			return true;
		}
		if (owner !== null) drop(event);
		owner = id;
		penDown = pen;
		pinching = false;
		event.activePointers = pointers.filter((pointer) => pointer.pointerId === id);
		const pass = handle(event);
		if (!inner.handlingDownUpSequence) owner = null;
		// DragPan only starts from the first finger, so it has to see this one to
		// be ready if a second lands.
		return pass || (use !== "tap" && !pen);
	};

	const onUp = (event: MapBrowserEvent, id: number, pointers: PointerEvent[]): boolean => {
		// The map's own interactions always see a finger lift, so none is left
		// thinking it's still down.
		if (id !== owner) {
			event.activePointers = pointers.filter((pointer) => pointer.pointerId !== owner);
			return true;
		}
		event.activePointers = [];
		// The system took the touch away, e.g. it decided it was a palm.
		if (event.originalEvent.type === "pointercancel") drop(event);
		else handle(event);
		owner = null;
		return true;
	};

	tool.handleEvent = (event) => {
		if (!isFingerOrPen(event) || !event.type.startsWith("pointer")) return handle(event);
		const { pointerId, pointerType } = event.originalEvent as PointerEvent;
		const pointers = event.activePointers ?? [];

		if (event.type === "pointerdown") return onDown(event, pointerId, pointerType === "pen", pointers);
		if (pinching) {
			if (event.type === "pointerup" && pointers.length === 0) pinching = false;
			return true;
		}
		if (owner === null) return handle(event);
		if (event.type === "pointerup") return onUp(event, pointerId, pointers);
		if (pointerId !== owner) return false;
		if (event.type !== "pointerdrag") return handle(event);

		event.activePointers = pointers.filter((pointer) => pointer.pointerId === owner);
		return handle(event) && use === "tap";
	};
	return tool;
}

export { dragDraws, oneFinger };
