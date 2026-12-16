import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Feature from "ol/Feature";
import type Map from "ol/Map";
import MapBrowserEvent from "ol/MapBrowserEvent";
import BaseObject from "ol/Object";
import View from "ol/View";
import { boundingExtent } from "ol/extent";
import LineString from "ol/geom/LineString";
import type Polygon from "ol/geom/Polygon";
import Draw from "ol/interaction/Draw";
import DragPan from "ol/interaction/DragPan";
import PinchZoom from "ol/interaction/PinchZoom";
import type PointerInteraction from "ol/interaction/Pointer";
import Projection from "ol/proj/Projection";
import { ShapeTools, straightLine, type ShapeTool } from "../annotation/Tools";
import { dragDraws, oneFinger } from "./OneFinger";
import { translatePending } from "./TranslatePending";

// A map with no page behind it: a pixel is a map unit, and events go through
// the real interactions top first, as ol/Map does it.
class FakeMap extends BaseObject {
	view = new View({ projection: new Projection({ code: "test", units: "pixels", extent: [-5000, -5000, 5000, 5000] }), center: [0, 0], resolution: 1 });
	under: Feature | null = null;
	getView = () => this.view;
	render = () => {};
	getPixelFromCoordinate = (at: number[]) => at;
	getCoordinateFromPixel = (at: number[]) => at;
	getCoordinateFromPixelInternal = (at: number[]) => at;
	getEventPixel = (at: { clientX: number; clientY: number }) => [at.clientX, at.clientY];
	getViewport = () => ({ classList: { add: () => {}, remove: () => {} } });
	forEachFeatureAtPixel = () => this.under ?? undefined;
}

