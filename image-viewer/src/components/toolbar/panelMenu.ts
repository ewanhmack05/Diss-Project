import type { ToolId } from "../../context/ToolbarContext";
import type { MenuItem } from "../panel/menuItems";
import { shortcutLabel, SLOT_POSITIONS, type WheelShortcut, type WheelSlots } from "../shortcut-wheel/wheelConfig";
import { DOCK_SIDES, type DockSide } from "./dock";

interface PanelDocking {
	// Where it is, or was when it was closed.
	sideOf: (tool: ToolId) => DockSide | null;
	// Both open it too, in front.
	dock: (tool: ToolId, side: DockSide) => void;
	float: (tool: ToolId) => void;
}

const capitalised = (text: string) => text[0].toUpperCase() + text.slice(1);

function dockItems(tool: ToolId, open: boolean, { sideOf, dock, float }: PanelDocking): MenuItem[] {
	const side = open ? sideOf(tool) : null;
	const sides = DOCK_SIDES.filter((other) => other !== side).map((to) => ({ label: capitalised(to), onSelect: () => dock(tool, to) }));
	if (side) {
		return [
			{ label: "Float", onSelect: () => float(tool) },
			{ label: "Move to", items: sides },
		];
	}
	return [{ label: open ? "Dock" : "Open docked", items: sides }];
}

interface PanelMenu {
	tool: ToolId;
	docking: PanelDocking;
	// Null when it's the only one open.
	onCloseOthers: (() => void) | null;
}

// A panel's title bar.
function panelMenuItems({ tool, docking, onCloseOthers }: PanelMenu): MenuItem[] {
	return [...dockItems(tool, true, docking), ...(onCloseOthers ? [{ label: "Close other panels", onSelect: onCloseOthers }] : [])];
}

interface ToolMenu {
	tool: ToolId;
	open: boolean;
	docking: PanelDocking;
	slots: WheelSlots;
	onRaise: () => void;
	onSetSlot: (slot: number, shortcut: WheelShortcut | null) => void;
}

// A toolbar button. Opening and closing is what a click does, so neither's here.
function toolMenuItems({ tool, open, docking, slots, onRaise, onSetSlot }: ToolMenu): MenuItem[] {
	const on = slots.flatMap((slot, i) => (slot?.kind === "panel" && slot.tool === tool ? [i] : []));
	return [
		...(open ? [{ label: "Bring to front", onSelect: onRaise }] : []),
		...dockItems(tool, open, docking),
		on.length > 0
			? { label: "Take off the wheel", onSelect: () => on.forEach((slot) => onSetSlot(slot, null)) }
			: {
					label: "Put on the wheel",
					items: slots.map((slot, i) => ({
						label: `${capitalised(SLOT_POSITIONS[i])} (${slot ? shortcutLabel(slot) : "empty"})`,
						onSelect: () => onSetSlot(i, { kind: "panel", tool }),
					})),
				},
	];
}

export { panelMenuItems, toolMenuItems };
export type { PanelDocking };
