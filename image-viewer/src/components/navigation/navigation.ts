import type Map from "ol/Map";

type Coord = [number, number];

// Screens across and up, so [0, 1] is one up.
type Step = readonly [across: number, up: number];

const GLIDE_MS = 250;

// The middle of the view a number of whole screens away, whatever the zoom.
// Up is up the screen, not the slide, so it holds on a turned slide.
function screenStep(center: readonly number[], resolution: number, rotation: number, size: readonly number[], [across, up]: Step): Coord {
	const dx = across * size[0] * resolution;
	const dy = up * size[1] * resolution;
	const cos = Math.cos(rotation);
	const sin = Math.sin(rotation);
	return [center[0] + dx * cos - dy * sin, center[1] + dx * sin + dy * cos];
}

// Where each map's last step is going, while it's on the way.
const goingTo = new WeakMap<Map, Coord>();

// Quick presses count from where the last one was going, not from partway
// there, so three presses is always three screens.
function panScreens(map: Map, step: Step): void {
	const view = map.getView();
	const size = map.getSize();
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

export { GLIDE_MS, panScreens, screenStep };
export type { Step };
