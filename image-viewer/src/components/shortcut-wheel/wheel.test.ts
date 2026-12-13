import { describe, expect, it, vi } from "vitest";
import { angleOf, placeWheel, slotAt, slotPoint, wedgePath } from "./wheelGeometry";
import {
	ALL_SHORTCUTS,
	DEFAULT_SLOTS,
	WHEEL_SLOT_COUNT,
	afterLoad,
	isUnsynced,
	loadSlots,
	markUnsynced,
	parseSlots,
	readSaved,
	saveSlots,
	serialiseSlots,
	slotIds,
	slotsFromValue,
	shortcutFromId,
	shortcutId,
	shortcutLabel,
	wheelKey,
	type WheelSlots,
} from "./wheelConfig";
import { blockedReason, panelAvailable, runShortcut, type WheelState } from "./runShortcut";

describe("angleOf", () => {
	it("is 0 straight up and goes clockwise", () => {
		expect(angleOf(0, -10)).toBe(0);
		expect(angleOf(10, 0)).toBe(90);
		expect(angleOf(0, 10)).toBe(180);
		expect(angleOf(-10, 0)).toBe(270);
	});
});

describe("slotAt", () => {
	it("puts slot 0 at the top and counts round clockwise", () => {
		expect(slotAt(0, -100, 30)).toBe(0);
		expect(slotAt(70, -70, 30)).toBe(1);
		expect(slotAt(100, 0, 30)).toBe(2);
		expect(slotAt(70, 70, 30)).toBe(3);
		expect(slotAt(0, 100, 30)).toBe(4);
		expect(slotAt(-70, 70, 30)).toBe(5);
		expect(slotAt(-100, 0, 30)).toBe(6);
		expect(slotAt(-70, -70, 30)).toBe(7);
	});

	it("splits wedges half way between directions", () => {
		const at = (degrees: number) => {
			const r = (degrees * Math.PI) / 180;
			return slotAt(Math.sin(r) * 100, -Math.cos(r) * 100, 30);
		};
		expect(at(22)).toBe(0);
		expect(at(23)).toBe(1);
		expect(at(-22)).toBe(0);
		expect(at(-23)).toBe(7);
		expect(at(337.6)).toBe(0);
		expect(at(202)).toBe(4);
		expect(at(203)).toBe(5);
	});

	it("picks nothing inside the hub", () => {
		expect(slotAt(0, 0, 30)).toBeNull();
		expect(slotAt(20, 20, 30)).toBeNull();
		expect(slotAt(0, -30, 30)).toBe(0);
	});

	it("still counts past the rim", () => {
		expect(slotAt(1000, 0, 30)).toBe(2);
	});

	it("matches the middle of each wedge", () => {
		for (let slot = 0; slot < 8; slot++) {
			const { x, y } = slotPoint(slot, 80);
			expect(slotAt(x, y, 30)).toBe(slot);
		}
	});
});

describe("wedgePath", () => {
	it("starts and ends on the inner edge", () => {
		const path = wedgePath(0, 40, 120);
		expect(path.startsWith("M ")).toBe(true);
		expect(path.endsWith("Z")).toBe(true);
		expect(path).toContain("A 120 120 0 0 1");
		expect(path).toContain("A 40 40 0 0 0");
	});
});

describe("placeWheel", () => {
	it("leaves a point well inside alone", () => {
		expect(placeWheel(500, 400, 120, 1000, 800)).toEqual({ x: 500, y: 400 });
	});

	it("moves it in from each edge", () => {
		expect(placeWheel(5, 5, 120, 1000, 800)).toEqual({ x: 128, y: 128 });
		expect(placeWheel(995, 795, 120, 1000, 800)).toEqual({ x: 872, y: 672 });
	});

	it("centres it on a screen too small for it", () => {
		expect(placeWheel(10, 10, 120, 200, 800)).toEqual({ x: 100, y: 128 });
	});
});

