import type { MenuItem } from "../panel/menuItems";

interface PersonMenu {
	// Null with messages off.
	onMessage: (() => void) | null;
	// Their box on the map. Null for someone who isn't here.
	box: { on: boolean; hiddenForAll: boolean; onToggle: () => void } | null;
}

// Someone else's name.
function personMenuItems({ onMessage, box }: PersonMenu): MenuItem[] {
	return [
		...(onMessage ? [{ label: "Message", onSelect: onMessage }] : []),
		...(box
			? [{ label: `${box.on && !box.hiddenForAll ? "Hide" : "Show"} where they're looking`, disabled: box.hiddenForAll, onSelect: box.onToggle }]
			: []),
	];
}

export { personMenuItems };
