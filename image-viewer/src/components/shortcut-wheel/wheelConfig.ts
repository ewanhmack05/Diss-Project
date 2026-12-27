import { ShapeOrder, ShapeTools, type ShapeTool } from "../annotation/Tools";
import { TOOL_NAMES, type ToolId } from "../../context/ToolbarContext";

// What each of the wheel's 8 slots does. Slot 0 is at the top, then clockwise.
// Nothing in here knows where it's set from, so the settings can move to
// another tab without touching it.

type WheelShortcut = { kind: "shape"; shape: ShapeTool } | { kind: "panel"; tool: ToolId };
type WheelSlots = (WheelShortcut | null)[];

const WHEEL_SLOT_COUNT = 8;

// Where each slot sits.
const SLOT_POSITIONS = ["top", "top right", "right", "bottom right", "bottom", "bottom left", "left", "top left"];

const PANEL_ORDER: ToolId[] = ["annotations", "gallery", "realtime", "collections", "messages", "cellcount", "ruler", "rotate", "adjustments", "depth", "user"];

const DEFAULT_SLOTS: WheelSlots = [
	{ kind: "shape", shape: "freehand" },
	{ kind: "shape", shape: "polygon" },
	{ kind: "shape", shape: "rectangle" },
	{ kind: "panel", tool: "ruler" },
	{ kind: "panel", tool: "annotations" },
	{ kind: "panel", tool: "gallery" },
	{ kind: "panel", tool: "rotate" },
	{ kind: "panel", tool: "adjustments" },
];

// Every shortcut a slot can hold, as the settings list them.
const SHORTCUT_GROUPS: { label: string; shortcuts: WheelShortcut[] }[] = [
	{ label: "Draw", shortcuts: ShapeOrder.map((shape) => ({ kind: "shape", shape })) },
	{ label: "Open", shortcuts: PANEL_ORDER.map((tool) => ({ kind: "panel", tool })) },
];
const ALL_SHORTCUTS = SHORTCUT_GROUPS.flatMap((group) => group.shortcuts);

// As stored and as a <select> value: "shape:line", "panel:gallery".
function shortcutId(shortcut: WheelShortcut): string {
	return shortcut.kind === "shape" ? `shape:${shortcut.shape}` : `panel:${shortcut.tool}`;
}

function shortcutFromId(id: unknown): WheelShortcut | null {
	return ALL_SHORTCUTS.find((shortcut) => shortcutId(shortcut) === id) ?? null;
}

function shortcutLabel(shortcut: WheelShortcut): string {
	return shortcut.kind === "shape" ? ShapeTools[shortcut.shape].label : TOOL_NAMES[shortcut.tool];
}

function swapSlots(slots: WheelSlots, a: number, b: number): WheelSlots {
	return slots.map((slot, i) => (i === a ? slots[b] : i === b ? slots[a] : slot));
}

// The preference's name in annotation-store, and the start of the browser copy's key.
const WHEEL_PREFERENCE = "shortcut-wheel";

// Anything missing or not understood (an old version, a shortcut since taken
// away) falls back to the default for the whole wheel, or empty for one slot.
function slotsFromValue(value: unknown): WheelSlots {
	if (!Array.isArray(value)) return [...DEFAULT_SLOTS];
	return Array.from({ length: WHEEL_SLOT_COUNT }, (_, i) => shortcutFromId(value[i]));
}

function parseSlots(raw: string | null): WheelSlots {
	if (raw === null) return [...DEFAULT_SLOTS];
	try {
		return slotsFromValue(JSON.parse(raw));
	} catch {
		return [...DEFAULT_SLOTS];
	}
}

// As sent to annotation-store: ["shape:polygon", "panel:gallery", null, ...].
function slotIds(slots: WheelSlots): (string | null)[] {
	return slots.slice(0, WHEEL_SLOT_COUNT).map((slot) => (slot ? shortcutId(slot) : null));
}

function serialiseSlots(slots: WheelSlots): string {
	return JSON.stringify(slotIds(slots));
}

function wheelKey(userId: string): string {
	return `${WHEEL_PREFERENCE}:${userId}`;
}

// Set while a change is only in this browser - annotation-store couldn't be
// reached, or it hasn't been sent yet. The next load sends it rather than
// taking the older one back from the store.
function unsyncedKey(userId: string): string {
	return `${wheelKey(userId)}:unsynced`;
}

// The browser's own copy - what shows straight away, before annotation-store
// answers, and all a guest has.
function loadSlots(storage: Pick<Storage, "getItem"> | undefined, userId: string): WheelSlots {
	return parseSlots(readSaved(storage, userId));
}

function readSaved(storage: Pick<Storage, "getItem"> | undefined, userId: string): string | null {
	try {
		return storage?.getItem(wheelKey(userId)) ?? null;
	} catch {
		return null;
	}
}

// slots null takes the copy away, back to the defaults.
function saveSlots(storage: Pick<Storage, "setItem" | "removeItem"> | undefined, userId: string, slots: WheelSlots | null): void {
	try {
		if (slots) storage?.setItem(wheelKey(userId), serialiseSlots(slots));
		else storage?.removeItem(wheelKey(userId));
	} catch {
		// Just not kept past a reload.
	}
}

function isUnsynced(storage: Pick<Storage, "getItem"> | undefined, userId: string): boolean {
	try {
		return storage?.getItem(unsyncedKey(userId)) === "1";
	} catch {
		return false;
	}
}

function markUnsynced(storage: Pick<Storage, "setItem" | "removeItem"> | undefined, userId: string, unsynced: boolean): void {
	try {
		if (unsynced) storage?.setItem(unsyncedKey(userId), "1");
		else storage?.removeItem(unsyncedKey(userId));
	} catch {
		// Then the store's copy wins next time.
	}
}

type LoadAction = "take" | "push" | "clear";

// What to do once annotation-store has said what it has (null for nothing).
// push: this browser changed it while the store couldn't be reached, so
// it's newer - send it up. clear: same, but it went back to the defaults.
// take: otherwise the store's right - show it and copy it here. Nothing
// there means it was reset, perhaps in another browser, so this browser's
// old copy goes too.
function afterLoad(stored: unknown, localRaw: string | null, unsynced: boolean): { slots: WheelSlots; action: LoadAction } {
	if (unsynced) return localRaw === null ? { slots: [...DEFAULT_SLOTS], action: "clear" } : { slots: parseSlots(localRaw), action: "push" };
	return { slots: stored === null || stored === undefined ? [...DEFAULT_SLOTS] : slotsFromValue(stored), action: "take" };
}

export {
	WHEEL_SLOT_COUNT,
	SLOT_POSITIONS,
	DEFAULT_SLOTS,
	SHORTCUT_GROUPS,
	ALL_SHORTCUTS,
	shortcutId,
	shortcutFromId,
	shortcutLabel,
	swapSlots,
	WHEEL_PREFERENCE,
	slotsFromValue,
	parseSlots,
	slotIds,
	serialiseSlots,
	wheelKey,
	readSaved,
	loadSlots,
	saveSlots,
	isUnsynced,
	markUnsynced,
	afterLoad,
};
export type { WheelShortcut, WheelSlots, LoadAction };
