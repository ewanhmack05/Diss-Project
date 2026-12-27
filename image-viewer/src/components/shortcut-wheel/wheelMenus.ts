import type { MenuItem } from "../panel/menuItems";
import { DEFAULT_SLOTS, SHORTCUT_GROUPS, shortcutId, shortcutLabel, SLOT_POSITIONS, type WheelShortcut, type WheelSlots } from "./wheelConfig";

interface SlotMenu {
	slots: WheelSlots;
	slot: number;
	onSet: (slot: number, shortcut: WheelShortcut | null) => void;
	onSwap: (slot: number, other: number) => void;
}

const nameOf = (shortcut: WheelShortcut | null) => (shortcut ? shortcutLabel(shortcut) : "Empty");
const isSame = (a: WheelShortcut | null, b: WheelShortcut | null) => (a && shortcutId(a)) === (b && shortcutId(b));

// A slot in the list, where the dropdown changes and empties it.
function rowItems({ slots, slot, onSet, onSwap }: SlotMenu): MenuItem[] {
	const byDefault = DEFAULT_SLOTS[slot];
	return [
		{
			label: "Swap with",
			items: slots.flatMap((other, i) =>
				i === slot ? [] : [{ label: `${i + 1} ${SLOT_POSITIONS[i]}: ${nameOf(other)}`, disabled: isSame(other, slots[slot]), onSelect: () => onSwap(slot, i) }],
			),
		},
		{ label: `Back to default (${nameOf(byDefault)})`, disabled: isSame(slots[slot], byDefault), onSelect: () => onSet(slot, byDefault) },
	];
}

// A slot in the picture.
function wedgeItems(menu: SlotMenu): MenuItem[] {
	const { slots, slot, onSet } = menu;
	return [
		{
			label: "Change to",
			items: SHORTCUT_GROUPS.map(({ label, shortcuts }) => ({
				label,
				items: shortcuts
					.filter((shortcut) => !isSame(shortcut, slots[slot]))
					.map((shortcut) => ({ label: shortcutLabel(shortcut), onSelect: () => onSet(slot, shortcut) })),
			})),
		},
		...rowItems(menu),
		...(slots[slot] ? [{ label: "Empty this slot", onSelect: () => onSet(slot, null) }] : []),
	];
}

export { rowItems, wedgeItems };
