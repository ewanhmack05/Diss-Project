import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type Map from "ol/Map";
import View from "ol/View";
import type { BlockMap, SlideMap } from "../../context/SlideMapContext";
import type { Navigator } from "./navigation";
import { useNavigator } from "./useNavigator";

const shown = vi.hoisted(() => ({ view: "2d", slideMap: null as unknown, block: null as unknown }));
vi.mock("../../context/SliceContext", () => ({ useSliceContext: () => ({ view: shown.view }) }));
vi.mock("../../context/SlideMapContext", () => ({ useSlideMapContext: () => ({ slideMap: shown.slideMap, block: shown.block }) }));

function navigator(): Navigator | null {
	const found: (Navigator | null)[] = [];
	const Probe = () => {
		found.push(useNavigator());
		return null;
	};
	renderToStaticMarkup(createElement(Probe));
	return found[0];
}

// The panel used to turn and move the 2D map underneath, with 3D on top of it.
describe("what the Navigation panel moves", () => {
	const block = { pan: vi.fn(), zoomTo: vi.fn() } as unknown as BlockMap;
	let view: View;

	beforeEach(() => {
		view = new View({ center: [500, -500], resolutions: [16, 8, 4, 2, 1], resolution: 8 });
		const slideMap: SlideMap = { map: { getView: () => view } as unknown as Map, extent: [0, -1000, 1000, 0], objectivePower: null, zoomLabel: null };
		Object.assign(shown, { view: "2d", slideMap, block: null });
	});

	it("is the map in 2D", () => {
		const map = navigator()!;
		expect(map.resolution()).toBe(8);
		expect([map.furthest, map.closest]).toEqual([16, 1]);
		map.zoomTo(2);
		expect(view.getResolution()).toBe(2);
	});

	it("is the block in 3D, and leaves the map alone", () => {
		Object.assign(shown, { view: "3d", block });
		navigator()!.zoomTo(2);
		expect(block.zoomTo).toHaveBeenCalledWith(2);
		expect(view.getResolution()).toBe(8);
	});

	it("is nothing while the block loads, not the map behind it", () => {
		Object.assign(shown, { view: "3d", block: null });
		expect(navigator()).toBeNull();
	});

	it("says when the map's zoom changes, until it's stopped", () => {
		const heard = vi.fn();
		const stop = navigator()!.onZoom(heard);
		view.setResolution(4);
		expect(heard).toHaveBeenCalledTimes(1);
		stop();
		view.setResolution(2);
		expect(heard).toHaveBeenCalledTimes(1);
	});
});
