import { Map, View } from "ol";
import WebGLTileLayer, { type Options as WebGLTileLayerOptions } from "ol/layer/WebGLTile";
import Zoomify from "ol/source/Zoomify";
import Projection from "ol/proj/Projection";
import OverviewMap from "ol/control/OverviewMap";
import { defaults as defaultInteractions } from "ol/interaction/defaults";
import Control from "ol/control/Control";
import { getCenter, getHeight, getWidth, scaleFromCenter } from "ol/extent";
import type BaseLayer from "ol/layer/Base";
import type { EventsKey } from "ol/events";
import { unByKey } from "ol/Observable";
import { DEFAULT_ADJUSTMENTS, type ImageAdjustmentValues } from "../adjustments/adjustments";
import { sliceUrlFrom } from "../depth/slices";
import { SliceLayers } from "./sliceLayers";
import { tileQuery } from "./tileQuery";

interface ImageSize {
	width: number;
	height: number;
}

// Smallest the overview's viewport-indicator box is ever allowed to shrink
// to, in CSS pixels - see clampOverviewBoxSize.
const MIN_OVERVIEW_BOX_PX = 6;

// A whole-slide image has no natural CRS, so we project it onto its own
// pixel grid (Y flipped, since OpenLayers extents grow upward).
function getExtent(size: ImageSize): number[] {
	const left = 0;
	const top = -size.height;
	const right = size.width;
	const bottom = 0;
	return [left, top, right, bottom];
}

function olProjection(extent: number[]): Projection {
	return new Projection({
		code: "image-viewer",
		units: "pixels",
		extent,
	});
}

// Same halving ladder as tiler's ZoomifyTiling.ComputeTiers / ol/source/Zoomify's
// default tierSizeCalculation: 1 (native resolution) up to however many doublings
// are needed until the whole slide fits in a single tile. Passed to the View as
// its resolutions, this caps zoom to what the slide can actually show - no
// blurring past native resolution on the zoomed-in end, no zooming out into
// empty space past "whole slide, one tile" on the other. Computed per slide
// since the ladder length depends on its dimensions.
function computeResolutionLadder(size: ImageSize, tileSize: number): number[] {
	const resolutions = [1];
	let width = size.width;
	let height = size.height;
	while (width > tileSize || height > tileSize) {
		resolutions.unshift(resolutions[0] * 2);
		width = Math.floor(width / 2);
		height = Math.floor(height / 2);
	}
	return resolutions;
}

// Excludes any *intermediate* tier coarser than "life-size" (magnification
// 1) from the ladder the main view is allowed to reach - without this,
// zooming out on a slide whose native resolution isn't objective-power-
// aligned to the tile pyramid could show it shrunk below x1 well before it
// actually needs to. Same objectivePower/resolution formula the status
// bar's magnification label uses (see attachOverviewStatusBar), so "stop
// scrolling out at x1" and "the label reads x1" agree for a slide small
// enough that x1 and "whole slide" roughly coincide.
//
// The ladder's own coarsest tier (resolutions[0] - "whole slide, one
// tile") is always kept regardless of objectivePower, though, even when
// that means going below x1: for a slide many times bigger than a single
// tile at native resolution (e.g. a large .mrxs scan), that tier can sit
// at a tiny fraction of x1, and trimming it left no way to zoom out far
// enough to see the whole slide at all - a viewer that can't show the
// whole slide defeats the point of a *whole-slide* viewer. Without
// objectivePower, the ladder's own coarsest tier already sits at exactly
// x1 by construction (see formatMagnification's fallback), so there's
// nothing to trim either way.
function capResolutionsAtNativeScale(resolutions: number[], objectivePower: number | null): number[] {
	if (objectivePower === null) return resolutions;
	const wholeSlideResolution = resolutions[0];
	const capped = resolutions.filter((resolution) => resolution <= objectivePower || resolution === wholeSlideResolution);
	return capped.length > 0 ? capped : resolutions.slice(-1);
}

