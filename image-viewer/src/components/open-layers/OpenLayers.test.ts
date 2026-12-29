import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tileUrl } from "../messages/previewTiles";
import { rememberVersion } from "./tileQuery";
import Projection from "ol/proj/Projection";
import View from "ol/View";
import {
	capResolutionsAtNativeScale,
	clampOverviewBoxSize,
	followMainView,
	OVERVIEW_CONTEXT,
	overviewView,
	wholeSlideView,
	getExtent,
	computeResolutionLadder,
	niceScaleValue,
	chooseScaleBarLength,
	formatScaleLength,
	mapInteractions,
	magnificationAt,
	slideGeometry,
	sliceSources,
} from "./OpenLayers";
import type Zoomify from "ol/source/Zoomify";
import MouseWheelZoom from "ol/interaction/MouseWheelZoom";
import DragPan from "ol/interaction/DragPan";
import KeyboardPan from "ol/interaction/KeyboardPan";
import KeyboardZoom from "ol/interaction/KeyboardZoom";

describe("mapInteractions", () => {
	// DragZoom makes its box's div when it's built, and these tests have no DOM.
	beforeAll(() => vi.stubGlobal("document", { createElement: () => ({ style: {} }) }));
	afterAll(() => vi.unstubAllGlobals());

	// A target with a tabindex that hasn't got focus - the pointer's over the map
	// while you're typing in a panel. A focus check would look at the target.
	const event = {
		map: {
			getTargetElement: () => {
				throw new Error("asked whether the map has focus");
			},
		},
		originalEvent: { pointerId: 1, button: 0, isPrimary: true, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false },
	};
	const conditionOf = (type: new () => object) => {
		const found = mapInteractions()
			.getArray()
			.find((interaction) => interaction instanceof type);
		expect(found).toBeDefined();
		return (found as unknown as { condition_: (e: typeof event) => boolean }).condition_;
	};

	it("scrolls and drags without the map needing focus", () => {
		expect(conditionOf(MouseWheelZoom)(event)).toBe(true);
		expect(conditionOf(DragPan)(event)).toBe(true);
	});

	it("still has the keyboard ones, for arrow keys and +/-", () => {
		const types = mapInteractions().getArray();
		expect(types.some((interaction) => interaction instanceof KeyboardPan)).toBe(true);
		expect(types.some((interaction) => interaction instanceof KeyboardZoom)).toBe(true);
	});
});

describe("computeResolutionLadder", () => {
	it("halves both dimensions until they fit in one tile", () => {
		// 7436x15494, tileSize 256 - matches CMU-1's actual ladder.
		expect(computeResolutionLadder({ width: 7436, height: 15494 }, 256)).toEqual([64, 32, 16, 8, 4, 2, 1]);
	});

	it("needs more halvings for a much larger slide", () => {
		// 101832x219976, tileSize 256 - matches slide 003's actual ladder.
		expect(computeResolutionLadder({ width: 101832, height: 219976 }, 256)).toEqual([1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1]);
	});

	it("is just [1] when the slide already fits in one tile", () => {
		expect(computeResolutionLadder({ width: 200, height: 100 }, 256)).toEqual([1]);
	});
});

describe("capResolutionsAtNativeScale", () => {
	it("returns the ladder unchanged when there is no objectivePower", () => {
		const ladder = [64, 32, 16, 8, 4, 2, 1];
		expect(capResolutionsAtNativeScale(ladder, null)).toEqual(ladder);
	});

	it("trims intermediate tiers coarser than objectivePower but keeps the whole-slide tier", () => {
		// CMU-1: the whole-slide tier (64) sits below x1 (20/64 < 1) - kept
		// anyway per the rule below - while the merely-intermediate 32 (also
		// above objectivePower, but not the whole-slide tier) still gets
		// trimmed, same as before.
		expect(capResolutionsAtNativeScale([64, 32, 16, 8, 4, 2, 1], 20)).toEqual([64, 16, 8, 4, 2, 1]);
	});

	it("always keeps the whole-slide tier even when it is far below objectivePower", () => {
		// Regression test: slide 003 (101832x219976, objectivePower 20) - the
		// whole-slide tier (1024) sits at 20/1024 ~= 0.02x, way below x1, but
		// excluding it (the old behaviour) left no way to zoom out far enough
		// to see the whole slide at all.
		const ladder = [1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1];
		const capped = capResolutionsAtNativeScale(ladder, 20);
		expect(capped[0]).toBe(1024);
		expect(capped).toEqual([1024, 16, 8, 4, 2, 1]);
	});

	it("keeps the whole-slide tier as the sole entry when the rest of the ladder is degenerate", () => {
		expect(capResolutionsAtNativeScale([1024], 20)).toEqual([1024]);
	});

	it("is a no-op when the whole-slide tier already sits at or under objectivePower", () => {
		expect(capResolutionsAtNativeScale([16, 8, 4, 2, 1], 20)).toEqual([16, 8, 4, 2, 1]);
	});
});

