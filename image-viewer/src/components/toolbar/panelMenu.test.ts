import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { DEFAULT_SLOTS } from "../shortcut-wheel/wheelConfig";
import type { DockSide } from "./dock";
import { panelMenuItems, toolMenuItems } from "./panelMenu";

const labels = (items: MenuItem[] = []) => items.map((item) => item.label);
const dockedAt = (side: DockSide | null) => ({ sideOf: () => side, dock: vi.fn(), float: vi.fn() });
const tool = (change: Partial<Parameters<typeof toolMenuItems>[0]>) =>
	toolMenuItems({ tool: "messages", open: false, docking: dockedAt(null), slots: DEFAULT_SLOTS, onRaise: vi.fn(), onSetSlot: vi.fn(), ...change });

describe("panelMenuItems", () => {
	it("docks a floating panel on any side", () => {
		const docking = dockedAt(null);
		const menu = panelMenuItems({ tool: "ruler", docking, onCloseOthers: vi.fn() });
		expect(labels(menu)).toEqual(["Dock", "Close other panels"]);
		expect(labels(menu[0].items)).toEqual(["Left", "Right", "Top", "Bottom"]);
		menu[0].items![1].onSelect!();
		expect(docking.dock).toHaveBeenCalledWith("ruler", "right");
	});

	it("floats a docked one, or moves it to another side", () => {
		const docking = dockedAt("left");
		const menu = panelMenuItems({ tool: "ruler", docking, onCloseOthers: null });
		expect(labels(menu)).toEqual(["Float", "Move to"]);
		expect(labels(menu[1].items)).toEqual(["Right", "Top", "Bottom"]);
		menu[0].onSelect!();
		expect(docking.float).toHaveBeenCalledWith("ruler");
	});
});

describe("toolMenuItems", () => {
	it("leaves out opening and closing, as a click does those", () => {
		expect(labels(tool({}))).toEqual(["Open docked", "Put on the wheel"]);
		expect(labels(tool({ open: true }))).toEqual(["Bring to front", "Dock", "Put on the wheel"]);
	});

	it("offers every side to a closed panel, wherever it was docked before", () => {
		expect(labels(tool({ docking: dockedAt("left") })[0].items)).toEqual(["Left", "Right", "Top", "Bottom"]);
	});

	it("says what's in each slot of the wheel, and fills the one picked", () => {
		const onSetSlot = vi.fn();
		const slots = DEFAULT_SLOTS.map((slot, i) => (i === 1 ? null : slot));
		const places = tool({ slots, onSetSlot })[1].items!;
		expect(places).toHaveLength(8);
		expect(labels(places).slice(0, 2)).toEqual(["Top (Freehand)", "Top right (empty)"]);
		places[1].onSelect!();
		expect(onSetSlot).toHaveBeenCalledWith(1, { kind: "panel", tool: "messages" });
	});

	it("takes it out of every slot it's in", () => {
		const onSetSlot = vi.fn();
		const slots = DEFAULT_SLOTS.map((slot, i) => (i === 0 ? { kind: "panel" as const, tool: "ruler" as const } : slot));
		const menu = tool({ tool: "ruler", slots, onSetSlot });
		expect(labels(menu)).toEqual(["Open docked", "Take off the wheel"]);
		menu[1].onSelect!();
		expect(onSetSlot.mock.calls).toEqual([
			[0, null],
			[3, null],
		]);
	});
});