// OL's OverviewMap draws the current-viewport box at its true scale relative
// to the whole slide, with no minimum size - fine for a slide a few thousand
// pixels wide, but on something like slide 003 (101832x219976, ~14x larger
// than the CMU-1 sample) the box shrinks below a visible pixel at native
// zoom, so the overview stops showing where you are at all. Floors both
// dimensions so there's always a marker on screen; NaN (box not measured
// yet) also floors to `min` rather than propagating.
function clampOverviewBoxSize(width: number, height: number, min: number): { width: number; height: number } {
	return {
		width: Number.isFinite(width) ? Math.max(width, min) : min,
		height: Number.isFinite(height) ? Math.max(height, min) : min,
	};
}

// Maps live adjustment values onto a WebGLTileLayer style: variables so a
// slider drag can update via updateStyleVariables (cheap, no shader rebuild)
// instead of setStyle. band 4 (alpha) passes through untouched - brightness/
// contrast/gamma are applied by the layer itself via the style's own
// brightness/contrast/gamma expressions, on top of the per-channel gain this
// color expression applies first.
function adjustmentsStyle(values: ImageAdjustmentValues) {
	return {
		variables: {
			red: values.red,
			green: values.green,
			blue: values.blue,
			brightness: values.brightness,
			contrast: values.contrast,
			gamma: values.gamma,
		},
		color: [
			"array",
			["clamp", ["*", ["band", 1], ["var", "red"]], 0, 1],
			["clamp", ["*", ["band", 2], ["var", "green"]], 0, 1],
			["clamp", ["*", ["band", 3], ["var", "blue"]], 0, 1],
			["band", 4],
		],
		brightness: ["var", "brightness"],
		contrast: ["var", "contrast"],
		gamma: ["var", "gamma"],
	};
}

// baseUrl must include the trailing slide segment, e.g.
// "http://localhost:5095/slides/000/" - Zoomify appends
// "TileGroup{g}/{z}-{x}-{y}.jpg" itself, matching tiler's route exactly, unless
// that's already there - it is here, so a query can go after it.
// tierSizeCalculation is left at its default ('default') deliberately -
// tiler/Slides/ZoomifyTiling.cs reimplements that exact algorithm
// server-side so client and server agree on tier/tile numbering.
//
// WebGLTileLayer (unlike ol/layer/Tile) isn't generic over its source type in
// this OL version's own typings, so it's just `WebGLTileLayer` here rather
// than parameterized on Zoomify - the source itself is still a Zoomify
// underneath. Used for both the main map's base layer and the overview's
// separate copy; only the main one ever has its style variables updated at
// runtime (see MapNode), so the overview stays a neutral reference thumbnail.
type TileLayerSource = NonNullable<WebGLTileLayerOptions["source"]>;

// WebGLTileLayer's own Options type only declares DataTileSource-based
// sources, but ol/layer/WebGLTile.js's getSourceBandCount_ works with any
// TileImage-based source too - it just falls back to a 4-band (r,g,b,a)
// default when the source doesn't declare its own bandCount, which is
// exactly Zoomify's case. This is a gap in ol's .d.ts, not a real
// runtime mismatch.
function zoomifySource(baseUrl: string, tileSize: number, size: ImageSize, projection: Projection, extent: number[], query = ""): TileLayerSource {
	const source = new Zoomify({
		url: `${baseUrl}{TileGroup}/{z}-{x}-{y}.jpg${query}`,
		size: [size.width, size.height],
		extent,
		tileSize,
		projection,
		crossOrigin: "anonymous",
	});
	return source as unknown as TileLayerSource;
}

// OpenLayers preloads in a setTimeout after each frame. Taking the layer off
// the map in between, as every change of slide does, deletes the renderer's
// WebGL helper and the timer throws - so it's skipped. OpenLayers' own
// check, in its 10.11.1 dev build, only covers a layer that's been disposed.
class SlideTileLayer extends WebGLTileLayer {
	createRenderer() {
		const renderer = super.createRenderer();
		const enqueueTiles = renderer.enqueueTiles.bind(renderer);
		renderer.enqueueTiles = (...args) => {
			if (renderer["helper"]) enqueueTiles(...args);
		};
		return renderer;
	}
}

