import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameState } from "ol/Map";
import { slideGeometry, sliceSources, tileLayer } from "./OpenLayers";

// OpenLayers asks for the lower zoom levels in a setTimeout after each frame.
// A layer taken off the map before that runs (every change of slide does it)
// has no WebGL helper by then, and it threw "Cannot read properties of
// undefined (reading 'flushBufferData')".
describe("tileLayer's leftover preload", () => {
	// Tiles make an image each, and there's no DOM here.
	beforeEach(() => vi.stubGlobal("Image", EventTarget));
	afterEach(() => vi.unstubAllGlobals());

	const size = { width: 1000, height: 1000 };
	const geometry = slideGeometry(size, 256, null);

	// A layer that's drawn a frame, and what its preload timer goes on to do.
	const drawnLayer = () => {
		const layer = tileLayer();
		layer.setSource(sliceSources({ slideId: "000", baseUrl: "http://tiler/slides/000/", tileSize: 256 }, geometry, size)(null));
		const renderer = layer.getRenderer()!;
		const helper = { flushBufferData: vi.fn(), dispose: vi.fn(), getGL: () => ({ createTexture: () => ({}) }) };
		Object.assign(renderer, { helper });
		const queued: unknown[] = [];
		const frame = {
			viewState: { projection: geometry.projection, center: [500, -500], resolution: 1, rotation: 0 },
			size: [1000, 1000],
			pixelRatio: 1,
			wantedTiles: {},
			tileQueue: { isKeyQueued: () => false, enqueue: (item: unknown) => queued.push(item) },
		} as unknown as FrameState;
		const lookup = { tileIds: new Set<string>(), representationsByZ: {} };
		return { layer, helper, queued, preload: () => renderer.enqueueTiles(frame, geometry.extent, 1, lookup, 1) };
	};

	it("still asks for the lower levels while it's on the map", () => {
		const { queued, preload } = drawnLayer();
		preload();
		expect(queued.length).toBeGreaterThan(1);
	});

	it("does nothing once it's off the map", () => {
		const { layer, helper, queued, preload } = drawnLayer();
		layer.set("map", null);
		expect(helper.dispose).toHaveBeenCalled();
		expect(preload).not.toThrow();
		expect(queued).toHaveLength(0);
	});
});
