import type Geometry from "ol/geom/Geometry";
import Polygon from "ol/geom/Polygon";
import type { Annotation } from "../../interfaces/Annotation";
import { sliceRangeText } from "../depth/markers";
import { geometryLength } from "../open-layers/Styles";
import { formatAreaMicrons, formatAreaPixels, formatDistanceMicrons, formatDistancePixels } from "../ruler/ruler";
import { savedBy } from "../saved/savedBy";
import { formatLongDate } from "../saved/savedDates";
import { ShapeTools } from "./Tools";

type Fact = [term: string, value: string];

// What an open row on the Saved tab says, and the box over the map.
function annotationFacts(annotation: Annotation, myId: string): Fact[] {
	const slices = sliceRangeText(annotation);
	const by = savedBy(annotation, myId);
	return [
		["Shape", ShapeTools[annotation.shape].label],
		["Line", `${annotation.lineThickness}px ${annotation.lineStyle}`],
		...(slices ? [["Slices", slices] as Fact] : []),
		...(annotation.notes ? [["Notes", annotation.notes] as Fact] : []),
		...(by ? [["Saved by", by] as Fact] : []),
		["Saved", formatLongDate(annotation.created)],
	];
}

// Area and perimeter of a closed shape, length of an open one - in slide
// pixels when the slide doesn't say how big a pixel is.
function sizeFacts(geometry: Geometry, mppX: number | null, mppY: number | null): Fact[] {
	const real = mppX !== null && mppY !== null;
	const scaled = geometry.clone();
	// Before measuring, since mppX and mppY can differ.
	if (real) scaled.scale(mppX, mppY, [0, 0]);
	const length = (real ? formatDistanceMicrons : formatDistancePixels)(geometryLength(scaled));
	if (!(scaled instanceof Polygon)) return [["Length", length]];
	return [
		["Area", (real ? formatAreaMicrons : formatAreaPixels)(scaled.getArea())],
		["Perimeter", length],
	];
}

export { annotationFacts, sizeFacts };