// A tile layer with nothing in it yet - SliceLayers gives it its source.
function tileLayer(): WebGLTileLayer {
	return new SlideTileLayer({
		style: adjustmentsStyle(DEFAULT_ADJUSTMENTS),
		// Loads every lower-res level under the view too, so a tile that isn't in
		// yet shows a blurry preview instead of a white gap. Each level down is a
		// quarter of the tiles, so this adds about a third more requests.
		preload: Infinity,
	});
}

// No extent constraint on the view - annotations should be drawable outside
// the image border, so panning isn't clamped to it. resolutions (see
// computeResolutionLadder) is what keeps zoom itself within a sensible,
// slide-derived range.
function olView(projection: Projection, resolutions: number[]): View {
	return new View({
		projection,
		resolutions,
	});
}

// How much more than the main viewport the overview shows. The same ratio
// OverviewMap's own resetExtent_ uses (1 / (sqrt(MAX_RATIO / MIN_RATIO) *
// MIN_RATIO) with its 0.75 and 0.1), so its per-render check agrees with
// the frame followMainView sets and leaves it alone.
const OVERVIEW_CONTEXT = 1 / (Math.sqrt(0.75 / 0.1) * 0.1);

// Never zooms out past the whole slide or shows past its edges. The default
// max resolution would be the slide fitting 256px, which is less than the
// overview needs, so it's set well above and the showFullExtent cap (the
// whole-slide fit for the overview's size) is what actually limits it.
// Smooth clamping is off because fit() counts as moving, and the smooth
// version lets it overshoot the cap.
function overviewView(projection: Projection, extent: number[]): View {
	const aboveAnyFit = Math.max(getWidth(extent), getHeight(extent));
	return new View({
		projection,
		extent,
		showFullExtent: true,
		smoothResolutionConstraint: false,
		smoothExtentConstraint: false,
		center: getCenter(extent),
		resolution: aboveAnyFit,
		maxResolution: aboveAnyFit,
	});
}

// Frames the overview on the main viewport at OVERVIEW_CONTEXT times its
// size, so it stays at the same zoom and pans with you while you drag.
function followMainView(overview: View, main: View, mainSize: number[] | undefined): void {
	if (!mainSize) return;
	const frame = main.calculateExtent(mainSize);
	scaleFromCenter(frame, OVERVIEW_CONTEXT);
	overview.fit(frame);
}

// The whole slide, whatever the main view does. OverviewMap re-frames itself
// each time the main view moves, and can't be told not to - with one zoom level
// and nothing past the slide's edges, there's nowhere for it to go.
function wholeSlideView(projection: Projection, extent: number[], size: number[]): View {
	const resolution = Math.max(getWidth(extent) / size[0], getHeight(extent) / size[1]);
	return new View({
		projection,
		extent,
		showFullExtent: true,
		smoothResolutionConstraint: false,
		smoothExtentConstraint: false,
		center: getCenter(extent),
		resolutions: [resolution],
		resolution,
	});
}

interface BaseLayerSpec {
	slideId: string;
	baseUrl: string;
	tileSize: number;
	smoothEdges?: boolean;
}

// Each slice's tiles, for one slide. Null is the slide's own route - its
// default slice, and all a flat slide has. A volume's
// slices have no gaps to smooth, so they keep the address 3D shares with them.
function sliceSources(spec: BaseLayerSpec, geometry: SlideGeometry, size: ImageSize): (slice: number | null) => TileLayerSource {
	return (slice) =>
		zoomifySource(sliceUrlFrom(spec.baseUrl, slice), spec.tileSize, size, geometry.projection, geometry.extent, tileQuery(spec.slideId, !!spec.smoothEdges && slice === null));
}

type WatchZoom = (view: View, resolutions: number[], objectivePower: number | null) => EventsKey;

// objectivePower (openslide.objective-power) is the scanner's real
// objective magnification at native resolution - when the slide reports
// one, resolution 1 genuinely means e.g. "x40", and it scales down from
// there as you zoom out. Without it (a format that doesn't report it),
// fall back to a relative multiple of the most zoomed-out tier, which is
// the closest honest stand-in.
function magnificationAt(resolution: number, resolutions: number[], objectivePower: number | null): number {
	return objectivePower !== null ? objectivePower / resolution : resolutions[0] / resolution;
}