describe("clampOverviewBoxSize", () => {
	it("leaves the box alone when both dimensions already clear the minimum", () => {
		expect(clampOverviewBoxSize(23.13, 14.87, 6)).toEqual({ width: 23.13, height: 14.87 });
	});

	it("floors a dimension that has shrunk below the minimum", () => {
		// Regression test: slide 003 (101832x219976, ~14x CMU-1's linear size)
		// renders a viewport box of ~1.6x1.0px at native zoom - the box was
		// there, just too small to see. Each dimension floors independently.
		expect(clampOverviewBoxSize(1.63, 1.05, 6)).toEqual({ width: 6, height: 6 });
	});

	it("floors only the dimension that needs it", () => {
		expect(clampOverviewBoxSize(2, 40, 6)).toEqual({ width: 6, height: 40 });
	});

	it("floors to the minimum when the box has not been measured yet (NaN)", () => {
		expect(clampOverviewBoxSize(NaN, NaN, 6)).toEqual({ width: 6, height: 6 });
	});
});

describe("niceScaleValue", () => {
	it("picks 5 when the fraction is 5 or above", () => {
		expect(niceScaleValue(73)).toBe(50);
	});

	it("picks 2 when the fraction is between 2 and 5", () => {
		expect(niceScaleValue(38)).toBe(20);
	});

	it("picks 1 when the fraction is between 1 and 2", () => {
		expect(niceScaleValue(14)).toBe(10);
	});

	it("handles a value already exactly on a step", () => {
		expect(niceScaleValue(500)).toBe(500);
	});

	it("handles values below 1", () => {
		expect(niceScaleValue(0.34)).toBeCloseTo(0.2, 10);
	});

	it("is 0 for a non-positive input", () => {
		expect(niceScaleValue(0)).toBe(0);
		expect(niceScaleValue(-5)).toBe(0);
	});
});

describe("chooseScaleBarLength", () => {
	it("picks a round micron length that fits within maxWidthPx", () => {
		// 1 screen px = 2 microns, capped at 80px -> up to 160 microns -> nice value 100
		const result = chooseScaleBarLength(2, 80);
		expect(result.length).toBe(100);
		expect(result.widthPx).toBe(50);
	});

	it("scales down for a coarser resolution", () => {
		// 1 screen px = 50 microns, capped at 80px -> up to 4000 microns -> nice value 2000
		const result = chooseScaleBarLength(50, 80);
		expect(result.length).toBe(2000);
		expect(result.widthPx).toBe(40);
	});

	it("is zero-length when there is nothing sensible to scale (non-positive input)", () => {
		expect(chooseScaleBarLength(0, 80)).toEqual({ length: 0, widthPx: 0 });
		expect(chooseScaleBarLength(-1, 80)).toEqual({ length: 0, widthPx: 0 });
	});

	it("is zero-length for a non-finite input rather than propagating NaN/Infinity", () => {
		expect(chooseScaleBarLength(NaN, 80)).toEqual({ length: 0, widthPx: 0 });
		expect(chooseScaleBarLength(Infinity, 80)).toEqual({ length: 0, widthPx: 0 });
	});
});

