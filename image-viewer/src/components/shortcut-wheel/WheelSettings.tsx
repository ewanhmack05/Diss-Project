import { useState } from "react";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import { RightClickRow, useRightClickMenu } from "../panel/RightClickMenu";
import { useShortcutWheelContext } from "./ShortcutWheelContext";
import { SHORTCUT_GROUPS, SLOT_POSITIONS, shortcutFromId, shortcutId, shortcutLabel } from "./wheelConfig";
import WheelFace from "./WheelFace";
import { rowItems, wedgeItems } from "./wheelMenus";

// The slot a wedge of the picture is for. The middle and the gaps have none.
const slotOf = (target: Element) => {
	const slot = target.closest("[data-slot]")?.getAttribute("data-slot");
	return slot ? Number(slot) : null;
};

// Picks what each of the wheel's 8 slots does. Stands alone, so it can sit in
// any tab.
function WheelSettings() {
	const { slots, setSlot, swapWith, resetSlots } = useShortcutWheelContext();
	const [pointed, setPointed] = useState<number | null>(null);
	const [clicked, setClicked] = useState(0);
	const menuFor = (slot: number) => ({ slots, slot, onSet: setSlot, onSwap: swapWith });
	const wedgeMenu = useRightClickMenu(`Options for slot ${clicked + 1}`, (target) => {
		const slot = slotOf(target);
		return slot === null ? [] : wedgeItems(menuFor(slot));
	});

	return (
		<div className="wheel-settings">
			<section className="pn-sec" aria-labelledby="wheel-settings-heading">
				<h3 id="wheel-settings-heading" className="pn-sec-h">
					Shortcut wheel
				</h3>
				<div
					onContextMenu={(event) => {
						setClicked(slotOf(event.target as Element) ?? clicked);
						wedgeMenu.onContextMenu(event);
					}}
				>
					<WheelFace slots={slots} active={wedgeMenu.isOpen ? clicked : pointed} className="wheel-settings-preview" />
				</div>
				{wedgeMenu.popup}
				<p className="wheel-settings-note">
					Right-click the slide to open it, or press the menu key or Shift+F10. Shift+right-click gives the browser's own menu.
				</p>
			</section>
			<section className="pn-sec" aria-labelledby="wheel-settings-slots-heading">
				<h3 id="wheel-settings-slots-heading" className="pn-sec-h wheel-settings-slots-heading">
					Slots
					<button type="button" className="pn-ib" title="Back to the defaults" aria-label="Back to the defaults" onClick={resetSlots}>
						<Icon svg={resetSvg} size={16} />
					</button>
				</h3>
				<div className="wheel-settings-slots">
					{slots.map((slot, i) => (
						<RightClickRow key={i} label={`Options for slot ${i + 1}`} items={rowItems(menuFor(i))} className="wheel-settings-slot-row">
							<label className="wheel-settings-slot" onMouseEnter={() => setPointed(i)} onMouseLeave={() => setPointed(null)}>
								<span className="wheel-settings-slot-name">
									{i + 1} <span className="wheel-settings-slot-where">{SLOT_POSITIONS[i]}</span>
								</span>
								<select
									className="pn-field"
									value={slot ? shortcutId(slot) : ""}
									onFocus={() => setPointed(i)}
									onBlur={() => setPointed(null)}
									onChange={(event) => setSlot(i, shortcutFromId(event.target.value))}
								>
									<option value="">Empty</option>
									{SHORTCUT_GROUPS.map((group) => (
										<optgroup key={group.label} label={group.label}>
											{group.shortcuts.map((shortcut) => (
												<option key={shortcutId(shortcut)} value={shortcutId(shortcut)}>
													{shortcutLabel(shortcut)}
												</option>
											))}
										</optgroup>
									))}
								</select>
							</label>
						</RightClickRow>
					))}
				</div>
			</section>
		</div>
	);
}

export default WheelSettings;