// To an integer once it reaches double digits (nobody needs "x40.2"), one or
// two decimal places below that so small ratios don't all collapse to 0.
function roundMagnification(value: number): number {
	if (value >= 10) return Math.round(value);
	if (value >= 1) return Math.round(value * 10) / 10;
	return Math.round(value * 100) / 100;
}

// "x1", "x40", "x0.3" etc.
function formatMagnification(value: number): string {
	return `x${roundMagnification(value)}`;
}

// A status bar above the overview map's own element, so its buttons stay put
// when the map under it grows on hover: current zoom
// as a magnification factor, and a collapse/expand toggle (using
// OverviewMap's public setCollapsed API rather than moving its internal
// button, which isn't part of its documented interface). Appended as a
// sibling of .ol-overviewmap-map rather than inside it, so it stays visible
// even when the thumbnail itself is collapsed. `overview.element` is
// protected, so the container is found by querying the DOM instead - safe
// to do right after addControl(), which appends it synchronously.
//
// The view is the slide's (see OpenLayerMap), so what comes back is called
// with each slide's own - it reads the zoom off that one from then on.
function attachOverviewStatusBar(overview: OverviewMap, container: HTMLElement): { watchZoom: WatchZoom; slot: HTMLElement; zoomLabel: HTMLElement; showMagnification: (value: number | null) => void } {
	const bar = document.createElement("div");
	bar.className = "ol-overviewmap-statusbar";

	const zoomLabel = document.createElement("span");
	zoomLabel.className = "ol-overviewmap-zoom";

	// For MapNode to put its own controls in.
	const slot = document.createElement("span");
	slot.className = "ol-overviewmap-slot";

	const toggleButton = document.createElement("button");
	toggleButton.type = "button";
	toggleButton.className = "ol-overviewmap-toggle";
	toggleButton.setAttribute("aria-label", "Toggle overview map");

	const updateToggleIcon = () => {
		toggleButton.textContent = overview.getCollapsed() ? "›" : "‹";
	};

	toggleButton.addEventListener("click", () => {
		overview.setCollapsed(!overview.getCollapsed());
		updateToggleIcon();
	});

	updateToggleIcon();

	bar.appendChild(zoomLabel);
	bar.appendChild(slot);
	bar.appendChild(toggleButton);
	container.prepend(bar);

	let ofView = 1;
	let instead: number | null = null;
	const updateZoomLabel = () => {
		zoomLabel.textContent = formatMagnification(instead ?? ofView);
	};
	const watchZoom: WatchZoom = (view, resolutions, objectivePower) => {
		const read = () => {
			ofView = magnificationAt(view.getResolution() ?? 1, resolutions, objectivePower);
			updateZoomLabel();
		};
		read();
		return view.on("change:resolution", read);
	};
	const showMagnification = (value: number | null) => {
		instead = value;
		updateZoomLabel();
	};
	return { watchZoom, slot, zoomLabel, showMagnification };
}

// Largest "nice" value (a 1-2-5 progression scaled by a power of ten) that
// doesn't exceed maxValue - the standard map-scale-bar algorithm, so the
// bar always reads a round number ("500 µm", "2 mm") rather than an
// arbitrary one ("438 µm") that happened to fit the available width.
function niceScaleValue(maxValue: number): number {
	if (maxValue <= 0) return 0;
	const exponent = Math.floor(Math.log10(maxValue));
	const base = 10 ** exponent;
	const fraction = maxValue / base;
	const step = fraction >= 5 ? 5 : fraction >= 2 ? 2 : 1;
	return step * base;
}

// Picks the bar's length (in whatever linear unit unitsPerScreenPixel is
// expressed in - microns, or raw image pixels when a slide has no mpp) and
// the on-screen pixel width that represents, capped at maxWidthPx.
function chooseScaleBarLength(unitsPerScreenPixel: number, maxWidthPx: number): { length: number; widthPx: number } {
	if (!Number.isFinite(unitsPerScreenPixel) || unitsPerScreenPixel <= 0) {
		return { length: 0, widthPx: 0 };
	}
	const length = niceScaleValue(unitsPerScreenPixel * maxWidthPx);
	return { length, widthPx: length / unitsPerScreenPixel };
}

