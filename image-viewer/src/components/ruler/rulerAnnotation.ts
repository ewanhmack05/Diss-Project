import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import type { Annotation } from "../../interfaces/Annotation";
import { featureToGeoJson } from "../open-layers/GeoJSON";
import { sliceOf } from "../depth/markers";
import { measurementLabel, type Measurement } from "./ruler";

type LineLook = Pick<Annotation, "colour" | "lineStyle" | "lineThickness">;

// The group converted measurements go in.
const MEASUREMENTS = "Measurements";

// A measurement as a line annotation, named with its length and on the slice
// it was measured on.
function measurementAnnotation(measurement: Measurement, look: LineLook, id: string, groupId: string | null): Annotation {
	return {
		...look,
		id,
		groupId,
		label: measurementLabel(measurement),
		notes: "",
		shape: "line",
		geoJson: featureToGeoJson(new Feature(new LineString(measurement.coordinates))),
		created: new Date().toISOString(),
		...sliceOf(measurement.slice !== null, measurement.slice ?? 0, false),
	};
}

export { MEASUREMENTS, measurementAnnotation };
