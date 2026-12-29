import { TOOL_NAMES, type ToolId } from "../../context/ToolbarContext";
import type { MenuItem } from "../panel/menuItems";

// Panels the host can ask people to open - not the RealTime one.
const ASKABLE_PANELS: ToolId[] = ["annotations", "cellcount", "rotate", "ruler", "adjustments"];

interface PersonMenu {
	// Where they're looking. Null for someone who isn't here.
	view: {
		// Their box is on.
		on: boolean;
		// Everyone's boxes are hidden, in Follow and Present.
		hiddenForAll: boolean;
		// Null where a click on the name does it.
		onToggle: (() => void) | null;
		// Null when there's nobody else's to hide.
		only: { on: boolean; onPick: () => void } | null;
		// Null until they've said where they are.
		onGo: (() => void) | null;
	} | null;
	// Null with messages off, or for a guest.
	onMessage: (() => void) | null;
	// Null for anyone but the host.
	ask: {
		presenting: boolean;
		onLook: () => void;
		onOpen: (panel: ToolId) => void;
		// To make an account. Null for anyone but a guest, and where there's a button.
		onEdit: (() => void) | null;
	} | null;
	// Null for anyone but the host, and for a guest.
	member: { name: string; canEdit: boolean; onRole: (role: "editor" | "viewer") => void; onTakeOut: (stopLink: boolean) => void } | null;
}

// Someone else's name, wherever it is.
function personMenuItems({ view, onMessage, ask, member }: PersonMenu): MenuItem[] {
	const items: MenuItem[] = [];
	if (view) {
		const { on, hiddenForAll, onToggle, only, onGo } = view;
		if (onToggle) items.push({ label: `${on && !hiddenForAll ? "Hide" : "Show"} where they're looking`, disabled: hiddenForAll, onSelect: onToggle });
		if (only) items.push({ label: only.on && !hiddenForAll ? "Show everyone's" : "Only show theirs", disabled: hiddenForAll, onSelect: only.onPick });
		items.push({ label: "Go to where they're looking", disabled: hiddenForAll || !onGo, onSelect: onGo ?? undefined });
	}
	if (onMessage) items.push({ label: "Message", onSelect: onMessage });
	if (ask) {
		items.push({
			label: "Ask them to…",
			items: [
				// They're already there in Present, so they'd never be asked.
				{ label: "Look here", disabled: ask.presenting, onSelect: ask.onLook },
				...ASKABLE_PANELS.map((panel) => ({ label: `Open ${TOOL_NAMES[panel]}`, onSelect: () => ask.onOpen(panel) })),
			],
		});
		if (ask.onEdit) items.push({ label: "Ask to edit", onSelect: ask.onEdit });
	}
	if (member) {
		items.push(
			member.canEdit
				? { label: "Change to view only", onSelect: () => member.onRole("viewer") }
				: { label: "Let them edit", onSelect: () => member.onRole("editor") },
			{
				label: "Take out of the session",
				danger: true,
				items: [
					{ label: `Take out ${member.name} - the link still lets them back in`, danger: true, onSelect: () => member.onTakeOut(false) },
					{ label: `Take out ${member.name} and stop the link`, danger: true, onSelect: () => member.onTakeOut(true) },
				],
			},
		);
	}
	return items;
}

export { ASKABLE_PANELS, personMenuItems };
export type { PersonMenu };
