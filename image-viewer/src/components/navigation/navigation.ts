import type Map from "ol/Map";
import type { Extent } from "ol/extent";
import type { SlideMap } from "../../context/SlideMapContext";

type Coord = [number, number];

// Screens across and up, so [0, 1] is one up. A screen here is the part of the
// map that shows - see visibleSize.
type Step = readonly [across: number, up: number];

const GLIDE_MS = 250;

// What the Navigation panel moves: the 2D map, or the camera in 3D. A
// resolution is slide pixels to a screen pixel, in both.
interface Navigator {
	resolution: () => number | undefined;
	// As far out and as close in as the panel goes.
	furthest: number;
	closest: number;
	// Calls back whenever the resolution might have changed, until stopped.
	onZoom: (listener: () => void) => () => void;
	zoomTo: (resolution: number) => void;
	pan: (step: Step) => void;
	// The middle of the slide, and all of it.
	centre: () => void;
	showWhole: () => void;
}

// The middle of the view a number of whole screens away, whatever the zoom.
// Up is up the screen, not the slide, so it holds on a turned slide.
function screenStep(center: readonly number[], resolution: number, rotation: number, size: readonly number[], [across, up]: Step): Coord {
	const dx = across * size[0] * resolution;
	const dy = up * size[1] * resolution;
	const cos = Math.cos(rotation);
	const sin = Math.sin(rotation);
	return [center[0] + dx * cos - dy * sin, center[1] + dx * sin + dy * cos];
}

// How far in going to one point goes - 4 slide pixels to a screen pixel, about a
// millimetre across on a laptop.
const LOOK_AT_RESOLUTION = 4;

// Goes to one point, zooming in if it's far out.
function lookAtPoint(map: Map, center: Coord): void {
	const view = map.getView();
	view.cancelAnimations();
	view.animate({ center, resolution: Math.min(view.getResolution() ?? LOOK_AT_RESOLUTION, LOOK_AT_RESOLUTION), duration: 400 });
}

// Fits something on the screen with room round it, no closer than the slide's
// own pixels.
function zoomToExtent(map: Map, extent: Extent): void {
	map.getView().fit(extent, { size: map.getSize(), padding: [80, 80, 80, 80], minResolution: 1, duration: 400 });
}

// The view keeps it within its own limits.
function zoomToResolution(map: Map, resolution: number): void {
	const view = map.getView();
	view.cancelAnimations();
	view.setResolution(resolution);
}

function showWholeSlide({ map, extent }: Pick<SlideMap, "map" | "extent">): void {
	const view = map.getView();
	view.cancelAnimations();
	view.fit(extent, { duration: GLIDE_MS });
}

// The 2D map's.
function mapNavigator({ map, extent }: Pick<SlideMap, "map" | "extent">): Navigator {
	const view = map.getView();
	return {
		resolution: () => view.getResolution(),
		furthest: view.getMaxResolution(),
		closest: view.getMinResolution(),
		onZoom: (listener) => {
			view.on("change:resolution", listener);
			return () => view.un("change:resolution", listener);
		},
		zoomTo: (resolution) => zoomToResolution(map, resolution),
		pan: (step) => panScreens(map, step),
		centre: () => {
			const [left, bottom, right, top] = extent;
			view.cancelAnimations();
			view.animate({ center: [(left + right) / 2, (bottom + top) / 2], duration: GLIDE_MS });
		},
		showWhole: () => showWholeSlide({ map, extent }),
	};
}

const docked = (...sides: string[]) => sides.map((side) => `.dock-edge--${side}:not(.dock-edge--probe)`).join();

// The map's size without what the toolbar and docked panels cover, so a step
// doesn't carry anything past behind them. Floating panels don't count, as
// they can be anywhere.
function visibleSize(map: Map): number[] | undefined {
	const size = map.getSize();
	const app = map.getTargetElement()?.closest(".app");
	if (!size || !app) return size;
	const covered = (selector: string, along: "width" | "height") =>
		[...app.querySelectorAll(selector)].reduce((sum, element) => sum + element.getBoundingClientRect()[along], 0);
	const width = size[0] - covered(docked("left", "right"), "width");
	const height = size[1] - covered(`.toolbar,${docked("top", "bottom")}`, "height");
	// Panels over all of a tiny window leave nothing to go by.
	return [width > 0 ? width : size[0], height > 0 ? height : size[1]];
}

// Where each map's last step is going, while it's on the way.
const goingTo = new WeakMap<Map, Coord>();

// Quick presses count from where the last one was going, not from partway
// there, so three presses is always three screens.
function panScreens(map: Map, step: Step, size = visibleSize(map)): void {
	const view = map.getView();
	const resolution = view.getResolution();
	const from = (view.getAnimating() && goingTo.get(map)) || view.getCenter();
	if (!size || !resolution || !from) return;
	const center = screenStep(from, resolution, view.getRotation(), size, step);
	view.cancelAnimations();
	goingTo.set(map, center);
	// Called when it's cut short as well, but a moment late - by then it could
	// be the next press's.
	view.animate({ center, duration: GLIDE_MS }, () => {
		if (goingTo.get(map) === center) goingTo.delete(map);
	});
}

export { lookAtPoint, mapNavigator, panScreens, screenStep, showWholeSlide, visibleSize, zoomToExtent, zoomToResolution };
export type { Navigator, Step };