// `length` is already a round number by construction (see niceScaleValue),
// so unlike ruler.ts's formatDistanceMicrons this never needs to round -
// just to pick µm vs mm (1-2-5 scaled by 1000 is still 1-2-5, so the
// division is always exact).
function formatScaleLength(length: number, unit: "micron" | "pixel"): string {
	if (unit === "pixel") return `${length} px`;
	return length >= 1000 ? `${length / 1000} mm` : `${length} µm`;
}

const MAX_SCALE_BAR_WIDTH_PX = 220;

// A floating scale bar, bottom-right of the map - a plain OL Control (own
// overlay element, positioned via CSS, no backing rectangle) rather than
// something attached to the overview, so it isn't tied to the overview's
// position or visibility. Bar length in microns/pixels per on-screen pixel
// is resolution (image px per screen px) times mppX (microns per image px),
// or just resolution itself when the slide has no mpp data. Only mppX (not
// mppY) is used, matching how every other map viewer's horizontal scale bar
// works - a fine approximation even for the rare non-square-pixel slide.
// watch is called with each slide's view and mpp, like the zoom label.
function buildScaleBarControl(): { control: Control; watch: (view: View, mppX: number | null) => EventsKey } {
	// Positioning (bottom/right, in em) lives on this outer element, which
	// carries no font-size of its own - .ol-scalebar-chip's bigger font-size
	// stays local to the chip's own text/padding instead of also inflating
	// the em basis the outer element's bottom/right offsets are computed
	// against, which put an unwanted gap above the toolbar the last time
	// those two things shared a font-size on the same element.
	const element = document.createElement("div");
	element.className = "ol-scalebar";

	const chip = document.createElement("div");
	chip.className = "ol-scalebar-chip";

	const line = document.createElement("div");
	line.className = "ol-scalebar-line";

	const label = document.createElement("span");
	label.className = "ol-scalebar-label";

	chip.appendChild(line);
	chip.appendChild(label);
	element.appendChild(chip);

	const watch = (view: View, mppX: number | null) => {
		const update = () => {
			const resolution = view.getResolution() ?? 1;
			const unitsPerScreenPixel = mppX !== null ? resolution * mppX : resolution;
			const { length, widthPx } = chooseScaleBarLength(unitsPerScreenPixel, MAX_SCALE_BAR_WIDTH_PX);
			line.style.width = `${widthPx}px`;
			label.textContent = formatScaleLength(length, mppX !== null ? "micron" : "pixel");
		};
		update();
		return view.on("change:resolution", update);
	};

	return { control: new Control({ element }), watch };
}

// Asked for rather than left to Map, whose own default is onFocusOnly - with a
// tabindex on the target, scrolling and dragging would then do nothing until
// the map had focus, so not while you're in a panel.
export function mapInteractions() {
	return defaultInteractions();
}

// Everything about the map that comes from the slide's own size.
interface SlideGeometry {
	extent: number[];
	projection: Projection;
	// The whole ladder, and the part of it the main view can reach.
	resolutions: number[];
	viewResolutions: number[];
}

function slideGeometry(size: ImageSize, tileSize: number, objectivePower: number | null): SlideGeometry {
	const extent = getExtent(size);
	const resolutions = computeResolutionLadder(size, tileSize);
	return { extent, projection: olProjection(extent), resolutions, viewResolutions: capResolutionsAtNativeScale(resolutions, objectivePower) };
}

// Puts another slide on a map that's already built - see OpenLayerMap.
type ShowSlide = (size: ImageSize, spec: BaseLayerSpec, objectivePower?: number | null, mppX?: number | null) => void;

// The overview, for what MapNode adds to it.
interface Overview {
	map: Map;
	slot: HTMLElement | null;
	zoomLabel: HTMLElement | null;
	// The box round the bar and the map.
	element: HTMLElement | null;
	// Shows the whole slide rather than following the main view, or goes back.
	showWholeSlide: (whole: boolean) => void;
	// Which slice's picture it is. Null is the slide's own, the default slice.
	showSlice: (slice: number | null) => void;
	// The magnification above it, when it isn't the main view's - in 3D. Null
	// puts that back.
	showMagnification: (value: number | null) => void;
}

