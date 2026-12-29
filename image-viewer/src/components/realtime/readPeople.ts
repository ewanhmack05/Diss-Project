import { safeColour } from "../annotation/Tools";
import { isNumber, readArea, safeNumber } from "../messages/sentArea";
import { readShape } from "../open-layers/GeoJSON";
import { knownCut, lookIn3d, type Participant, type Screen, type Sketch, type SketchTool, type Viewport } from "./realtime";

// What everyone else is doing comes from their viewers, guests' included, and
// the map and 3D view draw it as soon as it gets here. So it's checked once, on
// the way in, and whatever can't be drawn is left out. The hub turns the same
// things down (SketchChecks.cs) - this is for one that's older, or misses one.

function readViewport(viewport: unknown): Viewport | null {
	const area = readArea(viewport);
	if (!area) return null;
	const { z } = viewport as Partial<Viewport>;
	return { ...area, z: Number.isInteger(z) && z! >= 0 ? z : null, camera: lookIn3d(viewport, true)?.camera ?? null };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const readPoint = (point: unknown): [number, number] | null =>
	Array.isArray(point) && isNumber(point[0]) && isNumber(point[1]) ? [point[0], point[1]] : null;

function readSketch(sketch: unknown): Sketch | null {
	if (!isObject(sketch) || !isObject(sketch.data)) return null;
	const { tool, data } = sketch as Sketch;
	switch (tool) {
		case "annotation":
			if (!readShape(data.geoJson)) return null;
			return {
				tool,
				data: {
					...data,
					colour: safeColour(data.colour),
					lineThickness: safeNumber(data.lineThickness, 1, 20, 2),
					lineStyle: data.lineStyle === "dashed" ? "dashed" : "solid",
				},
			};
		case "ruler": {
			const [from, to] = [readPoint(data.from), readPoint(data.to)];
			return from && to ? { tool, data: { from, to, done: data.done === true } } : null;
		}
		case "cellCount":
			if (!Array.isArray(data.dots) || !isNumber(data.count)) return null;
			return {
				tool,
				data: {
					...data,
					dots: data.dots.filter((dot) => isObject(dot) && isNumber(dot.x) && isNumber(dot.y)).map((dot) => ({ ...dot, colour: safeColour(dot.colour) })),
					dotSize: safeNumber(data.dotSize, 1, 20, 6),
					roiGeoJson: readShape(data.roiGeoJson) ? data.roiGeoJson : null,
				},
			};
		case "marker3d": {
			const { box } = data;
			if (!isObject(box) || ![box.minX, box.minY, box.maxX, box.maxY, box.sliceFrom, box.sliceTo].every(isNumber)) return null;
			return { tool, data: { box, colour: safeColour(data.colour) } };
		}
		default:
			return null;
	}
}

// Only the cut is drawn for anyone but the host.
function readScreen(screen: Screen | null): Screen | null {
	if (!isObject(screen)) return null;
	if (!screen.depth) return screen;
	const { settings } = screen.depth;
	if (!isObject(settings) || !isNumber(settings.cutPosition)) return { ...screen, depth: null };
	return { ...screen, depth: { ...screen.depth, settings: { ...settings, cut: knownCut(settings.cut) } } };
}

function readParticipant(participant: Participant): Participant {
	const sketches: Partial<Record<SketchTool, Sketch>> = {};
	for (const sketch of Object.values(participant.sketches ?? {})) {
		const read = readSketch(sketch);
		if (read) sketches[read.tool] = read;
	}
	return { ...participant, viewport: readViewport(participant.viewport), sketches, screen: readScreen(participant.screen) };
}

export { readParticipant, readScreen, readSketch, readViewport };
