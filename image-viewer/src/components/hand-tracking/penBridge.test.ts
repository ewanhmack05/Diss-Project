// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import Map from "ol/Map";
import View from "ol/View";
import Draw, { type DrawEvent } from "ol/interaction/Draw";
import VectorSource from "ol/source/Vector";
import type LineString from "ol/geom/LineString";
import type Polygon from "ol/geom/Polygon";
import { ShapeTools, type ShapeTool } from "../annotation/Tools";
import { createPenBridge, MIN_PRESS_MS, PEN_POINTER_ID, penMode } from "./penBridge";

type Seen = { type: string; x: number; y: number; buttons: number; id: number; kind: string };

function watch(target: EventTarget) {
	const seen: Seen[] = [];
	for (const type of ["pointerdown", "pointermove", "pointerup"]) {
		target.addEventListener(type, (e) => {
			const p = e as PointerEvent;
			seen.push({ type, x: p.clientX, y: p.clientY, buttons: p.buttons, id: p.pointerId, kind: p.pointerType });
		});
	}
	return seen;
}

describe("penMode", () => {
	it("drags for freehand and no tool, clicks for polygon, press-release for the rest", () => {
		expect(penMode(null)).toBe("drag");
		expect(penMode("freehand")).toBe("drag");
		expect(penMode("polygon")).toBe("click");
		for (const tool of ["line", "arrow", "rectangle", "circle"] as ShapeTool[]) expect(penMode(tool)).toBe("press-release");
	});
});

describe("createPenBridge events", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("drag: down, moves, up as pen pointer events that reach the document", () => {
		const viewport = document.body.appendChild(document.createElement("div"));
		const onViewport = watch(viewport);
		const onDocument = watch(document);
		const pen = createPenBridge(viewport);
		pen.update(10, 10, false, "drag", 0);
		pen.update(12, 11, true, "drag", 33);
		pen.update(30, 20, true, "drag", 66);
		pen.update(50, 40, false, "drag", 100);
		expect(onViewport.map((e) => e.type)).toEqual(["pointermove", "pointermove", "pointerdown", "pointermove", "pointermove", "pointerup"]);
		expect(onDocument).toEqual(onViewport);
		const down = onViewport[2];
		expect(down).toMatchObject({ x: 12, y: 11, buttons: 1, id: PEN_POINTER_ID, kind: "pen" });
		expect(onViewport[3]).toMatchObject({ type: "pointermove", x: 30, y: 20, buttons: 1 });
		expect(onViewport[5]).toMatchObject({ type: "pointerup", x: 50, y: 40, buttons: 0 });
		// Hovering before the pinch has no button down.
		expect(onViewport[0].buttons).toBe(0);
	});

	it("press-release: a click where the pinch starts and another where it ends", () => {
		const viewport = document.body.appendChild(document.createElement("div"));
		const seen = watch(viewport);
		const pen = createPenBridge(viewport);
		pen.update(10, 10, true, "press-release", 0);
		pen.update(60, 40, true, "press-release", 200);
		pen.update(90, 70, false, "press-release", 400);
		expect(seen.map((e) => `${e.type}@${e.x},${e.y}`)).toEqual([
			"pointermove@10,10",
			"pointerdown@10,10",
			"pointerup@10,10",
			"pointermove@60,40",
			"pointermove@90,70",
			"pointerdown@90,70",
			"pointerup@90,70",
		]);
		// Moving between the clicks is hover, not a drag.
		expect(seen[3].buttons).toBe(0);
	});

	it("press-release: a quick tap is only the first click", () => {
		const viewport = document.body.appendChild(document.createElement("div"));
		const seen = watch(viewport);
		const pen = createPenBridge(viewport);
		pen.update(10, 10, true, "press-release", 0);
		pen.update(11, 10, false, "press-release", MIN_PRESS_MS - 1);
		expect(seen.filter((e) => e.type === "pointerdown")).toHaveLength(1);
	});

	it("click: one click per pinch, nothing on letting go", () => {
		const viewport = document.body.appendChild(document.createElement("div"));
		const seen = watch(viewport);
		const pen = createPenBridge(viewport);
		pen.update(10, 10, true, "click", 0);
		pen.update(50, 50, false, "click", 1000);
		expect(seen.map((e) => e.type)).toEqual(["pointermove", "pointerdown", "pointerup", "pointermove"]);
	});

	it("lift lets go of a held drag where the pen last was", () => {
		const viewport = document.body.appendChild(document.createElement("div"));
		const seen = watch(viewport);
		const pen = createPenBridge(viewport);
		pen.update(10, 10, true, "drag", 0);
		pen.update(20, 25, true, "drag", 33);
		pen.lift();
		pen.lift();
		expect(seen.filter((e) => e.type === "pointerup")).toEqual([expect.objectContaining({ x: 20, y: 25 })]);
	});
});