describe("oneFinger", () => {
	beforeAll(() => {
		vi.stubGlobal("document", { createElement: () => ({ style: {} }) });
		vi.stubGlobal("requestAnimationFrame", () => 0);
		vi.stubGlobal("cancelAnimationFrame", () => {});
	});
	afterAll(() => vi.unstubAllGlobals());

	let map: FakeMap;
	let tools: PointerInteraction[];
	let down: globalThis.Map<number, PointerEvent>;
	let drawn: Feature[];
	let aborted: number;

	beforeEach(() => {
		map = new FakeMap();
		tools = [new DragPan(), new PinchZoom()];
		down = new globalThis.Map();
		drawn = [];
		aborted = 0;
	});

	const add = (tool: PointerInteraction) => {
		tool.setMap(map as unknown as Map);
		tools.push(tool);
	};

	const draw = (shape: ShapeTool, wrapped = true) => {
		const { drawType, freehand, maxPoints, geometryFunction } = ShapeTools[shape];
		const corners = drawType === "Polygon";
		const tool = new Draw({ type: drawType, freehand, maxPoints, geometryFunction, freehandCondition: corners ? undefined : dragDraws });
		tool.on("drawend", (event) => drawn.push(event.feature));
		tool.on("drawabort", () => aborted++);
		add(wrapped ? oneFinger(tool, corners ? "tap" : "drag") : tool);
	};

	const send = (type: string, id: number, at: number[], pointerType: string, originalType = type) => {
		const original = {
			type: originalType,
			pointerId: id,
			pointerType,
			isPrimary: down.size === 0 || [...down.keys()][0] === id,
			button: 0,
			clientX: at[0],
			clientY: at[1],
			preventDefault: () => {},
		} as unknown as PointerEvent;
		if (type === "pointerup") down.delete(id);
		else down.set(id, original);
		const pointers = type === "pointermove" ? undefined : [...down.values()];
		const event = new MapBrowserEvent(type, map as unknown as Map, original, type === "pointerdrag", undefined, pointers);
		event.pixel = [...at];
		event.coordinate = [...at];
		for (const tool of [...tools].reverse()) if (tool.getActive() && !tool.handleEvent(event)) break;
	};
	const press = (id: number, at: number[], type = "touch") => send("pointerdown", id, at, type);
	// The map hears each move twice: once on itself, once on the page.
	const move = (id: number, at: number[], type = "touch") => {
		send("pointermove", id, at, type);
		send("pointerdrag", id, at, type);
	};
	const lift = (id: number, at: number[], type = "touch") => send("pointerup", id, at, type);

	const points = (feature: Feature) => (feature.getGeometry() as LineString).getCoordinates();
	const box = (feature: Feature) => boundingExtent((feature.getGeometry() as Polygon).getCoordinates()[0]);

	it("keeps a pen's stroke to the pen while a palm rests and moves", () => {
		draw("freehand");
		press(1, [0, 0], "pen");
		move(1, [30, 0], "pen");
		press(2, [500, 500]);
		move(2, [510, 510]);
		move(1, [60, 0], "pen");
		lift(2, [510, 510]);
		move(1, [90, 0], "pen");
		lift(1, [90, 0], "pen");

		expect(drawn).toHaveLength(1);
		expect(points(drawn[0])).toEqual([
			[0, 0],
			[30, 0],
			[60, 0],
			[90, 0],
		]);
		expect(map.view.getCenter()).toEqual([0, 0]);
		expect(map.view.getResolution()).toBe(1);
	});

	it.each(["freehand", "line", "arrow", "rectangle", "circle"] as const)("moves the map when a second finger lands late, part way through a %s", (shape) => {
		draw(shape);
		press(1, [0, 0]);
		for (let x = 20; x <= 200; x += 20) move(1, [x, 0]);
		expect(map.view.getCenter()).toEqual([0, 0]);

		press(2, [300, 0]);
		for (let y = 10; y <= 50; y += 10) {
			move(1, [200, y]);
			move(2, [300, y]);
		}
		lift(1, [200, 50]);
		lift(2, [300, 50]);

		expect(drawn).toHaveLength(0);
		expect(aborted).toBe(1);
		expect(map.view.getCenter()![1]).toBeGreaterThan(20);
	});

	it("would jump between fingers without it", () => {
		draw("freehand", false);
		press(1, [0, 0]);
		move(1, [30, 0]);
		press(2, [500, 500]);
		move(2, [510, 510]);
		move(2, [520, 520]);
		lift(2, [520, 520]);
		move(1, [60, 0]);
		lift(1, [60, 0]);
		expect(points(drawn[0])).toContainEqual([510, 510]);
	});

	it("finishes the stroke when the pen lifts, though a palm's still down", () => {
		draw("freehand");
		press(1, [0, 0], "pen");
		move(1, [50, 0], "pen");
		press(2, [500, 500]);
		lift(1, [50, 0], "pen");
		expect(drawn).toHaveLength(1);
		move(2, [400, 400]);
		lift(2, [400, 400]);
		expect(drawn).toHaveLength(1);
		expect(map.view.getCenter()).toEqual([0, 0]);
	});

	it.each(["touch", "pen"])("draws a rectangle and a circle in one drag without moving the map (%s)", (type) => {
		for (const shape of ["rectangle", "circle"] as const) {
			draw(shape);
			press(1, [100, 100], type);
			move(1, [150, 120], type);
			move(1, [200, 180], type);
			lift(1, [200, 180], type);
			tools.pop();
		}
		expect(drawn).toHaveLength(2);
		expect(box(drawn[0])).toEqual([100, 100, 200, 180]);
		const [left, , right] = box(drawn[1]);
		expect((left + right) / 2).toBeCloseTo(100, 0);
		expect(map.view.getCenter()).toEqual([0, 0]);
	});

	it.each(["line", "arrow"] as const)("draws a straight %s in one drag", (shape) => {
		draw(shape);
		press(1, [0, 0]);
		move(1, [50, 90]);
		move(1, [100, 10]);
		lift(1, [100, 10]);
		expect(points(drawn[0])).toEqual([
			[0, 0],
			[100, 10],
		]);
	});

	it("pans and zooms with two fingers, drawing nothing", () => {
		draw("rectangle");
		press(1, [100, 100]);
		move(1, [105, 100]);
		press(2, [200, 100]);
		for (let step = 0; step <= 10; step++) {
			move(1, [105 - step * 5, 100 + step * 5]);
			move(2, [200 + step * 5, 100 + step * 5]);
		}
		lift(2, [250, 150]);
		// The finger left behind doesn't start drawing.
		move(1, [80, 160]);
		lift(1, [80, 160]);

		expect(drawn).toHaveLength(0);
		expect(aborted).toBe(1);
		expect(map.view.getResolution()).toBeLessThan(1);
		expect(map.view.getCenter()![1]).not.toBeCloseTo(0);

		// And the tool still works afterwards.
		press(3, [0, 0]);
		move(3, [50, 50]);
		lift(3, [50, 50]);
		expect(drawn).toHaveLength(1);
	});

	it("lets the pen take over from a palm that landed first", () => {
		draw("freehand");
		press(1, [500, 500]);
		move(1, [530, 500]);
		press(2, [0, 0], "pen");
		move(1, [540, 500]);
		move(2, [40, 0], "pen");
		move(2, [80, 0], "pen");
		lift(2, [80, 0], "pen");
		lift(1, [540, 500]);
		expect(drawn).toHaveLength(1);
		expect(points(drawn[0])).toEqual([
			[0, 0],
			[40, 0],
			[80, 0],
		]);
		expect(map.view.getCenter()).toEqual([0, 0]);
	});

	it("throws the shape away when the system cancels the touch", () => {
		draw("freehand");
		press(1, [0, 0]);
		move(1, [50, 0]);
		send("pointerup", 1, [50, 0], "touch", "pointercancel");
		expect(drawn).toHaveLength(0);
		expect(aborted).toBe(1);
	});

	it("pinches between a polygon's corners without adding one or losing it", () => {
		draw("polygon");
		const tap = (id: number, at: number[]) => {
			press(id, at);
			lift(id, at);
		};
		tap(1, [0, 0]);
		tap(2, [100, 0]);
		// The first finger stays put, so its lift looks like a tap.
		press(3, [300, 300]);
		press(4, [400, 400]);
		move(4, [420, 420]);
		move(4, [450, 450]);
		lift(4, [450, 450]);
		lift(3, [300, 300]);
		expect(map.view.getResolution()).toBeLessThan(1);
		expect(aborted).toBe(0);
		tap(5, [100, 100]);
		tap(6, [0, 0]);
		expect((drawn[0].getGeometry() as Polygon).getCoordinates()[0]).toEqual([
			[0, 0],
			[100, 0],
			[100, 100],
			[0, 0],
		]);
	});

	it("leaves the mouse as it was: two clicks draw, a drag pans", () => {
		draw("rectangle");
		press(1, [0, 0], "mouse");
		move(1, [50, 0], "mouse");
		move(1, [90, 0], "mouse");
		lift(1, [90, 0], "mouse");
		expect(drawn).toHaveLength(0);
		expect(map.view.getCenter()![0]).not.toBe(0);

		press(1, [10, 10], "mouse");
		lift(1, [10, 10], "mouse");
		send("pointermove", 1, [60, 70], "mouse");
		press(1, [60, 70], "mouse");
		lift(1, [60, 70], "mouse");
		expect(box(drawn[0])).toEqual([10, 10, 60, 70]);
	});

	it("moves a shape waiting to be named with one finger, and the map with two or off it", () => {
		const shape = new Feature(new LineString([[0, 0], [10, 0]]));
		add(translatePending(null, shape));
		map.under = shape;
		press(1, [0, 0]);
		move(1, [30, 0]);
		expect(map.view.getCenter()).toEqual([0, 0]);
		press(2, [130, 0]);
		for (let y = 10; y <= 50; y += 10) {
			move(1, [30, y]);
			move(2, [130, y]);
		}
		lift(2, [130, 50]);
		lift(1, [30, 50]);
		expect(points(shape)[0]).toEqual([30, 0]);
		expect(map.view.getCenter()![1]).toBeGreaterThan(20);

		// And it can be picked up again.
		press(4, [0, 0]);
		move(4, [10, 0]);
		lift(4, [10, 0]);
		expect(points(shape)[0]).toEqual([40, 0]);

		const center = map.view.getCenter();
		map.under = null;
		press(3, [0, 0]);
		move(3, [10, 0]);
		move(3, [50, 0]);
		lift(3, [50, 0]);
		expect(points(shape)[0]).toEqual([40, 0]);
		expect(map.view.getCenter()).not.toEqual(center);
	});
});

describe("straightLine", () => {
	it("keeps the line when Draw takes the last point off to finish", () => {
		const projection = new Projection({ code: "test", units: "pixels" });
		const line = straightLine([[0, 0], [5, 5]], undefined as never, projection) as LineString;
		straightLine([[0, 0]], line, projection);
		expect(line.getCoordinates()).toEqual([
			[0, 0],
			[5, 5],
		]);
	});
});
