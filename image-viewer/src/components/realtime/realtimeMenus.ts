import type { MenuItem } from "../panel/menuItems";
import type { NavigationMode } from "./realtime";
import { HOURS, type SessionInviteState } from "./useSessionInvite";

type Copy = (text: string, what: string) => void;

const stopItem = ({ busy, stop }: Pick<SessionInviteState, "busy" | "stop">): MenuItem => ({
	label: "Stop this link",
	danger: true,
	disabled: busy,
	onSelect: stop,
});

// The working link on the Session tab. Copying and remaking it are buttons there.
function inviteItems({ role, hours, busy, change, stop }: Pick<SessionInviteState, "role" | "hours" | "busy" | "change" | "stop">): MenuItem[] {
	return [
		role === "viewer"
			? { label: "Let people edit", disabled: busy, onSelect: () => change("editor", hours) }
			: { label: "Make it view only", disabled: busy, onSelect: () => change("viewer", hours) },
		{
			label: "Change when it expires",
			disabled: busy,
			items: HOURS.map((option) => ({ label: option.label.replace("in", "In"), onSelect: () => change(role, option.hours) })),
		},
		stopItem({ busy, stop }),
	];
}

// The same link on the Settings tab, which has the choices inviteItems does.
function inviteSettingsItems({ busy, make, stop }: Pick<SessionInviteState, "busy" | "make" | "stop">, link: string, code: string, copy: Copy): MenuItem[] {
	return [
		{ label: "Copy invite link", onSelect: () => copy(link, "the invite link") },
		{ label: "Copy invite code", onSelect: () => copy(code, "the invite code") },
		{ label: "Make a new link", disabled: busy, onSelect: make },
		stopItem({ busy, stop }),
	];
}

// A count going on. onOpen is null for people who can only look, as their Cell
// Count tab doesn't have it, and cells is null for a comparison.
function countLineItems(onOpen: (() => void) | null, cells: number | null, copy: Copy): MenuItem[] {
	return [
		...(onOpen ? [{ label: "Open Cell Count", onSelect: onOpen }] : []),
		...(cells === null ? [] : [{ label: "Copy the number of cells", onSelect: () => copy(String(cells), "the number of cells") }]),
	];
}

// "+N more" over the slide.
function everyoneItems(hiddenForAll: boolean, onShowAll: (on: boolean) => void): MenuItem[] {
	return [
		{ label: "Show all", disabled: hiddenForAll, onSelect: () => onShowAll(true) },
		{ label: "Hide all", disabled: hiddenForAll, onSelect: () => onShowAll(false) },
	];
}

// The host's own chip while they lead.
function leadingItems(mode: Exclude<NavigationMode, "free">, onMode: (mode: NavigationMode) => void): MenuItem[] {
	return [
		{ label: "Let everyone move freely", onSelect: () => onMode("free") },
		mode === "follow" ? { label: "Switch to Present", onSelect: () => onMode("present") } : { label: "Switch to Follow me", onSelect: () => onMode("follow") },
	];
}

export { countLineItems, everyoneItems, inviteItems, inviteSettingsItems, leadingItems };
