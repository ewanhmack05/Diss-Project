import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigationContext } from "../../context/NavigationContext";
import { useRotationContext } from "../../context/RotationContext";
import { useSliceContext } from "../../context/SliceContext";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { rotationItems } from "../navigation/navigationMenus";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { normalizeDegrees, degreesToRadians, stepRotation, shortestRotationDelta } from "./rotation";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import "./RotationPanel.css";

const DIAL_SIZE = 100;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 38;
const ANIMATE_DURATION_MS = 250;
const QUICK_TURNS = [-90, -15, 15, 90];

// Screen angle from the dial's center to a pointer position, converted from
// atan2's "0 at 3 o'clock, clockwise positive" convention into this dial's
// "0 at 12 o'clock, clockwise positive" one (matches how DragRotate/compass
// controls read a heading).
function angleFromPointer(dx: number, dy: number): number {
	return normalizeDegrees((Math.atan2(dy, dx) * 180) / Math.PI + 90);
}

function handlePosition(rotationDegrees: number): { x: number; y: number } {
	const rad = degreesToRadians(rotationDegrees - 90);
	return {
		x: DIAL_CENTER + DIAL_RADIUS * Math.cos(rad),
		y: DIAL_CENTER + DIAL_RADIUS * Math.sin(rad),
	};
}

interface Turning {
	rotationDegrees: number;
	// How far above the block the camera is, in 3D. The map only turns one way.
	tilt: number;
	turnTo: (degrees: number, tilt: number) => void;
}

// The map's rotation, or in 3D how far round the block the camera is.
function useTurning(): Turning {
	const { rotationDegrees, setRotationDegrees } = useRotationContext();
	const { block } = useSlideMapContext();
	const { view } = useSliceContext();
	const [angles, setAngles] = useState({ degrees: 0, tilt: 0 });
	useEffect(() => {
		if (!block) return;
		const read = () => setAngles(block.angles());
		read();
		return block.onZoom(read);
	}, [block]);
	if (view !== "3d") return { rotationDegrees, tilt: 0, turnTo: setRotationDegrees };
	return { rotationDegrees: normalizeDegrees(angles.degrees), tilt: angles.tilt, turnTo: (degrees, tilt) => block?.turnTo(degrees, tilt) };
}

// A section of the Navigation panel.
function RotationPanel() {
	const { rotationDegrees, tilt, turnTo } = useTurning();
	const setRotationDegrees = (degrees: number) => turnTo(degrees, tilt);
	const { presenting } = useNavigationContext();
	const svgRef = useRef<SVGSVGElement | null>(null);
	const draggingRef = useRef(false);
	const animationFrameRef = useRef<number | null>(null);

	const cancelAnimation = () => {
		if (animationFrameRef.current !== null) {
			cancelAnimationFrame(animationFrameRef.current);
			animationFrameRef.current = null;
		}
	};

	useEffect(() => cancelAnimation, []);

	// Drives rotationDegrees through the shorter arc from its current value to
	// `target` over ANIMATE_DURATION_MS - used by the quick-adjust buttons
	// and the right-click menu.
	// Live dial dragging never goes through this; it sets rotation directly
	// per pointer move instead, so it isn't fighting an animation loop.
	// level brings the camera down to face the block as well.
	const animateTo = (target: number, level = false) => {
		cancelAnimation();
		const from = rotationDegrees;
		const delta = shortestRotationDelta(from, target);
		const start = performance.now();

		const step = (now: number) => {
			const t = Math.min(1, (now - start) / ANIMATE_DURATION_MS);
			turnTo(from + delta * t, level ? tilt * (1 - t) : tilt);
			animationFrameRef.current = t < 1 ? requestAnimationFrame(step) : null;
		};
		animationFrameRef.current = requestAnimationFrame(step);
	};

	const { onContextMenu, popup } = useRightClickMenu("Options for rotation", () => rotationItems(presenting, (degrees) => animateTo(degrees)));

	const angleFromEvent = (event: ReactPointerEvent<SVGSVGElement>) => {
		const rect = svgRef.current!.getBoundingClientRect();
		const cx = rect.left + rect.width / 2;
		const cy = rect.top + rect.height / 2;
		return angleFromPointer(event.clientX - cx, event.clientY - cy);
	};

	const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
		if (event.button !== 0) return;
		cancelAnimation();
		draggingRef.current = true;
		event.currentTarget.setPointerCapture(event.pointerId);
		setRotationDegrees(angleFromEvent(event));
	};

	const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
		if (!draggingRef.current) return;
		setRotationDegrees(angleFromEvent(event));
	};

	const stopDragging = (event: ReactPointerEvent<SVGSVGElement>) => {
		draggingRef.current = false;
		event.currentTarget.releasePointerCapture(event.pointerId);
	};

	const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
		const value = Number(event.target.value);
		if (Number.isFinite(value)) {
			cancelAnimation();
			setRotationDegrees(value);
		}
	};

	const handle = handlePosition(rotationDegrees);
	const degrees = Math.round(normalizeDegrees(rotationDegrees)) % 360;

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				Rotation
				<button
					type="button"
					className="pn-ib rotation-reset"
					aria-label="Reset rotation"
					title="Reset"
					disabled={degrees === 0 && Math.round(tilt) === 0}
					onClick={() => animateTo(0, true)}
				>
					<Icon svg={resetSvg} size={16} />
				</button>
			</h3>
			<div className="rotation-turn">
				<svg
					ref={svgRef}
					className="rotation-dial"
					viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
					role="img"
					aria-label={`Rotation dial, ${degrees} degrees`}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={stopDragging}
					onPointerCancel={stopDragging}
					onContextMenu={onContextMenu}
				>
					<circle className="rotation-dial-track" cx={DIAL_CENTER} cy={DIAL_CENTER} r={DIAL_RADIUS} />
					<line className="rotation-dial-tick" x1={DIAL_CENTER} y1={DIAL_CENTER - DIAL_RADIUS - 4} x2={DIAL_CENTER} y2={DIAL_CENTER - DIAL_RADIUS + 4} />
					<line className="rotation-dial-needle" x1={DIAL_CENTER} y1={DIAL_CENTER} x2={handle.x} y2={handle.y} />
					<circle className="rotation-dial-handle" cx={handle.x} cy={handle.y} r={6} />
				</svg>
				<div className="rotation-quick">
					{QUICK_TURNS.map((step) => (
						<button key={step} type="button" className="pn-btn pn-num" onClick={() => animateTo(stepRotation(rotationDegrees, step))}>
							{step > 0 ? `+${step}°` : `${step}°`}
						</button>
					))}
				</div>
			</div>
			<div className="pn-sl rotation-angle">
				<input type="range" min={0} max={359} step={1} value={degrees} onChange={handleInputChange} onContextMenu={onContextMenu} aria-label="Rotation" />
				<input className="pn-field pn-num" type="number" min={0} max={359} step={1} value={degrees} onChange={handleInputChange} aria-label="Degrees" />
				<span aria-hidden="true">°</span>
			</div>
			{popup}
		</section>
	);
}

export default RotationPanel;
