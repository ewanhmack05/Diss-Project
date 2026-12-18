import type { Ref } from "react";
import { ShapeGlyph } from "../annotation/ShapeGlyph";
import type { ToolId } from "../../context/ToolbarContext";
import adjustmentsIconSvg from "../../icons/adjustments.svg?raw";
import annotationsIconSvg from "../../icons/annotations.svg?raw";
import cellcountIconSvg from "../../icons/cellcount.svg?raw";
import collectionsIconSvg from "../../icons/collections.svg?raw";
import depthIconSvg from "../../icons/depth.svg?raw";
import galleryIconSvg from "../../icons/gallery.svg?raw";
import aiIconSvg from "../../icons/ai.svg?raw";
import messagesIconSvg from "../../icons/messages.svg?raw";
import realtimeIconSvg from "../../icons/realtime.svg?raw";
import rotateIconSvg from "../../icons/rotate.svg?raw";
import rulerIconSvg from "../../icons/ruler.svg?raw";
import userIconSvg from "../../icons/user.svg?raw";
import { shortcutLabel, type WheelSlots } from "./wheelConfig";
import { slotPoint, wedgePath } from "./wheelGeometry";
import "./ShortcutWheel.css";

// In px, on the open wheel. The settings preview draws the same thing smaller.
const WHEEL_RADIUS = 130;
const HUB_RADIUS = 44;

const PANEL_ICONS: Record<ToolId, string> = {
	annotations: annotationsIconSvg,
	cellcount: cellcountIconSvg,
	rotate: rotateIconSvg,
	depth: depthIconSvg,
	ruler: rulerIconSvg,
	adjustments: adjustmentsIconSvg,
	realtime: realtimeIconSvg,
	collections: collectionsIconSvg,
	messages: messagesIconSvg,
	gallery: galleryIconSvg,
	user: userIconSvg,
	ai: aiIconSvg,
};

interface WheelFaceProps {
	slots: WheelSlots;
	active: number | null;
	// Why each slot can't run now, or null.
	blocked?: (string | null)[];
	// Real buttons for the open wheel; the preview is only a picture.
	buttons?: {
		refs: Ref<HTMLButtonElement>[];
		onChoose: (slot: number) => void;
		onFocusSlot: (slot: number) => void;
		describedBy: string;
	};
	className?: string;
}

const PERCENT = (value: number) => `${50 + (value / (2 * WHEEL_RADIUS)) * 100}%`;

function WheelFace({ slots, active, blocked, buttons, className }: WheelFaceProps) {
	const labelRadius = (WHEEL_RADIUS + HUB_RADIUS) / 2;
	const hubText = active === null ? "Shortcuts" : slots[active] ? shortcutLabel(slots[active]) : "Empty";
	return (
		<div className={`wheel-face${className ? ` ${className}` : ""}`}>
			<svg className="wheel-face-rings" viewBox={`${-WHEEL_RADIUS} ${-WHEEL_RADIUS} ${2 * WHEEL_RADIUS} ${2 * WHEEL_RADIUS}`} aria-hidden="true">
				{slots.map((slot, i) => (
					<path
						key={i}
						d={wedgePath(i, HUB_RADIUS + 3, WHEEL_RADIUS)}
						className={`wheel-face-wedge${active === i ? " wheel-face-wedge--active" : ""}${slot ? "" : " wheel-face-wedge--empty"}${
							blocked?.[i] ? " wheel-face-wedge--blocked" : ""
						}`}
					/>
				))}
				<circle r={HUB_RADIUS} className="wheel-face-hub" />
			</svg>
			<span className="wheel-face-hub-text" aria-hidden="true">
				{hubText}
			</span>
			{slots.map((slot, i) => {
				const { x, y } = slotPoint(i, labelRadius);
				const label = slot ? shortcutLabel(slot) : "Empty";
				const content = (
					<>
						{slot?.kind === "shape" && <ShapeGlyph shape={slot.shape} />}
						{slot?.kind === "panel" && <span className="wheel-face-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PANEL_ICONS[slot.tool] }} />}
						<span className="wheel-face-label-text">{label}</span>
					</>
				);
				const classes = `wheel-face-label${active === i ? " wheel-face-label--active" : ""}${slot ? "" : " wheel-face-label--empty"}${
					blocked?.[i] ? " wheel-face-label--blocked" : ""
				}`;
				const style = { left: PERCENT(x), top: PERCENT(y) };
				if (!buttons) {
					return (
						<span key={i} className={classes} style={style} aria-hidden="true">
							{content}
						</span>
					);
				}
				const reason = slot ? blocked?.[i] : null;
				return (
					<button
						key={i}
						ref={buttons.refs[i]}
						type="button"
						role="menuitem"
						className={classes}
						style={style}
						tabIndex={active === i ? 0 : -1}
						aria-label={`${i + 1}: ${label}${reason ? ` - ${reason}` : ""}`}
						aria-disabled={!slot || !!reason}
						aria-keyshortcuts={String(i + 1)}
						aria-describedby={buttons.describedBy}
						onFocus={() => buttons.onFocusSlot(i)}
						// Only keyboard and screen readers get here - the pointer goes
						// through to the wheel, which works out the wedge itself.
						onClick={(event) => {
							event.stopPropagation();
							buttons.onChoose(i);
						}}
					>
						{content}
					</button>
				);
			})}
		</div>
	);
}

export default WheelFace;
export { WHEEL_RADIUS, HUB_RADIUS };
