import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Feature, type Map, type MapBrowserEvent } from "ol";
import type Geometry from "ol/geom/Geometry";
import LineString from "ol/geom/LineString";
import MultiPolygon from "ol/geom/MultiPolygon";
import Point from "ol/geom/Point";
import Polygon, { fromExtent } from "ol/geom/Polygon";
import { containsCoordinate, type Extent } from "ol/extent";
import type { Coordinate } from "ol/coordinate";
import Draw, { type DrawEvent } from "ol/interaction/Draw";
import DragPan from "ol/interaction/DragPan";
import DragRotate from "ol/interaction/DragRotate";
import DragZoom from "ol/interaction/DragZoom";
import DoubleClickZoom from "ol/interaction/DoubleClickZoom";
import KeyboardPan from "ol/interaction/KeyboardPan";
import KeyboardZoom from "ol/interaction/KeyboardZoom";
import MouseWheelZoom from "ol/interaction/MouseWheelZoom";
import PinchRotate from "ol/interaction/PinchRotate";
import PinchZoom from "ol/interaction/PinchZoom";
import LayerGroup from "ol/layer/Group";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import WebGLVectorLayer from "ol/layer/WebGLVector";
import VectorSource from "ol/source/Vector";
import ImageCanvasSource from "ol/source/ImageCanvas";
import { unByKey } from "ol/Observable";
import { OpenLayerMap, type ShowSlide } from "./open-layers/OpenLayers";
import {
	annotationStyle,
	annotationFlatStyle,
	annotationArrowHeadStyle,
	viewedAnnotationStyle,
	sketchStyle,
	cellCountDotFlatStyle,
	roiBoxFlatStyle,
	cellOverlayFlatStyle,
	rulerStyle,
	rulerSketchStyle,
	remoteViewportStyle,
	remoteViewportOverviewStyle,
	remoteSketchStyle,
	remoteRulerStyle,
	remoteCellCountStyle,
	comparisonResultStyle,
	sharedDotFlatStyle,
	sentAreaStyle,
} from "./open-layers/Styles";
import { featureToGeoJson, geoJsonToFeature } from "./open-layers/GeoJSON";
import { showAnnotations } from "./open-layers/annotationFeatures";
import AnnotationLayer from "./open-layers/AnnotationLayer";
import { LessDetail } from "./open-layers/LessDetail";
import { dragDraws, oneFinger } from "./open-layers/OneFinger";
import { translatePending } from "./open-layers/TranslatePending";
import { annotationRenderer, hasWebGL2 } from "./open-layers/renderer";
import { useMapSelection } from "./annotation/Select/useMapSelection";
import AnnotationHover from "./annotation/AnnotationHover";
import { useOnTheMap } from "./collections/map/useOnTheMap";
import { degreesToRadians, radiansToDegrees } from "./rotation/rotation";
import { pixelDistance, physicalDistanceMicrons, measurementLabel } from "./ruler/ruler";
import { parseCellCountDots, dotsFromHistory } from "./cell-count/CellCountDots";
import { computeViewedCellCountExtent } from "./cell-count/CellCountView";
import { compareCounts } from "./cell-count/comparison/compare";
import {
	followSlice,
	followView,
	sameView,
	sliceNote,
	viewportDisplay,
	viewportFrom,
	viewportRing,
	watchView,
	type ViewState,
} from "./realtime/realtime";
import {
	annotationSketch,
	remoteSketchFeatures,
	rulerSketch,
	remoteRulerFeatures,
	cellCountSketch,
	remoteCellCountFeatures,
	type SketchLook,
} from "./realtime/sketch";
import { useImageViewerContext } from "../context/ImageViewerContext";
import { useAiRunsContext } from "../context/AiRunsContext";
import { areaOf, areaRing } from "./ai/areaRuns";
import { cellsOn, flatPolygons, type AiRun } from "./ai/aiRuns";
import { addCells, allOutlines, crowding, nucleusRadius, paintNuclei, rgb, runTiles, tilesIn, typeMap, NUCLEI_MAX_RESOLUTION, OUTLINE_MAX_RESOLUTION, SPARSE, type RunTiles, type Tile } from "./ai/aiTiles";
import { useAnnotationGroupContext } from "../context/AnnotationGroupContext";
import { useAnnotationSelectContext } from "../context/AnnotationSelectContext";
import { useAnnotationStoreContext } from "../context/AnnotationStoreContext";
import { useDrawContext } from "../context/DrawContext";
import { useRotationContext } from "../context/RotationContext";
import { useRulerContext } from "../context/RulerContext";
import { useAdjustmentsContext } from "../context/AdjustmentsContext";
import { useCellCountDrawContext } from "../context/CellCountDrawContext";
import { useCellCountStoreContext } from "../context/CellCountStoreContext";
import { useToolbarContext } from "../context/ToolbarContext";
import { useRealtimeContext } from "../context/RealtimeContext";
import { useViewportsContext } from "../context/ViewportsContext";
import { useCollectionContext } from "../context/CollectionContext";
import { sessionSize } from "./realtime/sessionSize";
import { useNavigationContext } from "../context/NavigationContext";
import { useComparisonContext } from "../context/ComparisonContext";
import { useMessagingContext } from "../context/MessagingContext";
import { useSharedCountContext } from "../context/SharedCountContext";
import type { Annotation } from "../interfaces/Annotation";
import type { SharedDot } from "./realtime/realtime";
import { useEmitEvent } from "../context/EventContext";
import { ShapeTools, straightLine } from "./annotation/Tools";
import { sizeFacts } from "./annotation/annotationFacts";
import "./MapNode.css";
import { newId } from "../newId";
import { useSliceContext } from "../context/SliceContext";
import { countOnSlice, onSlice, sliceOf } from "./depth/markers";
import { countsToDraw, mapChanges, type DrawnFrom } from "./cell-count-map/shownCounts";
import { isVolume, keyStep, readSlices, sliceLabel, sliceWindow, wheelStepper, type Slice } from "./depth/slices";
import { isTypingTarget } from "../typing";

// three.js only loads the first time someone opens a volume in 3D.
// Cells per AI outline layer: what one live batch makes the map redraw.
interface DrawnAiRun {
	// The slice its cells are from, or null for a run that isn't tied to slices.
	slice: number | null;
	tiles: RunTiles;
	outlines: WebGLVectorLayer<VectorSource>;
	// Further out: a disc per nucleus, then the type map.
	far: ImageLayer<ImageCanvasSource>;
	// The classes to draw, by index. None picked is all of them.
	picked: ReadonlySet<number>;
	// Tiles on the outline layer now, with the size they had when drawn.
	shown: globalThis.Map<string, { size: number; features: Feature[] }>;
}

const NONE_PICKED: ReadonlySet<number> = new Set();
// Screen pixels a side of the type map's squares.
const TYPE_MAP_SQUARE = 4;

function tileFeatures(run: AiRun, tile: Tile, picked: ReadonlySet<number>): Feature[] {
	return tile.cells.flatMap((cells, i) => {
		if (cells.length === 0 || (picked.size > 0 && !picked.has(i))) return [];
		const { flat, ends } = flatPolygons(cells);
		const feature = new Feature({ geometry: new MultiPolygon(flat, "XY", ends) });
		feature.set("colour", run.classes[i].colour);
		return [feature];
	});
}

function newDrawnAiRun(run: AiRun, slice: number): DrawnAiRun {
	const tiles = runTiles(run.classes.length);
	const far = new ImageLayer({
		minResolution: OUTLINE_MAX_RESOLUTION,
		source: new ImageCanvasSource({
			ratio: 1,
			interpolate: false,
			canvasFunction: (extent, resolution, pixelRatio, [width, height]) => {
				const canvas = document.createElement("canvas");
				canvas.width = Math.round(width);
				canvas.height = Math.round(height);
				const context = canvas.getContext("2d");
				const order = run.classes
					.map((c, index) => ({ index, colour: rgb(c.colour) }))
					.filter(({ index }) => tiles.counts[index] > 0 && (drawn.picked.size === 0 || drawn.picked.has(index)))
					.sort((a, b) => tiles.counts[b.index] - tiles.counts[a.index]);
				if (!context || order.length === 0) return canvas;
				const perPixel = resolution / pixelRatio;
				const bin = TYPE_MAP_SQUARE * resolution;
				const near = resolution < NUCLEI_MAX_RESOLUTION;
				if (near || crowding(tiles, order, bin) < SPARSE) {
					const image = context.createImageData(canvas.width, canvas.height);
					// A bit over the nucleus, so it stands out from it. Far out there's room for more.
					const radius = Math.max((near ? 1.5 : 2.5) * pixelRatio, (1.4 * nucleusRadius(run.cells)) / perPixel);
					// A smaller disc would be all rim.
					const rim = radius >= 2.5 * pixelRatio ? pixelRatio : 0;
					paintNuclei(image.data, canvas.width, canvas.height, tilesIn(tiles, extent), extent, perPixel, order, radius, rim);
					context.putImageData(image, 0, 0);
					return canvas;
				}
				const { pixels, cols, rows, left, top } = typeMap(tiles, extent, bin, order);
				const small = document.createElement("canvas");
				small.width = cols;
				small.height = rows;
				small.getContext("2d")?.putImageData(new ImageData(pixels, cols, rows), 0, 0);
				context.drawImage(small, (left - extent[0]) / perPixel, (extent[3] - top) / perPixel, (cols * bin) / perPixel, (rows * bin) / perPixel);
				return canvas;
			},
		}),
	});
	const outlines = new WebGLVectorLayer({
		source: new VectorSource(),
		style: cellOverlayFlatStyle,
		disableHitDetection: true,
	});
	const drawn: DrawnAiRun = { slice: run.bySlice && slice, tiles, outlines, far, picked: NONE_PICKED, shown: new globalThis.Map() };
	return drawn;
}

const VolumeView = lazy(() => import("./depth/VolumeView"));

// How far in the 2D map goes when a click in 3D sends it somewhere - 4 slide
// pixels to a screen pixel, about a millimetre across on a laptop.
const LOOK_AT_RESOLUTION = 4;

interface SlideMetadata {
	width: number;
	height: number;
	tileSize: number;
	objectivePower: number | null;
	mppX: number | null;
	mppY: number | null;
	// Missing from a tiler from before volumes - see readSlices.
	slices?: Slice[];
	defaultSlice?: number;
	sectionMicrons?: number | null;
}

// The box is a fixed size (see RoiBoxSizeOptions) - dragging only ever
// moves it, so this just needs the last pointer position to compute each
// move's delta.
interface RoiDrag {
	last: Coordinate;
	pointerId: number;
}

// A rotation round-tripped through radians won't come back bit-for-bit
// equal, so the context<->map sync effects compare against this instead of
// using strict equality.
const ROTATION_EPSILON_DEGREES = 0.01;

// Everything that moves the map round by hand - turned off in Present.
const NAVIGATION_INTERACTIONS = [DragPan, DragRotate, DragZoom, DoubleClickZoom, KeyboardPan, KeyboardZoom, MouseWheelZoom, PinchRotate, PinchZoom];

// How close two people's dots have to be to count as the same cell in a
// comparison - about a nucleus' radius. Slides with no mpp get pixels.
const MATCH_RADIUS_MICRONS = 6;
const MATCH_RADIUS_PIXELS = 12;