describe("wheel config", () => {
	it("has 8 default slots", () => {
		expect(DEFAULT_SLOTS).toHaveLength(WHEEL_SLOT_COUNT);
		expect(DEFAULT_SLOTS.every((slot) => slot !== null)).toBe(true);
	});

	it("gives every shortcut its own id that reads back", () => {
		const ids = ALL_SHORTCUTS.map(shortcutId);
		expect(new Set(ids).size).toBe(ids.length);
		for (const shortcut of ALL_SHORTCUTS) expect(shortcutFromId(shortcutId(shortcut))).toEqual(shortcut);
	});

	it("labels shortcuts the way the viewer names them", () => {
		expect(shortcutLabel({ kind: "shape", shape: "polygon" })).toBe("Polygon");
		expect(shortcutLabel({ kind: "panel", tool: "realtime" })).toBe("Collaboration");
		expect(shortcutLabel({ kind: "panel", tool: "user" })).toBe("User");
	});

	it("reads back what it saves, empty slots included", () => {
		const slots: WheelSlots = [null, { kind: "panel", tool: "messages" }, null, null, null, null, null, { kind: "shape", shape: "arrow" }];
		expect(parseSlots(serialiseSlots(slots))).toEqual(slots);
	});

	it("falls back to the defaults for nothing saved or junk", () => {
		expect(parseSlots(null)).toEqual(DEFAULT_SLOTS);
		expect(parseSlots("not json")).toEqual(DEFAULT_SLOTS);
		expect(parseSlots('{"a":1}')).toEqual(DEFAULT_SLOTS);
	});

	it("empties a slot it doesn't understand and pads a short list", () => {
		const slots = parseSlots(JSON.stringify(["shape:hexagon", "panel:gallery", 7]));
		expect(slots).toHaveLength(8);
		expect(slots[0]).toBeNull();
		expect(slots[1]).toEqual({ kind: "panel", tool: "gallery" });
		expect(slots.slice(2).every((slot) => slot === null)).toBe(true);
	});

	it("doesn't hand back the defaults array itself", () => {
		expect(parseSlots(null)).not.toBe(DEFAULT_SLOTS);
	});

	it("keeps each person's wheel apart", () => {
		const { store, storage } = memoryStorage();
		const mine: WheelSlots = Array.from({ length: 8 }, () => ({ kind: "panel", tool: "ruler" }) as const);
		saveSlots(storage, "ann", mine);
		expect(store.has(wheelKey("ann"))).toBe(true);
		expect(loadSlots(storage, "ann")).toEqual(mine);
		expect(loadSlots(storage, "bob")).toEqual(DEFAULT_SLOTS);
	});

	it("copes with storage that throws or isn't there", () => {
		const broken = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("full");
			},
			removeItem: () => {
				throw new Error("blocked");
			},
		};
		expect(loadSlots(broken, "ann")).toEqual(DEFAULT_SLOTS);
		expect(() => saveSlots(broken, "ann", DEFAULT_SLOTS)).not.toThrow();
		expect(() => saveSlots(broken, "ann", null)).not.toThrow();
		expect(isUnsynced(broken, "ann")).toBe(false);
		expect(() => markUnsynced(broken, "ann", true)).not.toThrow();
		expect(loadSlots(undefined, "ann")).toEqual(DEFAULT_SLOTS);
	});

	it("takes the browser copy away to go back to the defaults", () => {
		const { storage } = memoryStorage();
		saveSlots(storage, "ann", [null, null, null, null, null, null, null, null]);
		saveSlots(storage, "ann", null);
		expect(readSaved(storage, "ann")).toBeNull();
		expect(loadSlots(storage, "ann")).toEqual(DEFAULT_SLOTS);
	});

	it("marks and unmarks a change the store hasn't had, per person", () => {
		const { storage } = memoryStorage();
		markUnsynced(storage, "ann", true);
		expect(isUnsynced(storage, "ann")).toBe(true);
		expect(isUnsynced(storage, "bob")).toBe(false);
		markUnsynced(storage, "ann", false);
		expect(isUnsynced(storage, "ann")).toBe(false);
	});

	it("sends the store the slots as ids, and reads them back", () => {
		const slots: WheelSlots = [{ kind: "shape", shape: "line" }, null, null, null, null, null, null, { kind: "panel", tool: "depth" }];
		expect(slotIds(slots)).toEqual(["shape:line", null, null, null, null, null, null, "panel:depth"]);
		expect(slotsFromValue(slotIds(slots))).toEqual(slots);
		expect(slotsFromValue({ not: "a list" })).toEqual(DEFAULT_SLOTS);
		expect(slotsFromValue(null)).toEqual(DEFAULT_SLOTS);
	});
});