export function OpenLayerMap(
	target: HTMLElement,
	size: ImageSize,
	spec: BaseLayerSpec,
	objectivePower: number | null = null,
	mppX: number | null = null,
	extraLayers: BaseLayer[] = [],
): { map: Map; tiles: SliceLayers<TileLayerSource>; overview: Overview; showSlide: ShowSlide; setSmoothEdges: (smooth: boolean) => void } {
	const first = slideGeometry(size, spec.tileSize, objectivePower);
	// Layers can't be shared between two Map instances, so the overview has
	// its own copy, on the default slice until it's told which.
	const overviewLayer = tileLayer();
	overviewLayer.setSource(sliceSources(spec, first, size)(null));

	const map = new Map({
		target,
		layers: [...extraLayers],
		view: olView(first.projection, first.viewResolutions),
		interactions: mapInteractions(),
	});
	// OL only hears arrow keys and +/- on its target while focus is inside it,
	// and a plain div can't take focus.
	target.tabIndex = 0;
	// Its zoom buttons are read out as "+" and a dash otherwise.
	for (const button of target.querySelectorAll<HTMLButtonElement>(".ol-zoom button")) button.setAttribute("aria-label", button.title);

	// Overview panel: a close-up around the current viewport (the whole slide
	// once you're zoomed out far enough), with a box showing the viewport -
	// draggable/clickable to reposition the main view. Needs its own explicit
	// view - left to its default, OverviewMap assumes a standard
	// web-mercator-ish projection, which silently fails to render anything in
	// our custom pixel one.
	const overview = new OverviewMap({
		view: overviewView(first.projection, first.extent),
		layers: [overviewLayer],
		collapsed: false,
		collapsible: true,
	});
	map.addControl(overview);
	// The main map's tiles - nothing until the caller says which slice to show.
	const tiles = new SliceLayers<TileLayerSource>(map.getLayers(), tileLayer, sliceSources(spec, first, size));
	const scaleBar = buildScaleBarControl();
	map.addControl(scaleBar.control);

	// Runs on 'change', before the render where OverviewMap checks its own
	// frame, so that check finds nothing to fix. Left to OverviewMap alone it
	// only re-frames when the box gets too small or leaves the overview, so it
	// jumped between zoom levels and lagged behind a drag. Both views are
	// looked up when it runs, since each slide has its own.
	const overviewMap = overview.getOverviewMap();
	let wholeSlide = false;
	let shown = { spec, geometry: first, size };
	let overviewSlice: number | null = null;
	const follow = () => {
		if (!wholeSlide) followMainView(overviewMap.getView(), map.getView(), map.getSize());
	};
	const frameOverview = () => {
		const { projection, extent } = shown.geometry;
		const overviewSize = overviewMap.getSize();
		// No size while it's folded away - it's framed when it gets one.
		const fits = wholeSlide && overviewSize && overviewSize[0] > 0 && overviewSize[1] > 0;
		overviewMap.setView(fits ? wholeSlideView(projection, extent, overviewSize) : overviewView(projection, extent));
		follow();
	};
	const showWholeSlide = (whole: boolean) => {
		if (whole === wholeSlide) return;
		wholeSlide = whole;
		frameOverview();
		map.render();
	};
	map.on("change:size", follow);
	// Grows when hovered (see MapNode.css). OL resizes its canvas itself, but
	// the frame needs refitting to the new size and the viewport box is only
	// redrawn on a main map render.
	overviewMap.on("change:size", () => {
		if (wholeSlide) frameOverview();
		else follow();
		map.render();
	});

	const overviewContainer = target.querySelector<HTMLElement>(".ol-overviewmap");
	const statusBar = overviewContainer ? attachOverviewStatusBar(overview, overviewContainer) : null;
	if (overviewContainer) {
		// OverviewMap moves the slide on a press of any button.
		overviewContainer.addEventListener("pointerdown", (event) => event.button === 2 && event.stopPropagation(), true);
		// OverviewMap recomputes the box's width/height from scratch in its own
		// 'postrender' handler (registered by addControl() above, so it runs
		// before this one on the same event) - floor it right after, every
		// frame, rather than trying to fight OL for control of the style once.
		const overviewBox = overviewContainer.querySelector<HTMLElement>(".ol-overviewmap-box");
		if (overviewBox) {
			map.on("postrender", () => {
				const { width, height } = clampOverviewBoxSize(
					parseFloat(overviewBox.style.width),
					parseFloat(overviewBox.style.height),
					MIN_OVERVIEW_BOX_PX,
				);
				overviewBox.style.width = `${width}px`;
				overviewBox.style.height = `${height}px`;
			});
		}
	}

	// A view's zoom ladder is fixed when it's made and comes from the slide's
	// size, so every slide gets a view of its own. Whatever read the last one
	// - the overview, the zoom label, the scale bar - is moved onto the new
	// one here, then it opens on the whole slide.
	let viewKeys: EventsKey[] = [];
	const watchView = (geometry: SlideGeometry, slideObjectivePower: number | null, slideMppX: number | null) => {
		unByKey(viewKeys);
		const view = map.getView();
		viewKeys = [view.on("change", follow), scaleBar.watch(view, slideMppX)];
		if (statusBar) viewKeys.push(statusBar.watchZoom(view, geometry.resolutions, slideObjectivePower));
		view.fit(geometry.extent);
	};
	watchView(first, objectivePower, mppX);

	// The map, its layers and its controls all stay - only the tiles and the
	// two views are the slide's. Nothing's rebuilt, so no GL context is made
	// or thrown away and whatever's on the other layers is left alone. The
	// tile layers go back in the pool until the caller shows a slice of the
	// new slide.
	const showSlide: ShowSlide = (nextSize, nextSpec, nextObjectivePower = null, nextMppX = null) => {
		const next = slideGeometry(nextSize, nextSpec.tileSize, nextObjectivePower);
		shown = { spec: nextSpec, geometry: next, size: nextSize };
		const sources = sliceSources(nextSpec, next, nextSize);
		tiles.reset(sources);
		overviewSlice = null;
		overviewLayer.setSource(sources(null));
		// The overview's first, so it's already the new slide's when the main
		// map tells the control its view changed.
		frameOverview();
		map.setView(olView(next.projection, next.viewResolutions));
		watchView(next, nextObjectivePower, nextMppX);
	};

	// Only the tiles change - the view and everything drawn stay put.
	const setSmoothEdges = (smoothEdges: boolean) => {
		if (!!shown.spec.smoothEdges === smoothEdges) return;
		shown = { ...shown, spec: { ...shown.spec, smoothEdges } };
		const sources = sliceSources(shown.spec, shown.geometry, shown.size);
		tiles.reload(sources);
		overviewLayer.setSource(sources(overviewSlice));
	};

	const showSlice = (slice: number | null) => {
		if (slice === overviewSlice) return;
		overviewSlice = slice;
		overviewLayer.setSource(sliceSources(shown.spec, shown.geometry, shown.size)(slice));
	};

	return {
		map,
		tiles,
		overview: {
			map: overviewMap,
			slot: statusBar?.slot ?? null,
			zoomLabel: statusBar?.zoomLabel ?? null,
			element: overviewContainer,
			showWholeSlide,
			showSlice,
			showMagnification: (value) => statusBar?.showMagnification(value),
		},
		showSlide,
		setSmoothEdges,
	};
}

export {
	getExtent,
	overviewView,
	followMainView,
	wholeSlideView,
	OVERVIEW_CONTEXT,
	computeResolutionLadder,
	capResolutionsAtNativeScale,
	formatMagnification,
	magnificationAt,
	roundMagnification,
	slideGeometry,
	sliceSources,
	tileLayer,
	clampOverviewBoxSize,
	niceScaleValue,
	chooseScaleBarLength,
	formatScaleLength,
};
export type { ImageSize, BaseLayerSpec, ShowSlide, Overview };
