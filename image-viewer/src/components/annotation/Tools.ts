import LineString from "ol/geom/LineString";
import { createBox, createRegularPolygon } from "ol/interaction/Draw";
import type { Options as DrawOptions } from "ol/interaction/Draw";

type ShapeTool = "line" | "freehand" | "polygon" | "arrow" | "rectangle" | "circle";
type LineStyleName = "solid" | "dashed";

interface ShapeToolConfig {
	label: string;
	drawType: "LineString" | "Polygon" | "Circle";
	freehand?: boolean;
	maxPoints?: number;
	geometryFunction?: DrawOptions["geometryFunction"];
}

// First point to last, however many Draw collected on the way - a dragged line
// stays straight. Finishing a drag takes the last point off, which would leave
// only one, so the line's left as it was.
const straightLine: NonNullable<DrawOptions["geometryFunction"]> = (coordinates, geometry) => {
	const points = coordinates as number[][];
	const line = (geometry as LineString | undefined) ?? new LineString([]);
	if (points.length > 1) line.setCoordinates([points[0], points[points.length - 1]]);
	return line;
};

const ShapeTools: Record<ShapeTool, ShapeToolConfig> = {
	line: { label: "Line", drawType: "LineString", maxPoints: 2, geometryFunction: straightLine },
	arrow: { label: "Arrow", drawType: "LineString", maxPoints: 2, geometryFunction: straightLine },
	freehand: { label: "Freehand", drawType: "LineString", freehand: true },
	polygon: { label: "Polygon", drawType: "Polygon" },
	rectangle: { label: "Rectangle", drawType: "Circle", geometryFunction: createBox() },
	circle: { label: "Circle", drawType: "Circle", geometryFunction: createRegularPolygon(50, 0) },
};

const ShapeOrder: ShapeTool[] = ["line", "freehand", "polygon", "arrow", "rectangle", "circle"];

// The colour picker's swatches, and the colours the Saved filters know by name.
const NamedColours = [
	{ name: "Red", colour: "#FB0909" },
	{ name: "Blue", colour: "#0913FB" },
	{ name: "Pink", colour: "#FB09FB" },
	{ name: "Black", colour: "#000000" },
	{ name: "Green", colour: "#168304" },
	{ name: "Cyan", colour: "#06EAF9" },
	{ name: "Yellow", colour: "#F9E006" },
	{ name: "White", colour: "#FFFFFF" },
];
const PreDefinedColours = NamedColours.map(({ colour }) => colour);

// What a new shape or cell-count dot starts in - the palette's yellow, so
// it shows as a swatch rather than Custom (and filters as yellow).
const DefaultColour = "#F9E006";

// A colour someone else's viewer sent or saved, if it's one the map can draw with.
function safeColour(colour: unknown): string {
	return typeof colour === "string" && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(colour) ? colour : DefaultColour;
}

const LineThicknessOptions = [1, 2, 3, 4, 5, 6];

export { straightLine, ShapeTools, ShapeOrder, NamedColours, PreDefinedColours, DefaultColour, LineThicknessOptions, safeColour };
export type { ShapeTool, LineStyleName, ShapeToolConfig };