describe("afterLoad", () => {
	const mine: WheelSlots = [{ kind: "panel", tool: "messages" }, null, null, null, null, null, null, null];
	const theirs = ["panel:gallery"];

	it("takes what the store has", () => {
		expect(afterLoad(theirs, serialiseSlots(mine), false)).toEqual({ slots: slotsFromValue(theirs), action: "take" });
		expect(afterLoad(theirs, null, false).action).toBe("take");
	});

	it("sends this browser's up when it's changed since the store last had it", () => {
		expect(afterLoad(theirs, serialiseSlots(mine), true)).toEqual({ slots: mine, action: "push" });
	});

	it("clears the store when this browser went back to the defaults offline", () => {
		expect(afterLoad(theirs, null, true)).toEqual({ slots: DEFAULT_SLOTS, action: "clear" });
	});

	it("drops an old copy here when the store has nothing - reset in another browser", () => {
		expect(afterLoad(null, serialiseSlots(mine), false)).toEqual({ slots: DEFAULT_SLOTS, action: "take" });
	});

	it("is the defaults with nothing anywhere", () => {
		expect(afterLoad(null, null, false)).toEqual({ slots: DEFAULT_SLOTS, action: "take" });
	});
});

function memoryStorage() {
	const store = new Map<string, string>();
	const storage = {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
	};
	return { store, storage };
}

const state: WheelState = {
	tools: ["fullscreen", "gallery", "annotations", "cellcount", "rotate", "depth", "ruler", "adjustments", "realtime", "collections", "messages"],
	guest: false,
	volume: false,
	canEdit: true,
	counting: false,
};

function actions() {
	return { raiseTool: vi.fn(), setPanelTab: vi.fn(), setActiveTool: vi.fn(), leaveSaved: vi.fn() };
}

describe("runShortcut", () => {
	it("opens a panel and brings it to the top", () => {
		const a = actions();
		expect(runShortcut({ kind: "panel", tool: "gallery" }, state, a)).toEqual({ ran: true });
		expect(a.raiseTool).toHaveBeenCalledWith("gallery");
		expect(a.setActiveTool).not.toHaveBeenCalled();
	});

	it("opens Annotations on Free Form with the shape picked", () => {
		const a = actions();
		expect(runShortcut({ kind: "shape", shape: "circle" }, state, a)).toEqual({ ran: true });
		expect(a.leaveSaved).toHaveBeenCalled();
		expect(a.setPanelTab).toHaveBeenCalledWith("annotations", "free-form");
		expect(a.setActiveTool).toHaveBeenCalledWith("circle");
		expect(a.raiseTool).toHaveBeenCalledWith("annotations");
	});

	it("won't draw without a collection to edit or while counting", () => {
		const a = actions();
		expect(runShortcut({ kind: "shape", shape: "line" }, { ...state, canEdit: false }, a)).toEqual({
			ran: false,
			reason: "Open a collection you can edit to draw.",
		});
		expect(runShortcut({ kind: "shape", shape: "line" }, { ...state, counting: true }, a)).toEqual({
			ran: false,
			reason: "Stop counting to draw an annotation.",
		});
		expect(a.setActiveTool).not.toHaveBeenCalled();
		expect(a.raiseTool).not.toHaveBeenCalled();
	});

	it("still opens panels for someone who can only view", () => {
		const a = actions();
		expect(runShortcut({ kind: "panel", tool: "annotations" }, { ...state, canEdit: false }, a).ran).toBe(true);
	});

	it("follows the toolbar's rules for what's available", () => {
		expect(panelAvailable("gallery", { ...state, guest: true })).toBe(false);
		expect(panelAvailable("realtime", { ...state, guest: true })).toBe(true);
		expect(panelAvailable("depth", state)).toBe(false);
		expect(panelAvailable("depth", { ...state, volume: true })).toBe(true);
		expect(panelAvailable("ruler", { ...state, tools: ["annotations"] })).toBe(false);
		expect(panelAvailable("user", { ...state, tools: [] })).toBe(true);
		expect(panelAvailable("user", { ...state, guest: true })).toBe(true);
		expect(blockedReason({ kind: "panel", tool: "depth" }, state)).toBe("Depth is only for a z-stack.");
		expect(blockedReason({ kind: "panel", tool: "messages" }, { ...state, guest: true })).toBe("Messages isn't available here.");
		expect(blockedReason({ kind: "shape", shape: "line" }, { ...state, tools: ["ruler"] })).toBe("Line isn't available here.");
	});
});
