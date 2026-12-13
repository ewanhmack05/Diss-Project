import { useState } from "react";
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
		<section className="wheel-settings" aria-labelledby="wheel-settings-heading">
			<h3 id="wheel-settings-heading" className="wheel-settings-heading">
				Shortcut wheel
			</h3>
			<p className="wheel-settings-note">
				Right-click the image for these 8 shortcuts. Hold and let go on one, or click then click one. With nothing else focused, the menu key or
				Shift+F10 opens it too. Shift+right-click gives the browser's own menu.
			</p>
			<WheelFace slots={slots} active={pointed} className="wheel-settings-preview" />
			<div className="wheel-settings-slots">
				{slots.map((slot, i) => (
					<label key={i} className="wheel-settings-slot" onMouseEnter={() => setPointed(i)} onMouseLeave={() => setPointed(null)}>
						<span className="wheel-settings-slot-name">
							{i + 1} <span className="wheel-settings-slot-where">{POSITIONS[i]}</span>
						</span>
						<select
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
			<button type="button" className="wheel-settings-reset" onClick={resetSlots}>
				Back to the defaults
			</button>
		</section>
	);
}

export default WheelSettings;
