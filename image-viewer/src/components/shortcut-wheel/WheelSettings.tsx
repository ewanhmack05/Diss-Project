import { useState } from "react";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import { useShortcutWheelContext } from "./ShortcutWheelContext";
import { ALL_SHORTCUTS, shortcutFromId, shortcutId, shortcutLabel } from "./wheelConfig";
import WheelFace from "./WheelFace";

// Where each slot sits, for its label.
const POSITIONS = ["top", "top right", "right", "bottom right", "bottom", "bottom left", "left", "top left"];

const SHAPES = ALL_SHORTCUTS.filter((shortcut) => shortcut.kind === "shape");
const PANELS = ALL_SHORTCUTS.filter((shortcut) => shortcut.kind === "panel");

// Picks what each of the wheel's 8 slots does. Stands alone, so it can sit in
// any tab.
function WheelSettings() {
	const { slots, setSlot, resetSlots } = useShortcutWheelContext();
	const [pointed, setPointed] = useState<number | null>(null);

	return (
		<div className="wheel-settings">
			<section className="pn-sec" aria-labelledby="wheel-settings-heading">
				<h3 id="wheel-settings-heading" className="pn-sec-h">
					Shortcut wheel
				</h3>
				<WheelFace slots={slots} active={pointed} className="wheel-settings-preview" />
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
						<label key={i} className="wheel-settings-slot" onMouseEnter={() => setPointed(i)} onMouseLeave={() => setPointed(null)}>
							<span className="wheel-settings-slot-name">
								{i + 1} <span className="wheel-settings-slot-where">{POSITIONS[i]}</span>
							</span>
							<select
								className="pn-field"
								value={slot ? shortcutId(slot) : ""}
								onFocus={() => setPointed(i)}
								onBlur={() => setPointed(null)}
								onChange={(event) => setSlot(i, shortcutFromId(event.target.value))}
							>
								<option value="">Empty</option>
								<optgroup label="Draw">
									{SHAPES.map((shortcut) => (
										<option key={shortcutId(shortcut)} value={shortcutId(shortcut)}>
											{shortcutLabel(shortcut)}
										</option>
									))}
								</optgroup>
								<optgroup label="Open">
									{PANELS.map((shortcut) => (
										<option key={shortcutId(shortcut)} value={shortcutId(shortcut)}>
											{shortcutLabel(shortcut)}
										</option>
									))}
								</optgroup>
							</select>
						</label>
					))}
				</div>
			</section>
		</div>
	);
}

export default WheelSettings;