// A real OpenLayers map and Draw, fed only by the bridge. jsdom has no
// ResizeObserver, and the map's size is set by hand anyway.
globalThis.ResizeObserver ??= class {
	observe() {}
	unobserve() {}
	disconnect() {}
};

describe("createPenBridge with OpenLayers Draw", () => {
	let map: Map | null = null;
	afterEach(() => {
		map?.setTarget(undefined);
		map = null;
		document.body.innerHTML = "";
	});

	// 1 map unit per pixel, map origin at the top left, so pixel (x, y) is map (x, -y).
	function setUp(tool: ShapeTool) {
		const target = document.body.appendChild(document.createElement("div"));
		map = new Map({ target, controls: [], view: new View({ center: [200, -150], resolution: 1 }) });
		map.setSize([400, 300]);
		// jsdom lays nothing out, so the viewport would measure 0 x 0.
		map.getViewport().getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 300 });
		map.renderSync();
		const config = ShapeTools[tool];
		const draw = new Draw({
			source: new VectorSource(),
			type: config.drawType,
			freehand: config.freehand,
			maxPoints: config.maxPoints,
			geometryFunction: config.geometryFunction,
		});
		map.addInteraction(draw);
		const ended: DrawEvent[] = [];
		draw.on("drawend", (e) => ended.push(e));
		return { viewport: map.getViewport(), ended };
	}

	it("a freehand stroke ends as a line through the pen's points", () => {
		const { viewport, ended } = setUp("freehand");
		const pen = createPenBridge(viewport);
		const path = [
			[50, 50],
			[80, 60],
			[120, 90],
			[160, 100],
			[200, 140],
		];
		pen.update(path[0][0], path[0][1], true, penMode("freehand"), 0);
		path.slice(1).forEach(([x, y], i) => pen.update(x, y, true, "drag", 33 * (i + 1)));
		pen.update(200, 140, false, "drag", 400);
		expect(ended).toHaveLength(1);
		const coords = (ended[0].feature.getGeometry() as LineString).getCoordinates();
		const asPixels = coords.map(([x, y]) => [Math.round(x), Math.round(-y)]);
		for (const point of path) expect(asPixels).toContainEqual(point);
	});

	it("a rectangle from pinch, move, let go", () => {
		const { viewport, ended } = setUp("rectangle");
		const pen = createPenBridge(viewport);
		const mode = penMode("rectangle");
		pen.update(40, 30, true, mode, 0);
		pen.update(120, 90, true, mode, 200);
		pen.update(300, 200, true, mode, 400);
		pen.update(300, 200, false, mode, 500);
		expect(ended).toHaveLength(1);
		const ring = (ended[0].feature.getGeometry() as Polygon).getCoordinates()[0];
		const xs = ring.map(([x]) => Math.round(x));
		const ys = ring.map(([, y]) => Math.round(-y));
		expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([40, 300, 30, 200]);
	});

	it("a polygon from three pinches, closed by pinching the first point", () => {
		const { viewport, ended } = setUp("polygon");
		const pen = createPenBridge(viewport);
		const corners = [
			[50, 50],
			[250, 60],
			[150, 220],
			[50, 50],
		];
		corners.forEach(([x, y], i) => {
			pen.update(x, y, true, "click", 1000 * i);
			pen.update(x, y, false, "click", 1000 * i + 400);
		});
		expect(ended).toHaveLength(1);
		const ring = (ended[0].feature.getGeometry() as Polygon).getCoordinates()[0];
		expect(ring.map(([x, y]) => [Math.round(x), Math.round(-y)])).toEqual(corners);
	});
});
