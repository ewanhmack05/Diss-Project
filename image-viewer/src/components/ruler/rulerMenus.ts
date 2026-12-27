import type Map from "ol/Map";
import { boundingExtent } from "ol/extent";
import type { DepthView } from "../../context/SliceContext";
import { zoomToExtent } from "../navigation/navigation";
import type { MenuItem } from "../panel/menuItems";
import type { Measurement } from "./ruler";

interface MeasurementMenu {
	// The host's moving everyone, so your view stays on theirs.
	presenting: boolean;
	// They can only look at the open collection, whether or not it's ended.
	viewOnly: boolean;
	// There's an open collection to save an annotation in.
	canSave: boolean;
	onZoom: () => void;
	onCopy: () => void;
	onConvert: () => void;
	onRemove: () => void;
}

// A measurement - its row under Recent, or the distance showing.
function measurementMenuItems({ presenting, viewOnly, canSave, onZoom, onCopy, onConvert, onRemove }: MeasurementMenu): MenuItem[] {
	return [
		{ label: "Zoom to it", disabled: presenting, onSelect: onZoom },
		{ label: "Copy distance", onSelect: onCopy },
		...(viewOnly ? [] : [{ label: "Convert to annotation", disabled: !canSave, onSelect: onConvert }]),
		{ label: "Remove", danger: true, onSelect: onRemove },
	];
}

interface ZoomActions {
	view: DepthView;
	setView: (view: DepthView) => void;
	showSlice: (slice: number) => void;
	showMeasurement: (id: string) => void;
}

// Its line on the map, in 2D, on the slice it was measured on.
function zoomToMeasurement({ id, slice, coordinates }: Measurement, map: Map, { view, setView, showSlice, showMeasurement }: ZoomActions): void {
	showMeasurement(id);
	if (view === "3d") setView("2d");
	if (slice !== null) showSlice(slice);
	zoomToExtent(map, boundingExtent(coordinates));
}

export { measurementMenuItems, zoomToMeasurement };
