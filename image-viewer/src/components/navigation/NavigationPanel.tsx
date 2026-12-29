import { useEffect, useState } from "react";
import { useNavigationContext } from "../../context/NavigationContext";
import { useRotationContext } from "../../context/RotationContext";
import { useSliceContext } from "../../context/SliceContext";
import { useSlideMapContext } from "../../context/SlideMapContext";
import Icon from "../../icons/Icon";
import arrowSvg from "../../icons/arrow-right.svg?raw";
import locateSvg from "../../icons/locate.svg?raw";
import resetSvg from "../../icons/reset.svg?raw";
import { magnificationAt, roundMagnification } from "../open-layers/OpenLayers";
import { useRightClickMenu } from "../panel/RightClickMenu";
import RotationPanel from "../rotation/RotationPanel";
import type { Step } from "./navigation";
import { arrowItems, magnificationItems } from "./navigationMenus";
import { useNavigator } from "./useNavigator";
import "./NavigationPanel.css";

const ARROWS: { way: string; step: Step }[] = [
	{ way: "up", step: [0, 1] },
	{ way: "left", step: [-1, 0] },
	{ way: "right", step: [1, 0] },
	{ way: "down", step: [0, -1] },
];

function MagnificationSection({ onReset }: { onReset: () => void }) {
	const { slideMap } = useSlideMapContext();
	const navigator = useNavigator();
	const { presenting } = useNavigationContext();
	const [resolution, setResolution] = useState<number | null>(null);
	// What's being typed. Goes on the map with Enter or on leaving the box, so
	// typing 40 doesn't stop off at 4.
	const [typed, setTyped] = useState<string | null>(null);

	useEffect(() => {
		if (!navigator) return;
		const read = () => setResolution(navigator.resolution() ?? null);
		read();
		return navigator.onZoom(read);
	}, [navigator]);

	const { onContextMenu, popup } = useRightClickMenu(
		"Options for magnification",
		slideMap
			? magnificationItems({
					scannedAt: slideMap.objectivePower,
					furthest: slideMap.map.getView().getMaxResolution(),
					presenting,
					onGo: (to) => navigator?.zoomTo(to),
				})
			: undefined,
	);

	if (!slideMap || resolution === null) return null;
	const view = slideMap.map.getView();
	// Always against the 2D map's, so a number means the same in 3D.
	const magnification = (at: number) => magnificationAt(at, [view.getMaxResolution()], slideMap.objectivePower);
	const now = magnification(resolution);
	const least = magnification(navigator?.furthest ?? view.getMaxResolution());
	const most = magnification(navigator?.closest ?? view.getMinResolution());

	const zoomTo = (to: number) => navigator?.zoomTo((resolution * now) / to);
	const enter = () => {
		const to = Number(typed);
		if (typed !== null && to > 0) zoomTo(to);
		setTyped(null);
	};

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				Magnification
				<button type="button" className="pn-ib navigation-reset" aria-label="Reset magnification" title="Back to the whole slide" onClick={onReset}>
					<Icon svg={resetSvg} size={16} />
				</button>
			</h3>
			<div className="pn-sl navigation-zoom">
				{/* Doublings, so each part of the slider zooms by as much. */}
				<input
					type="range"
					aria-label="Magnification"
					aria-valuetext={`x${roundMagnification(now)}`}
					min={Math.log2(least)}
					max={Math.log2(most)}
					step="any"
					value={Math.log2(now)}
					onChange={(event) => zoomTo(2 ** Number(event.target.value))}
					onContextMenu={onContextMenu}
				/>
				<input
					className="pn-field pn-num"
					type="number"
					aria-label="Magnification, times"
					min={0}
					step="any"
					value={typed ?? roundMagnification(now)}
					onChange={(event) => setTyped(event.target.value)}
					onBlur={enter}
					onKeyDown={(event) => event.key === "Enter" && enter()}
				/>
				<span aria-hidden="true">x</span>
			</div>
			{popup}
		</section>
	);
}

function ScreenArrow({ way, step }: { way: string; step: Step }) {
	const navigator = useNavigator();
	const { presenting } = useNavigationContext();
	const pan = (by: Step) => navigator?.pan(by);
	const { onContextMenu, popup } = useRightClickMenu("Options for moving this way", arrowItems(step, presenting, pan));
	return (
		<>
			<button
				type="button"
				className={`pn-btn navigation-arrow navigation-arrow--${way}`}
				aria-label={`One screen ${way}`}
				title={`One screen ${way}`}
				onClick={() => pan(step)}
				onContextMenu={onContextMenu}
			>
				<Icon svg={arrowSvg} size={20} />
			</button>
			{popup}
		</>
	);
}

// Zoom, turn and move about the slide, or the block in 3D.
function NavigationPanel() {
	const { slideMap, block } = useSlideMapContext();
	const { view } = useSliceContext();
	const navigator = useNavigator();
	const { resetRotation } = useRotationContext();

	const showWhole = () => navigator?.showWhole();
	const resetAll = () => {
		if (view === "3d") {
			block?.reset();
			return;
		}
		// On the map first, as the fit goes by how it's turned.
		slideMap?.map.getView().setRotation(0);
		resetRotation();
		showWhole();
	};

	return (
		<div className="pn-cols navigation-panel">
			<MagnificationSection onReset={showWhole} />
			<RotationPanel />
			<section className="pn-sec">
				<h3 className="pn-sec-h">Slide screening</h3>
				<div className="navigation-arrows" role="group" aria-label="Move one screen">
					{ARROWS.map(({ way, step }) => (
						<ScreenArrow key={way} way={way} step={step} />
					))}
					<button type="button" className="pn-ib navigation-centre" aria-label="Middle of the slide" title="Middle of the slide" onClick={() => navigator?.centre()}>
						<Icon svg={locateSvg} size={18} />
					</button>
				</div>
				<button type="button" className="pn-btn navigation-reset-all" onClick={resetAll}>
					Reset all
				</button>
			</section>
		</div>
	);
}

export default NavigationPanel;
