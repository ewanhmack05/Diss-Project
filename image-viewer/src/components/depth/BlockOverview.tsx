import { useEffect, type RefObject } from "react";
import Feature from "ol/Feature";
import Polygon from "ol/geom/Polygon";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { useSliceContext } from "../../context/SliceContext";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { magnificationAt, type Overview } from "../open-layers/OpenLayers";
import { blockFootprintStyle } from "../open-layers/Styles";

// The overview while the block's showing: a box round the part of the slice the
// camera can see, somewhere to press or drag to go there, and how close it is.
// OL's own box is for the 2D map, and hidden (see MapNode.css).
function BlockOverview({ overviewRef }: { overviewRef: RefObject<Overview | null> }) {
	const { slideMap, block } = useSlideMapContext();
	const { onCamera } = useSliceContext();

	useEffect(() => {
		const overview = overviewRef.current;
		if (!overview || !slideMap || !block) return;
		const seen = new Feature<Polygon>();
		const layer = new VectorLayer({ source: new VectorSource({ features: [seen] }), style: blockFootprintStyle(getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#3fb6a8") });
		overview.map.addLayer(layer);
		const furthest = slideMap.map.getView().getMaxResolution();
		const draw = () => {
			const ring = block.footprint();
			seen.setGeometry(ring.length > 0 ? new Polygon([[...ring, ring[0]]]) : undefined);
			overview.showMagnification(magnificationAt(block.resolution() ?? furthest, [furthest], slideMap.objectivePower));
		};
		draw();
		const stop = onCamera(draw);
		return () => {
			stop();
			overview.showMagnification(null);
			overview.map.removeLayer(layer);
			layer.dispose();
		};
	}, [overviewRef, slideMap, block, onCamera]);

	useEffect(() => {
		const overview = overviewRef.current;
		const element = overview?.element;
		const picture = element?.querySelector<HTMLElement>(".ol-overviewmap-map");
		if (!overview || !element || !picture || !block) return;
		const go = (event: PointerEvent) => {
			const [x, y] = overview.map.getEventCoordinate(event);
			block.centreOn(x, y);
		};
		// Capture, on the box round it, so OL doesn't move the 2D map as well.
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0 || !picture.contains(event.target as Node)) return;
			event.stopPropagation();
			picture.setPointerCapture(event.pointerId);
			go(event);
		};
		const onMove = (event: PointerEvent) => {
			if (picture.hasPointerCapture(event.pointerId)) go(event);
		};
		element.addEventListener("pointerdown", onDown, true);
		picture.addEventListener("pointermove", onMove);
		return () => {
			element.removeEventListener("pointerdown", onDown, true);
			picture.removeEventListener("pointermove", onMove);
		};
	}, [overviewRef, block]);

	return null;
}

export default BlockOverview;
