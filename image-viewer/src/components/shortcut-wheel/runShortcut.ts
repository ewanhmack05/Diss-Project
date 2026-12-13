import type { ShapeTool } from "../annotation/Tools";
import type { ToolId } from "../../context/ToolbarContext";
import type { ToolName } from "../toolbar/Toolbar";
import { shortcutLabel, type WheelShortcut } from "./wheelConfig";

// What the viewer is doing right now, for deciding whether a shortcut can run.
interface WheelState {
	// The toolbar's tools, as the viewer was set up with.
	tools: ToolName[];
	guest: boolean;
	volume: boolean;
	canEdit: boolean;
	counting: boolean;
}

interface WheelActions {
	raiseTool: (id: ToolId) => void;
	setPanelTab: (id: ToolId, tab: string) => void;
	setActiveTool: (tool: ShapeTool | null) => void;
	// What the Free Form tab's own button does on the way in - see AnnotationsPanel.
	leaveSaved: () => void;
}

// Same rules as the toolbar: User is always there, a guest has no
// collections, messages or gallery, and Depth is only for a volume.
function panelAvailable(tool: ToolId, state: WheelState): boolean {
	if (tool === "user") return true;
	if (!state.tools.includes(tool)) return false;
	if (state.guest && (tool === "collections" || tool === "messages" || tool === "gallery")) return false;
	return tool !== "depth" || state.volume;
}

// Why a shortcut can't run right now, or null when it can.
function blockedReason(shortcut: WheelShortcut, state: WheelState): string | null {
	const tool = shortcut.kind === "shape" ? "annotations" : shortcut.tool;
	if (!panelAvailable(tool, state)) {
		return tool === "depth" && state.tools.includes("depth") ? "Depth is only for a z-stack." : `${shortcutLabel(shortcut)} isn't available here.`;
	}
	if (shortcut.kind === "shape") {
		if (!state.canEdit) return "Open a collection you can edit to draw.";
		if (state.counting) return "Stop counting to draw an annotation.";
	}
	return null;
}

// Runs one, or says why it can't. A shape opens Annotations on Free Form with
// that shape picked; anything else opens its panel and brings it to the top.
function runShortcut(shortcut: WheelShortcut, state: WheelState, actions: WheelActions): { ran: true } | { ran: false; reason: string } {
	const reason = blockedReason(shortcut, state);
	if (reason) return { ran: false, reason };
	if (shortcut.kind === "shape") {
		actions.leaveSaved();
		actions.setPanelTab("annotations", "free-form");
		actions.setActiveTool(shortcut.shape);
		actions.raiseTool("annotations");
	} else {
		actions.raiseTool(shortcut.tool);
	}
	return { ran: true };
}

export { panelAvailable, blockedReason, runShortcut };
export type { WheelState, WheelActions };