describe("formatScaleLength", () => {
	it("formats a pixel length with no unit conversion", () => {
		expect(formatScaleLength(100, "pixel")).toBe("100 px");
	});

	it("formats a micron length under 1000 as µm", () => {
		expect(formatScaleLength(500, "micron")).toBe("500 µm");
	});

	it("formats exactly 1000 microns as 1mm with no rounding artefacts", () => {
		expect(formatScaleLength(1000, "micron")).toBe("1 mm");
	});

	it("formats a larger nice micron value as an exact mm value", () => {
		expect(formatScaleLength(2000, "micron")).toBe("2 mm");
		expect(formatScaleLength(5000, "micron")).toBe("5 mm");
	});
});

describe("overview following the main view", () => {
	// Slide 003 in a 1600x900 main map and a 10em (160px) overview.
	const size = { width: 101832, height: 219976 };
	const extent = getExtent(size);
	const projection = new Projection({ code: "test", units: "pixels", extent });
	const mainSize = [1600, 900];
	const wholeSlideRes = 219976 / 160;

	function views(center: number[], resolution: number) {
		const main = new View({ projection, resolutions: computeResolutionLadder(size, 256), center, resolution });
		const overview = overviewView(projection, extent);
		overview.setViewportSize([160, 160]);
		return { main, overview };
	}

	it("uses OverviewMap's own ratio, so its per-render check leaves the frame alone", () => {
		expect(OVERVIEW_CONTEXT).toBeCloseTo(3.6515, 4);
		// OverviewMap re-frames when the box is outside 10%-75% of the overview.
		expect(1 / OVERVIEW_CONTEXT).toBeGreaterThan(0.1);
		expect(1 / OVERVIEW_CONTEXT).toBeLessThan(0.75);
	});

	it("zooms in around the viewport when the main view is zoomed in", () => {
		const { main, overview } = views([50000, -110000], 4);
		followMainView(overview, main, mainSize);
		expect(overview.getResolution()).toBeCloseTo((1600 * 4 * OVERVIEW_CONTEXT) / 160);
		expect(overview.getCenter()).toEqual([50000, -110000]);
	});

	it("keeps the same zoom and pans along while you drag", () => {
		const { main, overview } = views([50000, -110000], 4);
		followMainView(overview, main, mainSize);
		const zoom = overview.getResolution();
		for (const step of [1000, 2000, 3000]) {
			main.setCenter([50000 + step, -110000 + step]);
			followMainView(overview, main, mainSize);
			expect(overview.getResolution()).toBeCloseTo(zoom!);
			expect(overview.getCenter()).toEqual([50000 + step, -110000 + step]);
		}
	});

	it("shows the whole slide, centred, once zoomed out past it", () => {
		const { main, overview } = views([30000, -60000], 1024);
		followMainView(overview, main, mainSize);
		expect(overview.getResolution()).toBeCloseTo(wholeSlideRes);
		expect(overview.getCenter()).toEqual([101832 / 2, -219976 / 2]);
	});

	it("doesn't show past the slide's edge when you're near it", () => {
		const { main, overview } = views([500, -500], 4);
		followMainView(overview, main, mainSize);
		const res = overview.getResolution()!;
		const half = 80 * res;
		expect(overview.getCenter()).toEqual([half, -half]);
	});

	it("shows the same area in more detail when the overview is expanded", () => {
		const { main, overview } = views([50000, -110000], 4);
		followMainView(overview, main, mainSize);
		const smallRes = overview.getResolution()!;
		overview.setViewportSize([384, 384]);
		followMainView(overview, main, mainSize);
		expect(overview.getResolution()).toBeCloseTo((smallRes * 160) / 384);
		expect(overview.getCenter()).toEqual([50000, -110000]);
	});

	it("does nothing before the main map has a size", () => {
		const { main, overview } = views([50000, -110000], 4);
		const before = overview.getCenter();
		followMainView(overview, main, undefined);
		expect(overview.getCenter()).toEqual(before);
	});
});

