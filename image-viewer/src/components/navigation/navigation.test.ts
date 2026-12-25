import Map from "ol/Map";
import View from "ol/View";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewportFrom, viewportRing } from "../realtime/realtime";
import { lookAtPoint, panScreens, screenStep, showWholeSlide, zoomToExtent, zoomToResolution } from "./navigation";

const SIZE: [number, number] = [1500, 850];

describe("screenStep", () => {
	it.each([
		["right", [1, 0], [4750, -1000]],
		["left", [-1, 0], [-2750, -1000]],
		["up", [0, 1], [1000, 1125]],
		["down", [0, -1], [1000, -3125]],
	] as const)("goes exactly one screen %s", (_, step, to) => {
		expect(screenStep([1000, -1000], 2.5, 0, SIZE, step)).toEqual(to);
	});

	it("goes half as far zoomed in twice as close", () => {
		expect(screenStep([0, 0], 4, 0, SIZE, [1, 0])[0]).toBe(6000);
		expect(screenStep([0, 0], 2, 0, SIZE, [1, 0])[0]).toBe(3000);
	});

	// The edge you leave is the edge you arrive at: nothing missed, nothing seen twice.
	it.each([0, 0.4, Math.PI / 2, -2])("puts the two screens edge to edge, turned by %s", (rotation) => {
		const from: [number, number] = [5000, -7000];
		const corners = (center: [number, number]) => viewportRing(viewportFrom(center, 2, rotation, SIZE)).slice(0, 4);
		const here = corners(from);
		for (const step of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
			const there = corners(screenStep(from, 2, rotation, SIZE, step));
			const shared = here.filter(([x, y]) => there.some(([a, b]) => Math.hypot(a - x, b - y) < 1e-6));
			expect(shared).toHaveLength(2);
		}
	});
});

describe("panScreens", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 16));
		vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	// As much of a map as it uses - a real one needs a page.
	function mapAt(center: [number, number]) {
		const view = new View({ center, resolution: 2, resolutions: [64, 32, 16, 8, 4, 2, 1] });
		return { map: { getView: () => view } as unknown as Map, view };
	}

	it("counts quick presses in full", () => {
		const { map, view } = mapAt([0, 0]);
		panScreens(map, [1, 0], SIZE);
		vi.advanceTimersByTime(60);
		panScreens(map, [1, 0], SIZE);
		vi.advanceTimersByTime(60);
		panScreens(map, [0, -1], SIZE);
		vi.advanceTimersByTime(1000);
		expect(view.getCenter()).toEqual([6000, -1700]);
	});

	it("leaves half of the last screen showing on a half step", () => {
		const { map, view } = mapAt([0, 0]);
		panScreens(map, [-0.5, 0], SIZE);
		vi.advanceTimersByTime(1000);
		expect(view.getCenter()).toEqual([-1500, 0]);
	});

	it("zooms to a resolution in the middle of a move, and no further than the slide goes", () => {
		const { map, view } = mapAt([0, 0]);
		panScreens(map, [1, 0], SIZE);
		zoomToResolution(map, 8);
		expect([view.getResolution(), view.getAnimating()]).toEqual([8, false]);
		zoomToResolution(map, 1000);
		expect(view.getResolution()).toBe(64);
	});

	it("goes back to the whole slide", () => {
		const { map, view } = mapAt([0, 0]);
		view.setViewportSize([1000, 1000]);
		showWholeSlide({ map, extent: [0, -32000, 32000, 0] });
		vi.advanceTimersByTime(1000);
		expect([view.getCenter(), view.getResolution()]).toEqual([[16000, -16000], 32]);
	});

	it("goes to a point, zooming in only from further out", () => {
		const { map, view } = mapAt([0, 0]);
		lookAtPoint(map, [300, -400]);
		vi.advanceTimersByTime(1000);
		expect([view.getCenter(), view.getResolution()]).toEqual([[300, -400], 2]);
		view.setResolution(32);
		lookAtPoint(map, [500, -600]);
		vi.advanceTimersByTime(1000);
		expect([view.getCenter(), view.getResolution()]).toEqual([[500, -600], 4]);
	});

	it("fits a line with room round it, and goes to full detail for one with no length", () => {
		const { map, view } = mapAt([0, 0]);
		const sized = { ...map, getSize: () => SIZE } as unknown as Map;
		zoomToExtent(sized, [1000, -3000, 9000, -2000]);
		vi.advanceTimersByTime(1000);
		expect([view.getCenter(), view.getResolution()]).toEqual([[5000, -2500], 8000 / (SIZE[0] - 160)]);
		zoomToExtent(sized, [300, -400, 300, -400]);
		vi.advanceTimersByTime(1000);
		expect([view.getCenter(), view.getResolution()]).toEqual([[300, -400], 1]);
	});

	it("starts from where you are after anything else moves the map", () => {
		const { map, view } = mapAt([0, 0]);
		panScreens(map, [1, 0], SIZE);
		vi.advanceTimersByTime(60);
		view.cancelAnimations();
		view.setCenter([500, -500]);
		panScreens(map, [1, 0], SIZE);
		vi.advanceTimersByTime(1000);
		expect(view.getCenter()).toEqual([3500, -500]);
	});
});
