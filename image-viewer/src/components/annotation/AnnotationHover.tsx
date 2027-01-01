import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import type Map from "ol/Map";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type VectorSource from "ol/source/Vector";
import { buffer, boundingExtent } from "ol/extent";
import { useAnnotationGroupContext } from "../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useAuthContext } from "../../context/AuthContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import { ListDetails } from "../panel/GroupedList";
import { CLICK_TOLERANCE_PX, featureAt } from "./Select/selection";
import { annotationFacts, sizeFacts } from "./annotationFacts";
import { censorText } from "../../textFilter";
import "./AnnotationHover.css";

// Gap between the pointer and the box, in screen pixels.
const OFFSET_PX = 16;

interface AnnotationHoverProps {
	mapRef: RefObject<Map | null>;
	mapVersion: number;
	// Off while the annotations are hidden, or the pointer's drawing or counting.
	active: boolean;
	// Whether a click opens it on the Saved tab - not while clicks pick things
	// on the Groups tab, or a new shape's waiting for its name.
	clickable: boolean;
	mppX: number | null;
	mppY: number | null;
}

interface Hover {
	id: string;
	// Which way the box opens - towards the middle of the map, so it stays on it.
	style: CSSProperties;
}

function annotationAt(map: Map, source: VectorSource, pixel: number[]) {
	const coordinate = map.getCoordinateFromPixel(pixel);
	if (!coordinate) return null;
	const tolerance = CLICK_TOLERANCE_PX * (map.getView().getResolution() ?? 1);
	const near = source.getFeaturesInExtent(buffer(boundingExtent([coordinate]), tolerance));
	return featureAt(near, coordinate, tolerance);
}

// The details of the annotation under the pointer, in a box beside it, and a
// click to open it on the Saved tab. Its own component so the pointer moving doesn't re-render MapNode.
function AnnotationHover({ mapRef, mapVersion, active, clickable, mppX, mppY }: AnnotationHoverProps) {
	const { annotations, annotationsSource, goToSaved, setSelectedAnnotationId } = useAnnotationStoreContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	const { groups } = useAnnotationGroupContext();
	const { user } = useAuthContext();
	const [hover, setHover] = useState<Hover | null>(null);

	useEffect(() => {
		const map = mapRef.current;
		if (!map || !active) return;
		const viewport = map.getViewport();
		// Where the pointer is, or null when it's off the map or dragging it.
		let pixel: number[] | null = null;
		let frame = 0;

		const look = () => {
			frame = 0;
			const size = map.getSize();
			const hit = pixel && annotationAt(map, annotationsSource, pixel);
			if (!pixel || !size || !hit) return setHover(null);
			const [x, y] = pixel;
			const [width, height] = size;
			setHover({
				id: String(hit.getId()),
				style: {
					...(x > width / 2 ? { right: width - x + OFFSET_PX } : { left: x + OFFSET_PX }),
					...(y > height / 2 ? { bottom: height - y + OFFSET_PX } : { top: y + OFFSET_PX }),
				},
			});
		};
		// Once a frame at most, however fast the pointer moves.
		const lookSoon = () => {
			frame ||= requestAnimationFrame(look);
		};
		const onMove = (e: MapBrowserEvent) => {
			const event = e.originalEvent as PointerEvent;
			// The overview map and zoom buttons sit over the map.
			const onControl = (event.target as Element).closest(".ol-overlaycontainer-stopevent");
			pixel = e.dragging || event.pointerType === "touch" || onControl ? null : e.pixel;
			lookSoon();
		};
		const onLeave = () => {
			pixel = null;
			lookSoon();
		};
		const onMoveStart = () => setHover(null);

		map.on("pointermove", onMove);
		map.on("movestart", onMoveStart);
		// Zooming, or a change to what's drawn, can put something else under a
		// pointer that hasn't moved.
		map.on("moveend", lookSoon);
		annotationsSource.on("change", lookSoon);
		viewport.addEventListener("pointerleave", onLeave);
		return () => {
			cancelAnimationFrame(frame);
			map.un("pointermove", onMove);
			map.un("movestart", onMoveStart);
			map.un("moveend", lookSoon);
			annotationsSource.un("change", lookSoon);
			viewport.removeEventListener("pointerleave", onLeave);
			setHover(null);
		};
	}, [mapRef, mapVersion, active, annotationsSource]);

	useEffect(() => {
		const map = mapRef.current;
		if (!map || !active || !clickable) return;
		// singleclick, so double clicking to zoom doesn't count.
		const onClick = (e: MapBrowserEvent) => {
			const hit = annotationAt(map, annotationsSource, e.pixel);
			if (!hit) return;
			// Out of any edit form, which would show instead of the list. It
			// saves what's waiting as it closes.
			setSelectedAnnotationId(null);
			goToSaved(String(hit.getId()));
			setPanelTab("annotations", "saved");
			raiseTool("annotations");
		};
		map.on("singleclick", onClick);
		return () => map.un("singleclick", onClick);
	}, [mapRef, mapVersion, active, clickable, annotationsSource, goToSaved, setSelectedAnnotationId, setPanelTab, raiseTool]);

	const annotation = hover && annotations.find((a) => a.id === hover.id);
	const geometry = hover && annotationsSource.getFeatureById(hover.id)?.getGeometry();
	if (!annotation || !geometry) return null;

	const group = groups.find((g) => g.id === annotation.groupId);
	return (
		<div className="annotation-hover" role="tooltip" style={hover.style}>
			<p className="annotation-hover-name">
				<span className="annotation-hover-colour" style={{ background: annotation.colour }} />
				{censorText(annotation.label)}
			</p>
			<ListDetails
				facts={[...sizeFacts(geometry, mppX, mppY), ...(group ? [["Group", group.name] as [string, string]] : []), ...annotationFacts(annotation, user.id)]}
			/>
		</div>
	);
}

export default AnnotationHover;