// The sketch to send for a shape, or null if there's nothing to send yet.
function sketchOf(map: Map, feature: Feature<Geometry>, look: SketchLook) {
	const geometry = feature.getGeometry();
	const resolution = map.getView().getResolution();
	return geometry && resolution ? annotationSketch(geometry, look, resolution) : null;
}

// What the hub needs for one of your dots in a shared count.
// Moves the map somewhere with a glide. The turn is done straight away with the
// Rotate panel told, not animated: that panel sets the map straight on any
// difference, which would stop the whole move partway.
function glideTo(map: Map, target: { center: number[]; resolution: number; rotation?: number }, setRotationDegrees: (degrees: number) => void) {
	const view = map.getView();
	if (target.rotation !== undefined) {
		view.setRotation(target.rotation);
		setRotationDegrees(radiansToDegrees(target.rotation));
	}
	view.animate({ center: target.center, resolution: target.resolution, duration: 600 });
}

function sharedDotOf(feature: Feature<Point>): Omit<SharedDot, "connectionId"> {
	const [x, y] = feature.getGeometry()!.getCoordinates();
	return { id: String(feature.getId()), x, y, colour: feature.get("colour") as string };
}

function MapNode() {
	const { source } = useImageViewerContext();
	const { runs: aiRuns, shown: shownAiRuns, version: aiVersion, markShown: markAiShown, queue: aiQueue, areaTool, setAreaTool, area: aiArea, setArea: setAiArea, picked: aiPicked } = useAiRunsContext();
	const { annotations, selectedAnnotationId, viewedAnnotationId, setViewedAnnotationId, annotationsSource, addAnnotation } =
		useAnnotationStoreContext();
	const { groupNamed } = useAnnotationGroupContext();
	const { activeTool, colour, lineThickness, lineStyle, pending, setPending, quickDraw } = useDrawContext();
	const { rotationDegrees, setRotationDegrees, resetRotation } = useRotationContext();
	const {
		slices,
		current: currentSlice,
		setSlices,
		step: stepSlice,
		showSlice,
		volume,
		view: depthView,
		lookAt: depthLookAt,
		cameraNow,
		onCamera,
	} = useSliceContext();
	// The slide's size, for the 3D view and measuring - set with each slide.
	const [slideSize, setSlideSize] = useState<{ width: number; height: number; mppX: number | null; mppY: number | null; tileSize: number } | null>(null);
	const { shown: shownMeasurement, addMeasurement, showMeasurement, clearHistory: clearRulerHistory } = useRulerContext();
	const { values: adjustmentValues, resetValues: resetAdjustments } = useAdjustmentsContext();
	const {
		counting,
		colour: cellCountColour,
		dotSize,
		count: cellCount,
		withAnnotation,
		withRoi,
		boxSizeMicrons,
		roiConfirmed,
		pending: cellCountPending,
		incrementCount,
		decrementCount,
		setPending: setCellCountPending,
		setDotHistory,
		dotHistory,
		undoSignal,
		redoSignal,
		cancelling,
		slice: countSlice,
	} = useCellCountDrawContext();
	// A count in progress is on one slice - anywhere else its dots are hidden
	// and clicks don't add to it.
	const countHere = !volume || countSlice === null || countSlice === currentSlice;
	const mySlice = volume ? currentSlice : null;
	const { cellCounts, viewedCellCountId, setViewedCellCountId, shownGroups } = useCellCountStoreContext();
	const { activeTools } = useToolbarContext();
	const { selecting } = useAnnotationSelectContext();
	const isOnTheMap = useOnTheMap();
	const { me, others, sendViewport, sendSketch, clearSketch, addSharedDot, removeSharedDot } = useRealtimeContext();
	const { pointedAt, shown: viewportsShown } = useViewportsContext();
	const { session } = useCollectionContext();
	const { following, leader, mode: navigationMode, viewportsHidden, breakAway, lookAt } = useNavigationContext();
	const { shownArea } = useMessagingContext();
	const {
		stage: comparisonStage,
		results: comparisonResults,
		fixedRoiGeoJson: comparisonRoiGeoJson,
		start: startComparison,
	} = useComparisonContext();
	const {
		sharedCount,
		stage: sharedStage,
		doubleCounts,
		fixedRoiGeoJson: sharedRoiGeoJson,
		finishedDots,
		start: startSharedCount,
	} = useSharedCountContext();
	// Joining someone else's count - their box, not a fresh one.
	const fixedRoiGeoJson = comparisonRoiGeoJson ?? sharedRoiGeoJson;
	const sharedCounting = sharedStage === "counting";
	// Read by the click and undo/redo handlers, which don't rebuild on every change.
	const sharedRef = useRef({ stage: sharedStage, addSharedDot, removeSharedDot });
	useEffect(() => {
		sharedRef.current = { stage: sharedStage, addSharedDot, removeSharedDot };
	});
	// Also while Collections is open - its On the map tab is about them, so
	// hiding them then would be odd.
	const annotationsVisible = activeTools.includes("annotations") || activeTools.includes("collections");
	const cellCountVisible = activeTools.includes("cellcount");
	const rulerVisible = activeTools.includes("ruler");
	const aiVisible = activeTools.includes("ai");
	const emit = useEmitEvent();

	const mapElement = useRef<HTMLDivElement | null>(null);
	const mapRef = useRef<Map | null>(null);
	// The slide's tiles, one layer per slice that's loaded - see SliceLayers.
	const tilesRef = useRef<ReturnType<typeof OpenLayerMap>["tiles"] | null>(null);
	// Set once the map's built - see OpenLayerMap.
	const showSlideRef = useRef<ShowSlide | null>(null);
	const lessDetailRef = useRef<LessDetail | null>(null);
	const drawSourceRef = useRef(new VectorSource());
	// Read inside the drawend handler - a ref so typing a quick draw label
	// doesn't tear down and rebuild the Draw interaction on every keystroke.
	// Null when quick draw's off, or has no label yet.
	const quickSave =
		quickDraw.enabled && quickDraw.label.trim()
			? (shape: Pick<Annotation, "colour" | "shape" | "lineStyle" | "lineThickness" | "geoJson">) => {
					const annotation = {
						...shape,
						id: newId(),
						label: quickDraw.label.trim(),
						notes: quickDraw.notes.trim(),
						created: new Date().toISOString(),
						...sliceOf(volume, currentSlice, false),
					};
					void groupNamed(quickDraw.group).then((groupId) => addAnnotation({ ...annotation, groupId }));
				}
			: null;
	const quickSaveRef = useRef(quickSave);
	useEffect(() => {
		quickSaveRef.current = quickSave;
	});
	const cellCountDotsSourceRef = useRef(new VectorSource());
	const roiSourceRef = useRef(new VectorSource());
	// Separate from cellCountDotsSourceRef - "View" redraws a *saved* count's
	// dots, which could otherwise clash with an unrelated live counting
	// session's own dots.
	const viewedDotsSourceRef = useRef(new VectorSource());
	// Same as viewedDotsSourceRef, but for a saved count's ROI box - keeps
	// it separate from any live counting session's own box.
	const viewedRoiSourceRef = useRef(new VectorSource());
	// Every count in a group shown with its eye, bar the viewed one. One source
	// for all of them, with each count's features kept so only what changed
	// is added or taken off.
	const shownDotsSourceRef = useRef(new VectorSource());
	const shownRoiSourceRef = useRef(new VectorSource());
	const aiLayersRef = useRef(new LayerGroup());
	const aiAreasSourceRef = useRef(new VectorSource());
	const shownFeaturesRef = useRef(new globalThis.Map<string, { from: DrawnFrom; dots: Feature[]; roi: Feature | null }>());
	// A copy of the annotation picked with View on map, for its halo.
	const viewedAnnotationSourceRef = useRef(new VectorSource());
	// Everyone's dots once a comparison is revealed, plus rings round the
	// cells not everyone found.
	const comparisonSourceRef = useRef(new VectorSource());
	// Something sent in a message being looked at - see MessagingContext.
	const sentAreaSourceRef = useRef(new VectorSource());
	const comparisonLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	// Everyone's dots during a shared count, yours included, ringed in the
	// colour of whoever placed them. Kept by dot id so a new dot doesn't
	// rebuild the lot.
	const sharedDotsSourceRef = useRef(new VectorSource());
	const sharedDotFeaturesRef = useRef(new globalThis.Map<string, Feature<Point>>());
	const sharedDotsLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	// Rings round dots two people have both put on the same cell.
	const doubleCountSourceRef = useRef(new VectorSource());
	const doubleCountLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const rulerSourceRef = useRef(new VectorSource());
	// Everyone else's viewport, drawn on both the main and overview maps.
	const remoteViewportsSourceRef = useRef(new VectorSource());
	// Shapes other people are part way through drawing.
	const remoteSketchesSourceRef = useRef(new VectorSource());
	const remoteSketchesLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const remoteRulersSourceRef = useRef(new VectorSource());
	const remoteRulersLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const remoteCountsSourceRef = useRef(new VectorSource());
	// Whether our count is out there for people watching us present.
	const countSentRef = useRef(false);
	// Whether our measurement is out there, so closing the ruler only clears
	// our sketch when it's a ruler one, not an annotation half drawn.
	const rulerSentRef = useRef(false);
	const annotationsLayerRef = useRef<WebGLVectorLayer<VectorSource> | VectorLayer<VectorSource> | AnnotationLayer | null>(null);
	const annotationArrowsLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const viewedAnnotationLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const drawLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const cellCountDotsLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const roiLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const viewedDotsLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const viewedRoiLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const shownDotsLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const shownRoiLayerRef = useRef<WebGLVectorLayer<VectorSource> | null>(null);
	const rulerLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
	const roiFeatureRef = useRef<Feature<Polygon> | null>(null);
	const roiDragRef = useRef<RoiDrag | null>(null);
	const slideMetadataRef = useRef<SlideMetadata | null>(null);
	const wasCountingRef = useRef(false);
	// One entry per tally click this session, in order - the dot Feature it
	// placed, or null if withAnnotation was off at the time. Undo pops one
	// off here (and removes its dot, if any) onto the redo stack; redo does
	// the reverse. A fresh click past the last undo clears the redo stack,
	// same as any standard undo/redo.
	const cellCountHistoryRef = useRef<(Feature<Point> | null)[]>([]);
	const cellCountRedoRef = useRef<(Feature<Point> | null)[]>([]);
	const lastUndoSignalRef = useRef(undoSignal);
	const lastRedoSignalRef = useRef(redoSignal);
	// The shown measurement, for putting it back when a new line is let go of.
	const shownMeasurementRef = useRef(shownMeasurement);
	const rotationDegreesRef = useRef(rotationDegrees);
	const [error, setError] = useState<string | null>(null);
	// Bumped right after mapRef.current is (re)built - the map is constructed
	// asynchronously (after the slide-metadata fetch resolves), so nothing
	// about that assignment is visible to React's own effect scheduling.
	// Without this, the map->context rotation listener below would only ever
	// attach the first time rotationDegrees itself changes, which for a slide
	// that opens unrotated may never happen - leaving Alt+Shift+drag silently
	// unsynced until the user first touches the panel.
	const [mapVersion, setMapVersion] = useState(0);

	useEffect(() => {
		setError(null);
		resetRotation();
		clearRulerHistory();
		resetAdjustments();
		if (!mapElement.current) return;

		let cancelled = false;

		const slideUrl = `${source.tilerUrl}/slides/${source.slideId}`;
		fetch(slideUrl)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<SlideMetadata>;
			})
			.then((metadata) => {
				if (cancelled || !mapElement.current) return;
				slideMetadataRef.current = metadata;
				const { slices: slideSlices, defaultSlice, sectionMicrons } = readSlices(metadata);
				setSlideSize({ width: metadata.width, height: metadata.height, mppX: metadata.mppX, mppY: metadata.mppY, tileSize: metadata.tileSize });
				// Another slide on the map that's already there - its tiles and
				// view change, nothing else is rebuilt. What's drawn on it follows
				// from the stores loading the new slide's collection.
				if (showSlideRef.current) {
					showSlideRef.current(
						{ width: metadata.width, height: metadata.height },
						{ baseUrl: `${slideUrl}/`, tileSize: metadata.tileSize },
						metadata.objectivePower,
						metadata.mppX,
					);
					remoteRulersLayerRef.current?.setStyle(remoteRulerStyle(metadata.mppX, metadata.mppY));
					setSlices(slideSlices, defaultSlice, source.slideId, sectionMicrons);
					setMapVersion((version) => version + 1);
					return;
				}
				// Saved annotations, dots and ROI boxes draw on the GPU. The draw
				// layer (in-progress and pending shapes) and the ruler stay on
				// canvas - they only ever hold a feature or two, and need style
				// functions and text that WebGL layers don't support.
				// Nothing hit-tests these layers, so that's switched off too.
				// Saved annotations draw with less detail when zoomed out (see
				// LessDetail); everything else reads the shapes as saved from
				// annotationsSource. Our own WebGL layer is the default - it
				// works out its own levels and draws the arrowheads too, so the
				// canvas arrowhead layer only goes on the map for the others.
				const renderer = annotationRenderer(window.location.search, hasWebGL2());
				const lessDetail = renderer === "custom" ? null : new LessDetail(annotationsSource);
				lessDetailRef.current = lessDetail;
				const annotationsLayer = !lessDetail
					? new AnnotationLayer({ source: annotationsSource, visible: annotationsVisible })
					: renderer === "canvas"
						? new VectorLayer({
								source: lessDetail.source,
								style: annotationStyle,
								visible: annotationsVisible,
								// Redraws while moving, as WebGL does. By default it waits until the
								// view stops, which would look quick without doing the same work.
								updateWhileAnimating: true,
								updateWhileInteracting: true,
							})
						: new WebGLVectorLayer({
								source: lessDetail.source,
								style: annotationFlatStyle,
								visible: annotationsVisible,
								disableHitDetection: true,
							});
				annotationsLayer.set("savedAnnotations", true);
				const annotationArrowsLayer = new VectorLayer({
					source: annotationsSource,
					style: annotationArrowHeadStyle,
					visible: annotationsVisible,
				});
				// Canvas, and under the annotations layer so the halo sits behind
				// the shape. Only ever one feature.
				const viewedAnnotationLayer = new VectorLayer({
					source: viewedAnnotationSourceRef.current,
					style: viewedAnnotationStyle,
					visible: annotationsVisible,
				});
				const drawLayer = new VectorLayer({
					source: drawSourceRef.current,
					style: annotationStyle,
					visible: annotationsVisible,
				});
				const cellCountDotsLayer = new WebGLVectorLayer({
					source: cellCountDotsSourceRef.current,
					style: cellCountDotFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const roiLayer = new WebGLVectorLayer({
					source: roiSourceRef.current,
					style: roiBoxFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const shownDotsLayer = new WebGLVectorLayer({
					source: shownDotsSourceRef.current,
					style: cellCountDotFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const shownRoiLayer = new WebGLVectorLayer({
					source: shownRoiSourceRef.current,
					style: roiBoxFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const viewedDotsLayer = new WebGLVectorLayer({
					source: viewedDotsSourceRef.current,
					style: cellCountDotFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const viewedRoiLayer = new WebGLVectorLayer({
					source: viewedRoiSourceRef.current,
					style: roiBoxFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				const rulerLayer = new VectorLayer({
					source: rulerSourceRef.current,
					style: rulerStyle,
					visible: rulerVisible,
				});
				const comparisonLayer = new VectorLayer({
					source: comparisonSourceRef.current,
					style: comparisonResultStyle,
					visible: cellCountVisible,
				});
				comparisonLayerRef.current = comparisonLayer;
				const sentAreaLayer = new VectorLayer({ source: sentAreaSourceRef.current, style: sentAreaStyle });
				const sharedDotsLayer = new WebGLVectorLayer({
					source: sharedDotsSourceRef.current,
					style: sharedDotFlatStyle,
					visible: cellCountVisible,
					disableHitDetection: true,
				});
				sharedDotsLayerRef.current = sharedDotsLayer;
				const doubleCountLayer = new VectorLayer({
					source: doubleCountSourceRef.current,
					style: comparisonResultStyle,
					visible: cellCountVisible,
				});
				doubleCountLayerRef.current = doubleCountLayer;
				// Other people's sketches, rulers and viewports keep changing while
				// you pan or zoom. By default OL doesn't redraw a vector layer until
				// you stop, so they'd freeze, and anything outside where you started
				// from would be cut off. A few features each, so redrawing every
				// frame costs nothing - unlike the host's count, which can be
				// thousands of dots and is left to catch up when you stop.
				const live = { updateWhileInteracting: true, updateWhileAnimating: true };
				const remoteSketchesLayer = new VectorLayer({
					source: remoteSketchesSourceRef.current,
					style: remoteSketchStyle,
					visible: annotationsVisible,
					...live,
				});
				remoteSketchesLayerRef.current = remoteSketchesLayer;
				// Shown whatever you have open - someone measuring is worth seeing.
				const remoteRulersLayer = new VectorLayer({
					source: remoteRulersSourceRef.current,
					style: remoteRulerStyle(metadata.mppX, metadata.mppY),
					...live,
				});
				remoteRulersLayerRef.current = remoteRulersLayer;
				// The host's count while they present - shown whatever you have open.
				const remoteCountsLayer = new VectorLayer({
					source: remoteCountsSourceRef.current,
					style: remoteCellCountStyle,
				});
				const remoteViewportsLayer = new VectorLayer({
					source: remoteViewportsSourceRef.current,
					style: remoteViewportStyle,
					...live,
				});
				annotationsLayerRef.current = annotationsLayer;
				annotationArrowsLayerRef.current = annotationArrowsLayer;
				viewedAnnotationLayerRef.current = viewedAnnotationLayer;
				drawLayerRef.current = drawLayer;
				cellCountDotsLayerRef.current = cellCountDotsLayer;
				roiLayerRef.current = roiLayer;
				viewedDotsLayerRef.current = viewedDotsLayer;
				shownDotsLayerRef.current = shownDotsLayer;
				shownRoiLayerRef.current = shownRoiLayer;
				viewedRoiLayerRef.current = viewedRoiLayer;
				rulerLayerRef.current = rulerLayer;
				const { map, tiles, overviewMap, showSlide } = OpenLayerMap(
					mapElement.current,
					{ width: metadata.width, height: metadata.height },
					{ baseUrl: `${slideUrl}/`, tileSize: metadata.tileSize },
					metadata.objectivePower,
					metadata.mppX,
					[
						// Under everything drawn by people - it's background to work over.
						aiLayersRef.current,
						viewedAnnotationLayer,
						annotationsLayer,
						...(lessDetail ? [annotationArrowsLayer] : []),
						drawLayer,
						cellCountDotsLayer,
						roiLayer,
						shownDotsLayer,
						shownRoiLayer,
						viewedDotsLayer,
						viewedRoiLayer,
						comparisonLayer,
						sentAreaLayer,
						new VectorLayer({ source: aiAreasSourceRef.current, style: sentAreaStyle }),
						doubleCountLayer,
						sharedDotsLayer,
						rulerLayer,
						remoteCountsLayer,
						remoteSketchesLayer,
						remoteRulersLayer,
						remoteViewportsLayer,
					],
				);
				overviewMap.addLayer(
					new VectorLayer({
						source: remoteViewportsSourceRef.current,
						style: (feature) => remoteViewportOverviewStyle(feature, overviewMap.getSize()?.[0] ?? 0),
					}),
				);
				lessDetail?.follow(map);
				mapRef.current = map;
				tilesRef.current = tiles;
				showSlideRef.current = showSlide;
				// For scripts/map_bench.js, which turns layers off one at a time to
				// see what each costs. Dev server only.
				if (import.meta.env.DEV) {
					Object.assign(window, {
						viewerMap: {
							map,
							lessDetail,
							annotationsSource,
							layers: {
								// Whichever slice is showing.
							get tiles() {
								return tiles.current();
							},
								annotations: annotationsLayer,
								...(lessDetail ? { arrowheads: annotationArrowsLayer } : {}),
								dots: cellCountDotsLayer,
								roi: roiLayer,
								viewedDots: viewedDotsLayer,
								viewedRoi: viewedRoiLayer,
								shownDots: shownDotsLayer,
								shownRoi: shownRoiLayer,
							},
						},
					});
				}
				setSlices(slideSlices, defaultSlice, source.slideId, sectionMicrons);
				setMapVersion((version) => version + 1);
			})
			.catch(() => {
				if (!cancelled) {
					setError(`Couldn't reach the tile server for "${source.slideId}" at ${source.tilerUrl}`);
					emit("slide:load-error", { slideId: source.slideId, tilerUrl: source.tilerUrl });
				}
			});

		return () => {
			cancelled = true;
		};
	}, [source, emit, setSlices]);

	// The map lasts as long as the viewer does - a change of slide is dealt
	// with above, on the one that's there.
	useEffect(
		() => () => {
			mapRef.current?.setTarget(undefined);
			// Each WebGL layer holds its own GL context and browsers only allow
			// about 16 at once, so free them rather than leave them behind. The
			// tiles first - they keep spare layers that aren't on the map.
			tilesRef.current?.dispose();
			aiLayersRef.current.getLayers().forEach((layer) => layer.dispose());
			mapRef.current?.getLayers().forEach((layer) => layer.dispose());
			lessDetailRef.current?.dispose();
			lessDetailRef.current = null;
			mapRef.current = null;
			tilesRef.current = null;
			showSlideRef.current = null;
		},
		[],
	);

	// Keep the map's annotations layer in sync with the saved-annotations store.
	// People and groups turned off on the Collections panel's On the map tab
	// are left off, and so is anything the Saved list's search and filters
	// leave out while it's open.
	useEffect(() => {
		// A 3D marker is only on the slices it spans.
		showAnnotations(
			annotationsSource,
			annotations.filter((annotation) => onSlice(annotation, currentSlice, volume) && isOnTheMap(annotation)),
		);
	}, [annotations, annotationsSource, isOnTheMap, currentSlice, volume]);

	useMapSelection(mapRef, mapVersion, annotationsSource, annotations, annotationsVisible);

	// Tell the hub where you are whenever the view moves, the window resizes,
	// you step to another slice or turn the block in 3D. The context throttles
	// it and resends it after a reconnect.
	const sentSlice = volume ? currentSlice : null;
	const inThreeD = volume && depthView === "3d";
	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;

		const view = map.getView();
		const send = () => {
			const center = view.getCenter();
			const resolution = view.getResolution();
			const size = map.getSize();
			if (!center || resolution === undefined || !size) return;
			sendViewport({
				...viewportFrom([center[0], center[1]], resolution, view.getRotation(), [size[0], size[1]]),
				z: sentSlice,
				camera: inThreeD ? cameraNow() : null,
			});
		};

		send();
		const stopWatching = watchView(view, map, send);
		const stopCamera = onCamera(send);
		return () => {
			stopWatching();
			stopCamera();
		};
	}, [mapVersion, sendViewport, sentSlice, inThreeD, cameraNow, onCamera]);

	// Follow me and Present - keep the view on the host's (see
	// NavigationContext). Fitted to your screen, so you see roughly what they
	// do. Moving it yourself drops you out of Follow, and in Present puts you
	// straight back.
	const leaderViewport = following ? (leader?.viewport ?? null) : null;
	const locked = following && navigationMode === "present";
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !leaderViewport) return;

		const view = map.getView();
		let applying = false;
		let applied: ViewState | null = null;
		const apply = () => {
			const size = map.getSize();
			if (!size) return;
			const target = followView(leaderViewport, [size[0], size[1]]);
			applying = true;
			view.setCenter(target.center);
			view.setResolution(target.resolution);
			view.setRotation(target.rotation);
			applying = false;
			// What the view actually ended up as, after its own limits.
			const center = view.getCenter();
			const resolution = view.getResolution();
			applied = center && resolution ? { center: [center[0], center[1]], resolution, rotation: view.getRotation() } : null;
		};
		const onMove = () => {
			if (applying || !applied) return;
			const center = view.getCenter();
			const resolution = view.getResolution();
			if (!center || !resolution) return;
			if (sameView({ center: [center[0], center[1]], resolution, rotation: view.getRotation() }, applied)) return;
			if (locked) apply();
			else breakAway();
		};

		apply();
		const viewEvents = ["change:center", "change:resolution", "change:rotation"] as const;
		viewEvents.forEach((type) => view.on(type, onMove));
		map.on("change:size", apply);
		return () => {
			viewEvents.forEach((type) => view.un(type, onMove));
			map.un("change:size", apply);
		};
	}, [leaderViewport, locked, breakAway, mapVersion]);

	// Read by the viewed-marker effect, which only runs when the pick changes.
	const annotationsRef = useRef(annotations);
	const currentSliceRef = useRef(currentSlice);
	useEffect(() => {
		annotationsRef.current = annotations;
		currentSliceRef.current = currentSlice;
	});

	// And the host's slice, on a volume (see followSlice). hostSliceRef is the
	// host's slice last time round, to tell their step from yours.
	const leaderSlice = following && volume ? (leader?.viewport?.z ?? null) : null;
	const hostSliceRef = useRef<number | null>(null);
	useEffect(() => {
		if (leaderSlice === null) {
			hostSliceRef.current = null;
			return;
		}
		const action = followSlice(leaderSlice, currentSlice, hostSliceRef.current, locked);
		hostSliceRef.current = leaderSlice;
		if (action === "go") showSlice(leaderSlice);
		else if (action === "break") breakAway();
	}, [leaderSlice, currentSlice, locked, showSlice, breakAway]);

	// Said yes to the host's "look here" - glide to roughly what they saw,
	// fitted to your screen like following is, on their slice.
	useEffect(() => {
		const map = mapRef.current;
		const size = map?.getSize();
		if (!map || !size || !lookAt) return;
		const target = followView(lookAt.viewport, [size[0], size[1]]);
		glideTo(map, target, setRotationDegrees);
	}, [lookAt]);

	// And onto the slice they were on. Once for each request, so the slide
	// turning out to be a volume later doesn't replay an old one.
	const lookedAtRef = useRef<number | null>(null);
	useEffect(() => {
		if (!lookAt || lookedAtRef.current === lookAt.id) return;
		lookedAtRef.current = lookAt.id;
		if (volume && typeof lookAt.viewport.z === "number") showSlice(lookAt.viewport.z);
	}, [lookAt, volume, showSlice]);

	// Something sent being looked at: drawn, and the map goes there once for each.
	useEffect(() => {
		const source = sentAreaSourceRef.current;
		source.clear();
		if (!shownArea) return;
		source.addFeatures(shownArea.features);
		const map = mapRef.current;
		const size = map?.getSize();
		if (!map || !size) return;
		const { center, resolution, rotation } = followView(shownArea.viewport, [size[0], size[1]]);
		glideTo(map, { center, resolution, rotation: shownArea.keepRotation ? rotation : undefined }, setRotationDegrees);
	}, [shownArea]);

	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;
		map.getInteractions().forEach((interaction) => {
			if (NAVIGATION_INTERACTIONS.some((type) => interaction instanceof type)) interaction.setActive(!locked);
		});
	}, [locked, mapVersion]);

	// Redraw everyone else's viewport whenever one moves, someone comes or
	// goes, a name's pointed at, a box is switched on or off, or Follow or
	// Present starts or ends.
	const large = session ? sessionSize(session.members, session.maxEditors).large : false;
	useEffect(() => {
		const source = remoteViewportsSourceRef.current;
		source.clear();
		if (viewportsHidden) return;
		source.addFeatures(
			others.flatMap((participant) => {
				const display = viewportDisplay(participant.userId, pointedAt, viewportsShown, large, others);
				if (!participant.viewport || display === "hidden") return [];
				const feature = new Feature({ geometry: new Polygon([viewportRing(participant.viewport)]) });
				// On another slice, dashed and saying which - they're looking at
				// different tissue in the same place.
				const elsewhere = sliceNote(participant.viewport.z, currentSlice, volume);
				feature.set("colour", participant.colour);
				feature.set("label", elsewhere ? `${participant.displayName} · ${elsewhere}` : participant.displayName);
				feature.set("otherSlice", !!elsewhere);
				feature.set("emphasis", display);
				return [feature];
			}),
		);
	}, [others, large, pointedAt, viewportsShown, viewportsHidden, currentSlice, volume]);

	// Redraw what everyone else is mid-drawing whenever it changes.
	useEffect(() => {
		const source = remoteSketchesSourceRef.current;
		source.clear();
		source.addFeatures(remoteSketchFeatures(others, mySlice));
	}, [others, mySlice]);

	// Same for everyone else's measuring lines.
	useEffect(() => {
		const source = remoteRulersSourceRef.current;
		source.clear();
		source.addFeatures(remoteRulerFeatures(others, mySlice));
	}, [others, mySlice]);

	// And the host's count while they present.
	useEffect(() => {
		const source = remoteCountsSourceRef.current;
		source.clear();
		source.addFeatures(remoteCellCountFeatures(others, mySlice));
	}, [others, mySlice]);

	// Presenting a count - everyone watching sees the dots and tally as they
	// go, from starting until it's saved or thrown away. Never during a
	// comparison, which has to stay blind, or a shared count, where everyone
	// already sees every dot.
	const presentingCount = !!me?.host && navigationMode === "present" && (counting || !!cellCountPending) && !comparisonStage && !sharedStage;
	const [roiVersion, setRoiVersion] = useState(0);
	useEffect(() => {
		const source = roiSourceRef.current;
		const bump = () => setRoiVersion((v) => v + 1);
		const events = ["addfeature", "removefeature", "changefeature", "clear"] as const;
		events.forEach((type) => source.on(type, bump));
		return () => events.forEach((type) => source.un(type, bump));
	}, []);
	useEffect(() => {
		if (!presentingCount) {
			if (countSentRef.current) {
				countSentRef.current = false;
				clearSketch("cellCount");
			}
			return;
		}
		const roi = roiFeatureRef.current;
		const dots = cellCountPending ? cellCountPending.dots : dotHistory;
		const count = cellCountPending ? cellCountPending.count : cellCount;
		countSentRef.current = true;
		sendSketch(cellCountSketch(dots, dotSize, count, roi ? featureToGeoJson(roi) : null, volume ? countSlice : null));
	}, [presentingCount, dotHistory, cellCount, cellCountPending, dotSize, roiVersion, sendSketch, volume, countSlice]);

	// Keep annotation shapes off the image unless the annotations panel is
	// actually open - re-applied on every toggle; the layers' own construction
	// above already picks up whatever this was at map-build time.
	useEffect(() => {
		annotationsLayerRef.current?.setVisible(annotationsVisible);
		annotationArrowsLayerRef.current?.setVisible(annotationsVisible);
		viewedAnnotationLayerRef.current?.setVisible(annotationsVisible);
		drawLayerRef.current?.setVisible(annotationsVisible);
		remoteSketchesLayerRef.current?.setVisible(annotationsVisible);
	}, [annotationsVisible]);

	// Closing the Annotations panel, however it's closed, drops what was
	// picked with View on map - opening it again doesn't bring the halo back.
	// Off the panel being open rather than it unmounting, since docking it
	// somewhere else remounts it.
	useEffect(() => {
		if (!annotationsVisible) setViewedAnnotationId(null);
	}, [annotationsVisible, setViewedAnnotationId]);

	// Same idea as the annotations layer above, for the cell-count panel.
	// Your own dots hide behind comparison results or a shared count while
	// either is up - both draw them again with everyone else's. All of it is
	// the count in progress, so only on its slice.
	useEffect(() => {
		const shown = cellCountVisible && countHere;
		cellCountDotsLayerRef.current?.setVisible(shown && !comparisonResults && !sharedCounting);
		comparisonLayerRef.current?.setVisible(shown);
		sharedDotsLayerRef.current?.setVisible(shown);
		doubleCountLayerRef.current?.setVisible(shown);
		roiLayerRef.current?.setVisible(shown);
		viewedDotsLayerRef.current?.setVisible(cellCountVisible);
		viewedRoiLayerRef.current?.setVisible(cellCountVisible);
		shownDotsLayerRef.current?.setVisible(cellCountVisible);
		shownRoiLayerRef.current?.setVisible(cellCountVisible);
	}, [cellCountVisible, countHere, comparisonResults, sharedCounting]);

	// Same as annotations: closing the Cell Count panel takes the viewed count
	// off the map for good, rather than it coming back on reopening.
	useEffect(() => {
		if (!cellCountVisible) setViewedCellCountId(null);
	}, [cellCountVisible, setViewedCellCountId]);

	// Same idea again, for the ruler. Closing the tool takes the line off the
	// map - the panel's Recent list keeps the measurement.
	useEffect(() => {
		rulerLayerRef.current?.setVisible(rulerVisible);
		if (!rulerVisible) showMeasurement(null);
	}, [rulerVisible, showMeasurement]);

	// Puts the shown measurement on the map, for us and everyone else. A new
	// one is already there from the Draw; one picked from Recent is drawn here.
	useEffect(() => {
		shownMeasurementRef.current = shownMeasurement;
		const rulerSource = rulerSourceRef.current;
		if (!shownMeasurement) {
			rulerSource.clear();
			if (rulerSentRef.current) {
				rulerSentRef.current = false;
				clearSketch("ruler");
			}
			return;
		}
		if (rulerSource.getFeatureById(shownMeasurement.id)) return;
		rulerSource.clear();
		const feature = new Feature(new LineString(shownMeasurement.coordinates));
		feature.setId(shownMeasurement.id);
		feature.set("label", measurementLabel(shownMeasurement));
		rulerSource.addFeature(feature);
		const sketch = rulerSketch(shownMeasurement.coordinates, true);
		if (sketch) {
			rulerSentRef.current = true;
			sendSketch(sketch);
		}
	}, [shownMeasurement, sendSketch, clearSketch]);

	// Measuring tool: a plain two-point LineString Draw, active only while the
	// ruler panel is open. drawstart clears any previous line first, so only
	// one measurement is ever shown at a time; drawend computes the distance
	// (real, if the slide reports mpp; pixels otherwise) and bakes the
	// formatted label onto the feature for rulerStyle to render. Also backs
	// off while an annotation shape is selected or a cell count is running -
	// both already put their own click handling on the map (see the Draw
	// effect and the tally click listener below), and a click can only mean
	// one thing at a time, same reasoning as FreeFormToolPicker disabling
	// shape tools during counting.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !rulerVisible || activeTool || counting || areaTool) return;

		const metadata = slideMetadataRef.current;
		const mppX = metadata?.mppX ?? null;
		const mppY = metadata?.mppY ?? null;

		const draw = new Draw({
			source: rulerSourceRef.current,
			type: "LineString",
			maxPoints: 2,
			geometryFunction: straightLine,
			freehandCondition: dragDraws,
			style: rulerSketchStyle(mppX, mppY),
		});

		// Others see the line as it's dragged, then where it ends up.
		const send = (coordinates: number[][], done: boolean) => {
			const sketch = rulerSketch(coordinates, done);
			if (!sketch) return;
			rulerSentRef.current = true;
			sendSketch(sketch);
		};
		let dragging: LineString | null = null;
		const sendDragging = () => {
			if (dragging) send(dragging.getCoordinates(), false);
		};
		const stopDragging = () => {
			dragging?.un("change", sendDragging);
			dragging = null;
		};

		draw.on("drawstart", (event: DrawEvent) => {
			dragging = (event.feature as Feature<LineString>).getGeometry()!;
			dragging.on("change", sendDragging);
		});

		// Let go of without a second point: everyone goes back to seeing the
		// shown line, or none.
		draw.on("drawabort", () => {
			stopDragging();
			const shown = shownMeasurementRef.current;
			if (shown) send(shown.coordinates, true);
			else if (rulerSentRef.current) {
				rulerSentRef.current = false;
				clearSketch("ruler");
			}
		});

		draw.on("drawend", (event: DrawEvent) => {
			const feature = event.feature as Feature<LineString>;
			const coords = feature.getGeometry()!.getCoordinates();
			const [x1, y1] = coords[0];
			const [x2, y2] = coords[coords.length - 1];
			const dx = x2 - x1;
			const dy = y2 - y1;

			const pixelLength = pixelDistance(dx, dy);
			const realDistanceMicrons = mppX !== null && mppY !== null ? physicalDistanceMicrons(dx, dy, mppX, mppY) : null;

			const measurement = {
				id: newId(),
				coordinates: [coords[0], coords[coords.length - 1]],
				pixelDistance: pixelLength,
				realDistanceMicrons,
				at: Date.now(),
				slice: volume ? currentSlice : null,
			};
			// Only one line at a time - the Draw adds this one after drawend.
			rulerSourceRef.current.clear();
			feature.setId(measurement.id);
			feature.set("label", measurementLabel(measurement));
			addMeasurement(measurement);
			stopDragging();
			send(coords, true);
		});

		map.addInteraction(oneFinger(draw, "drag"));

		return () => {
			stopDragging();
			map.removeInteraction(draw);
		};
		// mapVersion so the line's label is in the slide's own microns after a move.
	}, [rulerVisible, activeTool, counting, areaTool, addMeasurement, sendSketch, mapVersion, volume, currentSlice]);

	useEffect(() => {
		rotationDegreesRef.current = rotationDegrees;
	}, [rotationDegrees]);

	// Push a context rotation change onto the map. Guarded with an epsilon
	// rather than !== since a value round-tripped through radians won't come
	// back bit-for-bit equal - and skipping the call when it's already close
	// enough is what stops this from fighting the map->context effect below
	// (that one pushes the map's rotation back into context on every change,
	// which would otherwise bounce straight back here and loop forever).
	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;

		const view = map.getView();
		const currentDegrees = radiansToDegrees(view.getRotation() ?? 0);
		if (Math.abs(currentDegrees - rotationDegrees) > ROTATION_EPSILON_DEGREES) {
			view.setRotation(degreesToRadians(rotationDegrees));
		}
	}, [rotationDegrees]);

	// OpenLayers already supports free rotation with no extra config - the map
	// is constructed with no explicit `interactions` option, so it uses
	// ol/interaction/defaults(), which includes DragRotate (Alt+Shift+drag)
	// and PinchRotate (touch). This mirrors the map's own rotation into
	// context whenever it changes that way, so the panel's dial/readout stay
	// in sync with a rotation the user applied directly on the map. Keyed off
	// mapVersion (not rotationDegrees) so it (re)attaches exactly once per map
	// instance rather than on every rotation change - it reads the latest
	// rotationDegrees via a ref instead, so the epsilon check still sees a
	// fresh value without needing to re-bind the listener for it.
	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;

		const view = map.getView();
		const handleRotationChange = () => {
			const mapDegrees = radiansToDegrees(view.getRotation() ?? 0);
			if (Math.abs(mapDegrees - rotationDegreesRef.current) > ROTATION_EPSILON_DEGREES) {
				setRotationDegrees(mapDegrees);
			}
		};

		view.on("change:rotation", handleRotationChange);
		return () => {
			view.un("change:rotation", handleRotationChange);
		};
	}, [mapVersion, setRotationDegrees]);

	// Shows the slice that's current, with the ones either side loaded so a
	// step to them is instant. A flat slide is its one layer on the slide's
	// own route, the same tiles it always had.
	useEffect(() => {
		const tiles = tilesRef.current;
		if (!tiles) return;
		if (!isVolume(slices)) tiles.show(null, [null]);
		else tiles.show(currentSlice, sliceWindow(currentSlice, slices.length));
	}, [slices, currentSlice, mapVersion]);

	// Pushes live slider/preset values onto the tile layers' WebGL style
	// variables - cheap, no shader rebuild (see adjustmentsStyle in
	// OpenLayers.ts). Every slice's layer gets them, so stepping through a
	// volume doesn't change how it looks. mapVersion has to be a dep too, not
	// just adjustmentValues: a slider dragged while the next slide is still
	// loading changes adjustmentValues while tilesRef.current is still null,
	// so that call is a no-op - without mapVersion here, the freshly built
	// layers (which start at DEFAULT_ADJUSTMENTS, see tileLayer) would never
	// pick up that pending change once they exist.
	useEffect(() => {
		tilesRef.current?.setStyleVariables({
			red: adjustmentValues.red,
			green: adjustmentValues.green,
			blue: adjustmentValues.blue,
			brightness: adjustmentValues.brightness,
			contrast: adjustmentValues.contrast,
			gamma: adjustmentValues.gamma,
		});
	}, [adjustmentValues, mapVersion]);

	// Bring a saved annotation into view when it's selected for editing or
	// picked with View on map - reads the already-built feature straight off
	// the annotations source rather than re-parsing geoJson, since the sync
	// effect below keeps it current with the store.
	const flyToAnnotation = useCallback(
		(id: string) => {
			const map = mapRef.current;
			const extent = annotationsSource.getFeatureById(id)?.getGeometry()?.getExtent();
			if (!map || !extent) return;
			map.getView().fit(extent, {
				size: map.getSize(),
				padding: [80, 80, 80, 80],
				minResolution: 1,
				duration: 400,
			});
		},
		[annotationsSource],
	);

	useEffect(() => {
		if (selectedAnnotationId) flyToAnnotation(selectedAnnotationId);
	}, [selectedAnnotationId, flyToAnnotation]);

	// Only when the pick changes - an edit to its colour or label shouldn't
	// pull the map back to it.
	useEffect(() => {
		if (viewedAnnotationId) flyToAnnotation(viewedAnnotationId);
	}, [viewedAnnotationId, flyToAnnotation, mapVersion]);

	// Viewing a 3D marker from a slice it isn't on goes to its first slice -
	// it isn't drawn anywhere else. Only when the pick changes, like above.
	useEffect(() => {
		const viewed = viewedAnnotationId ? annotationsRef.current.find((a) => a.id === viewedAnnotationId) : null;
		if (viewed && !onSlice(viewed, currentSliceRef.current, volume)) showSlice(viewed.sliceFrom!);
	}, [viewedAnnotationId, volume, showSlice]);

	// A count's dots were all placed on one slice: viewing it goes there, and
	// moving off that slice stops viewing it, as its dots don't belong anywhere else.
	const cellCountsRef = useRef(cellCounts);
	const viewedCellCountIdRef = useRef(viewedCellCountId);
	useEffect(() => {
		cellCountsRef.current = cellCounts;
		viewedCellCountIdRef.current = viewedCellCountId;
	}, [cellCounts, viewedCellCountId]);
	useEffect(() => {
		const viewed = viewedCellCountId ? cellCountsRef.current.find((c) => c.id === viewedCellCountId) : null;
		if (viewed && !countOnSlice(viewed, currentSliceRef.current, volume)) showSlice(viewed.slice!);
	}, [viewedCellCountId, volume, showSlice]);
	// Only on a slice change - the jump above settles a new pick itself.
	useEffect(() => {
		const id = viewedCellCountIdRef.current;
		const viewed = id ? cellCountsRef.current.find((c) => c.id === id) : null;
		if (viewed && !countOnSlice(viewed, currentSlice, volume)) setViewedCellCountId(null);
	}, [currentSlice, volume, setViewedCellCountId]);

	// The halo follows the annotation's current shape and line thickness.
	useEffect(() => {
		const source = viewedAnnotationSourceRef.current;
		source.clear();
		if (!viewedAnnotationId) return;
		const feature = annotationsSource.getFeatureById(viewedAnnotationId);
		if (!feature) return;
		// clone() leaves the id behind.
		const halo = feature.clone();
		halo.setId(viewedAnnotationId);
		source.addFeature(halo);
	}, [viewedAnnotationId, annotations, annotationsSource, mapVersion]);

	// Once a pending (just-drawn, unsaved) feature is cleared - by saving or
	// discarding - clear it from the scratch draw source too.
	useEffect(() => {
		if (!pending) {
			drawSourceRef.current.clear();
		}
	}, [pending]);

	// Same idea for a finished (stopped, unsaved) counting tally: once it's
	// cleared - by saving or recounting - drop the placed dots and the ROI
	// box (if any) too.
	useEffect(() => {
		if (!cellCountPending) {
			cellCountDotsSourceRef.current.clear();
			roiSourceRef.current.clear();
			roiFeatureRef.current = null;
		}
	}, [cellCountPending]);

	// Builds the ROI box the moment counting starts (if withRoi is on) and
	// zooms in to frame it. withAnnotation/withRoi are locked for the rest of
	// the session (CellCounterToolPicker disables both once counting begins),
	// so this only needs to run on that one false->true transition, not track
	// either value continuously.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !counting || !withRoi || roiFeatureRef.current) return;

		const metadata = slideMetadataRef.current;
		// Formats that don't report openslide.mpp-x/-y have no way to convert
		// microns to pixels - fall back to 1 micron-per-pixel (i.e. treat the
		// configured size as pixels) rather than blocking the box entirely.
		const mppX = metadata?.mppX ?? 1;
		const mppY = metadata?.mppY ?? 1;
		const halfWidth = boxSizeMicrons / mppX / 2;
		const halfHeight = boxSizeMicrons / mppY / 2;
		const center = map.getView().getCenter() ?? [0, 0];
		const initialExtent: Extent = [center[0] - halfWidth, center[1] - halfHeight, center[0] + halfWidth, center[1] + halfHeight];

		// Joining someone's comparison - their box, not a fresh one here.
		const feature = fixedRoiGeoJson ? (geoJsonToFeature(fixedRoiGeoJson) as Feature<Polygon>) : new Feature({ geometry: fromExtent(initialExtent) });
		roiFeatureRef.current = feature;
		roiSourceRef.current.addFeature(feature);

		map.getView().fit(feature.getGeometry()!.getExtent(), {
			size: map.getSize(),
			padding: [80, 80, 80, 80],
			minResolution: 1,
			duration: 400,
		});
	}, [counting, withRoi, boxSizeMicrons, fixedRoiGeoJson]);

	// Hosting a comparison - once the box is confirmed, tell the hub, which
	// invites everyone else into it.
	useEffect(() => {
		const roi = roiFeatureRef.current;
		if (comparisonStage !== "hosting" || !counting || !roiConfirmed || !roi) return;
		const mppX = slideMetadataRef.current?.mppX ?? null;
		const matchRadius = mppX ? MATCH_RADIUS_MICRONS / mppX : MATCH_RADIUS_PIXELS;
		startComparison(featureToGeoJson(roi), matchRadius);
		// Only on confirming - start() ignores anything once it's not hosting.
	}, [comparisonStage, counting, roiConfirmed]);

	// Hosting a shared count - straight away with no ROI, or once the box is
	// confirmed if there is one.
	useEffect(() => {
		if (sharedStage !== "hosting" || !counting || (withRoi && !roiConfirmed)) return;
		const roi = withRoi ? roiFeatureRef.current : null;
		if (withRoi && !roi) return;
		const mppX = slideMetadataRef.current?.mppX ?? null;
		const matchRadius = mppX ? MATCH_RADIUS_MICRONS / mppX : MATCH_RADIUS_PIXELS;
		startSharedCount(roi ? featureToGeoJson(roi) : null, matchRadius);
		// Same as the comparison - start() ignores anything once it's not hosting.
	}, [sharedStage, counting, withRoi, roiConfirmed]);

	// Keeps the shared dots layer in step with the count - only adding and
	// removing what changed.
	useEffect(() => {
		const source = sharedDotsSourceRef.current;
		const features = sharedDotFeaturesRef.current;
		const dots = sharedCounting ? (sharedCount?.dots ?? []) : [];
		const ownerColour = new globalThis.Map(sharedCount?.contributors.map((c) => [c.connectionId, c.colour]) ?? []);

		const wanted = new Set(dots.map((dot) => dot.id));
		features.forEach((feature, id) => {
			if (wanted.has(id)) return;
			source.removeFeature(feature);
			features.delete(id);
		});
		const added = dots
			.filter((dot) => !features.has(dot.id))
			.map((dot) => {
				const feature = new Feature({ geometry: new Point([dot.x, dot.y]) });
				feature.set("colour", dot.colour);
				feature.set("dotSize", sharedCount!.settings.dotSize);
				feature.set("ownerColour", ownerColour.get(dot.connectionId) ?? "#000");
				features.set(dot.id, feature);
				return feature;
			});
		if (added.length > 0) source.addFeatures(added);
	}, [sharedCount, sharedCounting]);

	// A ring round each dot that looks like a double count.
	useEffect(() => {
		const source = doubleCountSourceRef.current;
		source.clear();
		if (!sharedCounting || !sharedCount || doubleCounts.size === 0) return;
		const { dotSize: size, matchRadius } = sharedCount.settings;
		source.addFeatures(
			sharedCount.dots
				.filter((dot) => doubleCounts.has(dot.id))
				.map((dot) => {
					const feature = new Feature({ geometry: new Point([dot.x, dot.y]) });
					feature.set("kind", "missed");
					feature.set("radius", matchRadius);
					feature.set("dotSize", size);
					return feature;
				}),
		);
	}, [sharedCount, sharedCounting, doubleCounts]);

	// Draws a revealed comparison: everyone's dots in their own colour, and a
	// ring the size of the match radius round each cell someone missed.
	useEffect(() => {
		const map = mapRef.current;
		const source = comparisonSourceRef.current;
		source.clear();
		if (!map || !comparisonResults) return;

		const { settings, counters } = comparisonResults;
		const colourOf = new globalThis.Map(counters.map((c) => [c.connectionId, c.colour]));
		const summary = compareCounts(
			counters.map((c) => ({ connectionId: c.connectionId, dots: c.dots ?? [] })),
			settings.matchRadius,
		);

		const roi = geoJsonToFeature(settings.roiGeoJson);
		roi.set("kind", "roi");
		const rings = summary.cells
			.filter((cell) => cell.foundBy.length < counters.length)
			.map((cell) => {
				const feature = new Feature({ geometry: new Point([cell.x, cell.y]) });
				feature.set("kind", "missed");
				feature.set("radius", settings.matchRadius);
				feature.set("dotSize", settings.dotSize);
				return feature;
			});
		const dots = counters.flatMap((counter) =>
			(counter.dots ?? []).map(({ x, y }) => {
				const feature = new Feature({ geometry: new Point([x, y]) });
				feature.set("kind", "dot");
				feature.set("colour", colourOf.get(counter.connectionId));
				feature.set("dotSize", settings.dotSize);
				return feature;
			}),
		);
		source.addFeatures([roi, ...rings, ...dots]);

		const extent = roi.getGeometry()?.getExtent();
		if (extent) {
			map.getView().fit(extent, { size: map.getSize(), padding: [80, 80, 80, 80], minResolution: 1, duration: 400 });
		}
	}, [comparisonResults, mapVersion]);

	// Lets the ROI box be dragged into place before counting starts - only
	// active during that placement phase (not once roiConfirmed), since
	// dragging it around afterward would just be more clicks inside the box
	// (see the click handler below, which is itself gated off during
	// placement for the same reason). No resize - the box is a fixed size
	// (see RoiBoxSizeOptions), so this only ever moves it.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !counting || !withRoi || roiConfirmed) return;

		// Typed as `unknown` rather than MapBrowserEvent, and cast inside - see
		// the addEventListener/removeEventListener comment below for why.
		const handlePointerDown = (evt: unknown) => {
			const event = evt as MapBrowserEvent;
			const { pointerId, pointerType } = event.originalEvent as PointerEvent;
			// A second finger moves the map instead.
			if (pointerType === "touch" && (event.activePointers?.length ?? 0) > 1) {
				roiDragRef.current = null;
				return;
			}
			const extent = roiFeatureRef.current?.getGeometry()?.getExtent();
			if (!extent || !containsCoordinate(extent, event.coordinate)) return;

			roiDragRef.current = { last: event.coordinate, pointerId };
			// DragPan only starts from the first finger, so it has to see this one
			// to be ready for a second. handlePointerDrag holds it still till then.
			if (pointerType !== "touch") event.stopPropagation();
		};

		const handlePointerMove = (event: MapBrowserEvent) => {
			const drag = roiDragRef.current;
			const feature = roiFeatureRef.current;
			if (!drag || !feature) return;

			event.stopPropagation();
			// Another finger, which would pull the box over to itself.
			if ((event.originalEvent as PointerEvent).pointerId !== drag.pointerId) return;

			const extent = feature.getGeometry()!.getExtent();
			const dx = event.coordinate[0] - drag.last[0];
			const dy = event.coordinate[1] - drag.last[1];
			feature.setGeometry(fromExtent([extent[0] + dx, extent[1] + dy, extent[2] + dx, extent[3] + dy]));
			roiDragRef.current = { ...drag, last: event.coordinate };
		};

		const handlePointerDrag = (event: MapBrowserEvent) => {
			if (roiDragRef.current) event.stopPropagation();
		};

		const handlePointerUp = () => {
			roiDragRef.current = null;
		};

		// pointerdown/pointerup aren't in Map's typed `on()` event union (only
		// pointermove is) even though the same MapBrowserEvent flows through
		// for them at runtime - addEventListener/removeEventListener are the
		// untyped-by-event-name primitives `on`/`un` wrap, so they still reach
		// it. stopPropagation() on the down/move events (see above) is what
		// stops OL's own DragPan from also panning the map during a drag.
		map.addEventListener("pointerdown", handlePointerDown);
		map.on("pointermove", handlePointerMove);
		map.on("pointerdrag", handlePointerDrag);
		map.addEventListener("pointerup", handlePointerUp);

		return () => {
			map.removeEventListener("pointerdown", handlePointerDown);
			map.un("pointermove", handlePointerMove);
			map.un("pointerdrag", handlePointerDrag);
			map.removeEventListener("pointerup", handlePointerUp);
			roiDragRef.current = null;
		};
	}, [counting, withRoi, roiConfirmed]);

	// While actually tallying - counting, and past ROI placement if withRoi
	// is on - each map click ticks the count. No OL Draw interaction here
	// since a cell count isn't a shape, just a running total, so a plain
	// click listener is enough. withAnnotation gates whether the click also
	// drops a visible dot; withRoi confines valid clicks to the ROI box,
	// rejecting (with a toast) anything outside it. Not attaching this
	// listener at all until roiConfirmed is what stops dragging the box into
	// place from also registering as tally clicks.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !counting || (withRoi && !roiConfirmed)) return;

		const handleClick = (event: MapBrowserEvent) => {
			// Waiting on the hub to start the shared count - nowhere to send it yet.
			if (sharedRef.current.stage === "hosting") return;
			if (!countHere) {
				emit("cellcount:off-slice");
				return;
			}
			if (withRoi) {
				const extent = roiFeatureRef.current?.getGeometry()?.getExtent();
				if (!extent || !containsCoordinate(extent, event.coordinate)) {
					emit("cellcount:click-outside-roi");
					return;
				}
			}

			let feature: Feature<Point> | null = null;
			if (withAnnotation) {
				feature = new Feature({ geometry: new Point(event.coordinate) });
				feature.set("colour", cellCountColour);
				feature.set("dotSize", dotSize);
				cellCountDotsSourceRef.current.addFeature(feature);
				if (sharedRef.current.stage === "counting") {
					feature.setId(newId());
					sharedRef.current.addSharedDot(sharedDotOf(feature));
				}
			}

			cellCountHistoryRef.current.push(feature);
			cellCountRedoRef.current = [];
			setDotHistory(dotsFromHistory(cellCountHistoryRef.current));
			incrementCount();
		};

		map.on("click", handleClick);

		return () => {
			map.un("click", handleClick);
		};
	}, [counting, countHere, withAnnotation, withRoi, roiConfirmed, cellCountColour, dotSize, incrementCount, setDotHistory, emit]);

	// Undoes/redoes the last tally click - pops (or re-pushes) a dot feature
	// between the two stacks and removes/re-adds it from the map, alongside
	// the count itself. A no-op outside the tallying window (guarded here,
	// not just at the call sites) since both the Z/Y keydown handler and the
	// signal watchers below can otherwise reach these at any time.
	const undoLastCount = () => {
		if (!counting || (withRoi && !roiConfirmed)) return;
		const feature = cellCountHistoryRef.current.pop();
		if (feature === undefined) return;
		if (feature) cellCountDotsSourceRef.current.removeFeature(feature);
		if (feature && sharedRef.current.stage === "counting") sharedRef.current.removeSharedDot(String(feature.getId()));
		cellCountRedoRef.current.push(feature);
		setDotHistory(dotsFromHistory(cellCountHistoryRef.current));
		decrementCount();
	};

	const redoLastCount = () => {
		if (!counting || (withRoi && !roiConfirmed)) return;
		const feature = cellCountRedoRef.current.pop();
		if (feature === undefined) return;
		if (feature) cellCountDotsSourceRef.current.addFeature(feature);
		// Same id as before, so it goes back as the same dot.
		if (feature && sharedRef.current.stage === "counting") sharedRef.current.addSharedDot(sharedDotOf(feature));
		cellCountHistoryRef.current.push(feature);
		setDotHistory(dotsFromHistory(cellCountHistoryRef.current));
		incrementCount();
	};

	// Z to undo, Y to redo, active only while actually tallying (same window
	// as the click handler above). Ignored while a form field has focus so
	// it doesn't fight with a browser or field's own undo (there's no text
	// field in this view while tallying, but the annotations panel elsewhere
	// in the app has plenty).
	useEffect(() => {
		if (!counting || (withRoi && !roiConfirmed)) return;

		const handleKeyDown = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null;
			if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

			if (event.key === "z" || event.key === "Z") {
				event.preventDefault();
				undoLastCount();
			} else if (event.key === "y" || event.key === "Y") {
				event.preventDefault();
				redoLastCount();
			}
		};

		window.addEventListener("keydown", handleKeyDown);

		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [counting, withRoi, roiConfirmed]);

	// The button-driven counterpart to the keydown handler above - Undo/Redo
	// in CellCounterDuring live in a different component from the map, so
	// they can't call undoLastCount/redoLastCount directly; each just rings
	// a counter in context instead, and this notices it went up.
	useEffect(() => {
		if (undoSignal !== lastUndoSignalRef.current) {
			lastUndoSignalRef.current = undoSignal;
			undoLastCount();
		}
	}, [undoSignal]);

	useEffect(() => {
		if (redoSignal !== lastRedoSignalRef.current) {
			lastRedoSignalRef.current = redoSignal;
			redoLastCount();
		}
	}, [redoSignal]);

	// Resets the undo/redo history the moment a counting session starts.
	useEffect(() => {
		if (counting) {
			cellCountHistoryRef.current = [];
			cellCountRedoRef.current = [];
			setDotHistory([]);
		}
		// Deliberately only depends on `counting` - see comment above.
	}, [counting, setDotHistory]);

	// Assembles `pending` the moment counting stops - the counterpart to
	// CellCounterToolPicker's handleStop, which only flips `counting` off.
	// This lives here (not there) because it needs the map, for `location`.
	// A stop that lands while withRoi is still unconfirmed can only be
	// CellCounterToolPicker's "Cancel" (the "Stop counting" button that
	// reaches here otherwise only ever appears once roiConfirmed is true) -
	// treat that as discarding the session rather than finishing it, so
	// backing out of ROI placement never lands on the save screen.
	useEffect(() => {
		const map = mapRef.current;
		const justStopped = wasCountingRef.current && !counting;
		wasCountingRef.current = counting;
		if (!map || !justStopped) return;

		// Also thrown away: leaving a comparison or shared count part way.
		if (cancelling || (withRoi && !roiConfirmed)) {
			cellCountDotsSourceRef.current.clear();
			roiSourceRef.current.clear();
			roiFeatureRef.current = null;
			return;
		}

		const roiExtent = withRoi ? roiFeatureRef.current?.getGeometry()?.getExtent() : undefined;
		const center = roiExtent ? [(roiExtent[0] + roiExtent[2]) / 2, (roiExtent[1] + roiExtent[3]) / 2] : map.getView().getCenter();

		// Read off the dot features themselves (in current undo/redo order, so
		// an undone click's dot isn't included) rather than off `colour`, since
		// that can change live mid-session - there's no single colour to
		// snapshot, only each dot's own. Clicks with no dot (withAnnotation was
		// off) don't contribute one.
		// A finished shared count saves everyone's dots, not just yours - so
		// they all go on the map for the save form too.
		const dots = finishedDots ?? dotsFromHistory(cellCountHistoryRef.current);
		if (finishedDots) {
			cellCountDotsSourceRef.current.clear();
			cellCountDotsSourceRef.current.addFeatures(
				dots.map(({ x, y, colour }) => {
					const feature = new Feature({ geometry: new Point([x, y]) });
					feature.set("colour", colour);
					feature.set("dotSize", dotSize);
					return feature;
				}),
			);
		}

		setCellCountPending({
			count: finishedDots ? dots.length : cellCount,
			withAnnotation,
			withRoi,
			dots,
			dotSize,
			location: center ? { x: center[0], y: center[1] } : null,
			roiGeoJson: withRoi && roiFeatureRef.current ? featureToGeoJson(roiFeatureRef.current) : null,
			slice: volume ? countSlice : null,
		});
		// Deliberately only depends on `counting` - reads the other session
		// values fresh off this same render's closure at the exact instant it
		// flips false, rather than re-running for every live change to them
		// beforehand (colour/dotSize can change while still counting).
	}, [counting]);

	// "View" from the saved-counts list - redraws the count's dots and ROI
	// box (if it had one) and fits the map to them. See
	// computeViewedCellCountExtent for the fallback order. Toggling it off
	// (or switching to a count with no dots/box left to show) has to clear
	// both sources too, not just skip drawing into them.
	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;

		const cellCountToView = viewedCellCountId ? cellCounts.find((c) => c.id === viewedCellCountId) : undefined;
		// Not there yet, or there without its dots - the store is fetching them
		// (see CellCountStoreContext's ensureCellCountDots), and this runs again
		// when they land.
		if (!cellCountToView || cellCountToView.dots === null) {
			viewedDotsSourceRef.current.clear();
			viewedRoiSourceRef.current.clear();
			return;
		}

		const dots = parseCellCountDots(cellCountToView.dots);
		viewedDotsSourceRef.current.clear();
		viewedDotsSourceRef.current.addFeatures(
			dots.map(({ x, y, colour }) => {
				const feature = new Feature({ geometry: new Point([x, y]) });
				feature.set("colour", colour);
				feature.set("dotSize", cellCountToView.dotSize);
				return feature;
			}),
		);

		viewedRoiSourceRef.current.clear();
		let roiExtent: Extent | null = null;
		if (cellCountToView.regionOfInterest) {
			const roiFeature = geoJsonToFeature(cellCountToView.regionOfInterest.geoJson);
			viewedRoiSourceRef.current.addFeature(roiFeature);
			roiExtent = roiFeature.getGeometry()?.getExtent() ?? null;
		}

		const location =
			cellCountToView.locationX !== null && cellCountToView.locationY !== null
				? { x: cellCountToView.locationX, y: cellCountToView.locationY }
				: null;
		const extent = computeViewedCellCountExtent(dots, roiExtent, location);
		if (!extent) return;

		map.getView().fit(extent, {
			size: map.getSize(),
			padding: [80, 80, 80, 80],
			minResolution: 1,
			duration: 400,
		});
	}, [viewedCellCountId, cellCounts]);

	// Shown groups' counts, drawn as the viewed count is but without moving
	// the map. Only the counts that changed are rebuilt - a label edit or
	// another group's dots arriving leaves the rest alone.
	useEffect(() => {
		const drawn = shownFeaturesRef.current;
		const { gone, added } = mapChanges(
			new globalThis.Map([...drawn].map(([id, { from }]) => [id, from])),
			countsToDraw(cellCounts, shownGroups, viewedCellCountId, currentSlice, volume),
		);
		const goneDots: Feature[][] = [];
		const goneRoi: Feature[] = [];
		for (const id of gone) {
			const { dots, roi } = drawn.get(id)!;
			goneDots.push(dots);
			if (roi) goneRoi.push(roi);
			drawn.delete(id);
		}
		// Clearing is much quicker than taking tens of thousands out one by one.
		if (gone.length > 0 && drawn.size === 0) {
			shownDotsSourceRef.current.clear();
			shownRoiSourceRef.current.clear();
		} else {
			if (goneDots.length > 0) shownDotsSourceRef.current.removeFeatures(goneDots.flat());
			if (goneRoi.length > 0) shownRoiSourceRef.current.removeFeatures(goneRoi);
		}

		const addedDots: Feature[][] = [];
		const addedRoi: Feature[] = [];
		for (const count of added) {
			const dots = parseCellCountDots(count.dots).map(({ x, y, colour }) => {
				const feature = new Feature({ geometry: new Point([x, y]) });
				feature.set("colour", colour);
				feature.set("dotSize", count.dotSize);
				return feature;
			});
			const roi = count.regionOfInterest ? geoJsonToFeature(count.regionOfInterest.geoJson) : null;
			addedDots.push(dots);
			if (roi) addedRoi.push(roi);
			drawn.set(count.id, { from: count, dots, roi });
		}
		// One addFeatures for the lot - it fires one change, so the layer
		// rebuilds its buffers once rather than per count.
		if (addedDots.length > 0) shownDotsSourceRef.current.addFeatures(addedDots.flat());
		if (addedRoi.length > 0) shownRoiSourceRef.current.addFeatures(addedRoi);
	}, [cellCounts, shownGroups, viewedCellCountId, currentSlice, volume]);

	// AI runs, under everything people draw. A small run is all outlines,
	// whatever the zoom. A whole slide is millions of cells, and the WebGL layer rebuilds its buffers for every feature it
	// holds each time the view stops, so: zoomed in, only the tiles near the
	// view are on it, one MultiPolygon per tile and class; zoomed out, discs or
	// the type map are painted into a canvas instead. Turning a run off drops both.
	const drawnRunsRef = useRef(new globalThis.Map<AiRun, DrawnAiRun>());
	const syncAiRuns = useCallback(() => {
		const map = mapRef.current;
		const size = map?.getSize();
		const resolution = map?.getView().getResolution();
		if (!map || !size || resolution === undefined) return;
		const extent = map.getView().calculateExtent(size);
		for (const [run, drawn] of drawnRunsRef.current) {
			const all = allOutlines(drawn.tiles);
			const tiles = all ? [...drawn.tiles.tiles.values()] : resolution < OUTLINE_MAX_RESOLUTION ? tilesIn(drawn.tiles, extent) : [];
			// A live run can grow out of it.
			drawn.outlines.setMaxResolution(all ? Infinity : OUTLINE_MAX_RESOLUTION);
			drawn.far.setVisible(!all);
			const same = tiles.length === drawn.shown.size && tiles.every((t) => drawn.shown.get(t.key)?.size === t.size);
			if (same) continue;
			const shown = new globalThis.Map<string, { size: number; features: Feature[] }>();
			for (const tile of tiles) {
				const was = drawn.shown.get(tile.key);
				shown.set(tile.key, was?.size === tile.size ? was : { size: tile.size, features: tileFeatures(run, tile, drawn.picked) });
			}
			drawn.shown = shown;
			const source = drawn.outlines.getSource();
			source?.clear(true);
			source?.addFeatures([...shown.values()].flatMap((t) => t.features));
		}
	}, []);
	useEffect(() => {
		const map = mapRef.current;
		if (!map) return;
		const key = map.on("moveend", syncAiRuns);
		return () => unByKey(key);
	}, [mapVersion, syncAiRuns]);
	useEffect(() => {
		const group = aiLayersRef.current.getLayers();
		const drawn = drawnRunsRef.current;
		const wanted = new Set(aiRuns.filter((run) => shownAiRuns.has(run.id)));
		for (const [run, { slice, outlines, far }] of drawn) {
			// Another slice's cells are a different drawing.
			if (wanted.has(run) && (slice === null || slice === currentSlice)) continue;
			for (const layer of [outlines, far]) {
				group.remove(layer);
				layer.dispose();
			}
			drawn.delete(run);
		}
		const newlyDrawn: { runId: string; index: number }[] = [];
		for (const run of wanted) {
			let was = drawn.get(run);
			if (!was) {
				was = newDrawnAiRun(run, currentSlice);
				group.extend([was.far, was.outlines]);
				drawn.set(run, was);
			}
			const picked = aiPicked.get(run.id) ?? NONE_PICKED;
			const repick = was.picked !== picked;
			if (repick) {
				was.picked = picked;
				// So the outlines are all made again.
				was.shown = new globalThis.Map();
				was.outlines.getSource()?.clear(true);
			}
			if (addCells(was.tiles, cellsOn(run, currentSlice)).size > 0 || repick) was.far.getSource()?.changed();
			for (const t of run.timings) {
				if (t.shownAt !== undefined || t.backlog) continue;
				if (run.bySlice && t.slice !== currentSlice) t.backlog = true;
				else newlyDrawn.push({ runId: run.id, index: t.index });
			}
		}
		syncAiRuns();
		// The map draws on its next frame, so that's when the batch is on screen.
		if (newlyDrawn.length > 0) requestAnimationFrame(() => markAiShown(newlyDrawn, Date.now()));
	}, [aiRuns, shownAiRuns, aiPicked, aiVersion, currentSlice, markAiShown, syncAiRuns]);

	// Areas to run the detector on: the one picked, ones waiting on this
	// slide, and what each run that's showing was limited to.
	useEffect(() => {
		// By their points, since runs of different models can share one.
		const areas: Record<string, number[]> = {};
		const add = (area: number[]) => (areas[String(area)] = area);
		if (aiArea && aiVisible) add(aiArea.points);
		if (aiVisible) for (const job of aiQueue.jobs) if (job.slideId === source.slideId && job.status !== "failed" && !aiRuns.some((r) => r.id === job.id)) add(job.area);
		for (const run of aiRuns) if (run.area && shownAiRuns.has(run.id)) add(run.area);
		aiAreasSourceRef.current.clear();
		aiAreasSourceRef.current.addFeatures(Object.values(areas).map((area) => new Feature({ geometry: new Polygon([areaRing(area)]), part: "area" })));
	}, [aiArea, aiVisible, aiQueue, aiRuns, shownAiRuns, source.slideId]);

	// Closing the panel puts the area tool down.
	useEffect(() => {
		if (!aiVisible) setAreaTool(null);
	}, [aiVisible, setAreaTool]);

	// Drawing an area puts the tool down after one. It comes before any
	// annotation or ruler tool that's picked, which wait until it's done.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !areaTool) return;
		const config = ShapeTools[areaTool];
		const corners = config.drawType === "Polygon";
		const draw = new Draw({
			type: config.drawType,
			// Dragged out, like the region of interest is moved.
			freehand: !corners,
			geometryFunction: config.geometryFunction,
			style: sketchStyle(areaTool, "#ffb300", 2, "dashed"),
		});
		draw.on("drawend", (event: DrawEvent) => {
			const shape = event.feature.getGeometry() as Polygon;
			const points = areaOf(shape);
			const { mppX = null, mppY = null } = slideMetadataRef.current ?? {};
			if (!points) return;
			setAiArea({ points, size: sizeFacts(shape, mppX, mppY)[0][1] });
			setAreaTool(null);
		});
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setAreaTool(null);
		};
		window.addEventListener("keydown", onKey);
		map.addInteraction(oneFinger(draw, corners ? "tap" : "drag"));
		return () => {
			window.removeEventListener("keydown", onKey);
			map.removeInteraction(draw);
		};
	}, [areaTool, setAreaTool, setAiArea, mapVersion]);

	// While the naming form is open, let the user drag the just-drawn shape to
	// reposition it - Translate mutates pending.feature's geometry in place, so
	// the eventual save picks up wherever it was last dropped.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !pending) return;

		const translate = translatePending(drawLayerRef.current, pending.feature);
		map.addInteraction(translate);

		return () => {
			map.removeInteraction(translate);
		};
	}, [pending]);

	// Others see the drawn shape while it waits to be named, following it as
	// it's dragged or recoloured. Cleared once it's saved or thrown away -
	// saving sends the create first, so there's no gap in between.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !pending) return;

		const feature = pending.feature;
		const send = () => {
			const sketch = sketchOf(map, feature, {
				shape: pending.shape,
				colour: feature.get("colour"),
				lineThickness: feature.get("lineThickness"),
				lineStyle: feature.get("lineStyle"),
			});
			if (sketch) sendSketch(sketch);
		};
		send();
		feature.on(["change", "propertychange"], send);

		return () => {
			feature.un(["change", "propertychange"], send);
			clearSketch("annotation");
		};
	}, [pending, sendSketch]);

	// Wire an OpenLayers Draw interaction to whichever shape tool is selected -
	// only while the annotations panel is open, so a tool left selected can't
	// keep drawing on the map after it's closed. Also paused while a drawn
	// shape is waiting on the save form.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !activeTool || !annotationsVisible || pending || areaTool) return;

		const config = ShapeTools[activeTool];
		// A polygon's corners are tapped in, so a drag still pans between them.
		const corners = config.drawType === "Polygon";
		const draw = new Draw({
			source: drawSourceRef.current,
			type: config.drawType,
			freehand: config.freehand,
			freehandCondition: corners ? undefined : dragDraws,
			maxPoints: config.maxPoints,
			geometryFunction: config.geometryFunction,
			style: sketchStyle(activeTool, colour, lineThickness, lineStyle),
		});

		// Others watch the shape grow as it's drawn.
		const look: SketchLook = { shape: activeTool, colour, lineThickness, lineStyle };
		let sketching: Feature<Geometry> | null = null;
		const sendSketching = () => {
			const sketch = sketching && sketchOf(map, sketching, look);
			if (sketch) sendSketch(sketch);
		};
		const stopSketching = () => {
			sketching?.un("change", sendSketching);
			sketching = null;
		};
		draw.on("drawstart", (event: DrawEvent) => {
			sketching = event.feature as Feature<Geometry>;
			sketching.on("change", sendSketching);
		});
		draw.on("drawabort", () => {
			stopSketching();
			clearSketch("annotation");
		});

		draw.on("drawend", (event: DrawEvent) => {
			stopSketching();
			const feature = event.feature as Feature<Geometry>;
			feature.set("colour", colour);
			feature.set("lineThickness", lineThickness);
			feature.set("lineStyle", lineStyle);
			feature.set("shape", activeTool);

			// Quick draw saves straight away and leaves the tool armed, so shapes
			// can be drawn back to back. Draw adds the feature to the scratch
			// source only after drawend, so drop it from there once it lands.
			if (quickSaveRef.current) {
				quickSaveRef.current({ colour, shape: activeTool, lineStyle, lineThickness, geoJson: featureToGeoJson(feature) });
				drawSourceRef.current.once("addfeature", (e) => {
					if (e.feature) drawSourceRef.current.removeFeature(e.feature);
				});
				clearSketch("annotation");
				return;
			}

			// The tool stays selected - the Draw interaction is paused while the
			// form is open (see the pending check above) and picks back up after.
			setPending({ feature, shape: activeTool });
		});

		map.addInteraction(oneFinger(draw, corners ? "tap" : "drag"));

		return () => {
			// Switching tool or closing the panel mid-shape throws it away.
			if (sketching) clearSketch("annotation");
			stopSketching();
			map.removeInteraction(draw);
		};
	}, [activeTool, annotationsVisible, pending, areaTool, colour, lineThickness, lineStyle, setPending, sendSketch]);

	// The map's element stays whatever happens, since the map lasts longer
	// than any one slide - an error goes over it, not instead of it.
	// A click on the block in 3D: the map goes there, on that slice (the slice
	// context has already moved it).
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !depthLookAt) return;
		const view = map.getView();
		view.animate({
			center: [depthLookAt.x, -depthLookAt.y],
			resolution: Math.min(view.getResolution() ?? LOOK_AT_RESOLUTION, LOOK_AT_RESOLUTION),
			duration: 400,
		});
	}, [depthLookAt]);

	// PageUp/PageDown and Shift+wheel move through a volume's slices. Not in
	// Present - the host's moving everyone, the same as panning is locked.
	useEffect(() => {
		const element = mapElement.current;
		if (!volume || locked || !element) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (isTypingTarget(event.target)) return;
			const delta = keyStep(event);
			if (delta === null) return;
			event.preventDefault();
			stepSlice(delta);
		};
		const wheel = wheelStepper();
		// Capture, on the map's own element, so it gets there before OL's
		// wheel zoom (on the viewport inside it) and can stop it.
		const onWheel = (event: WheelEvent) => {
			if (!event.shiftKey) return;
			event.preventDefault();
			event.stopPropagation();
			const delta = wheel(event.deltaX, event.deltaY, event.deltaMode, event.timeStamp);
			if (delta !== null) stepSlice(delta);
		};
		window.addEventListener("keydown", onKeyDown);
		element.addEventListener("wheel", onWheel, { capture: true, passive: false });
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			element.removeEventListener("wheel", onWheel, { capture: true });
		};
	}, [volume, locked, stepSlice]);

	return (
		<>
			<div ref={mapElement} className="map-node" />
			<AnnotationHover
				mapRef={mapRef}
				mapVersion={mapVersion}
				active={annotationsVisible && !activeTool && !counting && !rulerVisible}
				clickable={!selecting && !pending}
				mppX={slideSize?.mppX ?? null}
				mppY={slideSize?.mppY ?? null}
			/>
			{volume && depthView === "3d" && slideSize && !error && (
				<Suspense fallback={<div className="volume-view" />}>
					<VolumeView
						key={source.slideId}
						tilerUrl={source.tilerUrl}
						slideId={source.slideId}
						slideWidth={slideSize.width}
						slideHeight={slideSize.height}
						micronsPerPixel={slideSize.mppX}
						tileSize={slideSize.tileSize}
					/>
				</Suspense>
			)}
			{volume && !error && (
				<div className="map-node-slice" aria-live="polite">
					{sliceLabel(currentSlice, slices.length)}
				</div>
			)}
			{error && (
				<div className="map-node map-node--error">
					<p>{error}</p>
				</div>
			)}
		</>
	);
}

export default MapNode;