describe("wholeSlideView", () => {
	const { extent, projection } = slideGeometry({ width: 101832, height: 219976 }, 256, 40);

	it("stays on the whole slide whatever OverviewMap asks for", () => {
		const view = wholeSlideView(projection, extent, [160, 160]);
		view.setViewportSize([160, 160]);
		const stillWhole = () => {
			expect(view.getResolution()).toBeCloseTo(219976 / 160);
			expect(view.getCenter()).toEqual([101832 / 2, -219976 / 2]);
		};
		stillWhole();
		// Its own re-frame, then its recentre.
		view.fit([500, -1500, 1500, -500]);
		stillWhole();
		view.setCenter([500, -500]);
		stillWhole();
	});
});

describe("sliceSources", () => {
	// OpenLayers makes one for every Zoomify source, and node hasn't got it.
	beforeAll(() => vi.stubGlobal("Image", EventTarget));
	afterAll(() => vi.unstubAllGlobals());

	const size = { width: 7436, height: 15494 };
	const address = (slice: number | null, smoothEdges?: boolean) => {
		const sources = sliceSources({ slideId: "000", baseUrl: "/tiler/slides/000/", tileSize: 256, smoothEdges }, slideGeometry(size, 256, 20), size);
		const source = sources(slice) as unknown as Zoomify;
		return source.getTileUrlFunction()([3, 1, 2], 1, source.getProjection()!);
	};

	it("asks for smooth edges only when they're on", () => {
		expect(address(null)).toBe("/tiler/slides/000/TileGroup0/3-1-2.jpg");
		expect(address(null, true)).toBe("/tiler/slides/000/TileGroup0/3-1-2.jpg?smooth=true");
	});

	// So a slide that's been replaced isn't drawn from the tiles kept of the old one.
	it("puts in what the tiler last said its files were", () => {
		rememberVersion("000", "a1b2c3");
		try {
			expect(address(null)).toBe("/tiler/slides/000/TileGroup0/3-1-2.jpg?v=a1b2c3");
			expect(address(null, true)).toBe("/tiler/slides/000/TileGroup0/3-1-2.jpg?v=a1b2c3&smooth=true");
			expect(address(4, true)).toBe(tileUrl("/tiler", "000", { z: 3, x: 1, y: 2 }, 4));
		} finally {
			rememberVersion("000", undefined);
		}
	});

	it("leaves a volume's slices as they are", () => {
		expect(address(4, true)).toBe("/tiler/slides/000/slice/4/TileGroup0/3-1-2.jpg");
	});
});

// Each slide gets its own view from this when the map moves to it, so two
// slides of different sizes can't share a zoom ladder or an edge.
describe("slideGeometry", () => {
	it("is the slide's own extent and ladder", () => {
		const geometry = slideGeometry({ width: 7436, height: 15494 }, 256, 20);
		expect(geometry.extent).toEqual([0, -15494, 7436, 0]);
		expect(geometry.resolutions).toEqual([64, 32, 16, 8, 4, 2, 1]);
		expect(geometry.viewResolutions).toEqual([64, 16, 8, 4, 2, 1]);
		expect(geometry.projection.getExtent()).toEqual(geometry.extent);
	});

	it("differs between slides, so moving from one to the other can't keep the old one's", () => {
		const small = slideGeometry({ width: 7436, height: 15494 }, 256, 20);
		const big = slideGeometry({ width: 101832, height: 219976 }, 256, 20);
		expect(big.resolutions[0]).toBe(1024);
		expect(small.resolutions[0]).toBe(64);
		expect(big.extent).not.toEqual(small.extent);
		expect(big.projection).not.toBe(small.projection);
	});

	it("keeps the whole ladder when there's no objective power", () => {
		const geometry = slideGeometry({ width: 7436, height: 15494 }, 256, null);
		expect(geometry.viewResolutions).toEqual(geometry.resolutions);
	});
});

describe("magnificationAt", () => {
	it("is the objective power at native resolution, and less zoomed out", () => {
		expect(magnificationAt(1, [1024, 1], 20)).toBe(20);
		expect(magnificationAt(1024, [1024, 1], 20)).toBeCloseTo(0.0195);
	});

	it("is relative to the whole slide when there's no objective power", () => {
		expect(magnificationAt(64, [64, 32, 1], null)).toBe(1);
		expect(magnificationAt(1, [64, 32, 1], null)).toBe(64);
	});
});
