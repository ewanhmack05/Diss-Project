import GeoJSONFormat from "ol/format/GeoJSON";
import type Feature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import LineString from "ol/geom/LineString";
import Polygon from "ol/geom/Polygon";

const format = new GeoJSONFormat();

// Slide pixels to a tenth - full doubles (88734.88763302466) nearly
// double what the map has to load, and a tenth of a pixel never shows.
export const CoordinateDecimals = 1;

function featureToGeoJson(feature: Feature<Geometry>): string {
	return format.writeFeature(feature, { decimals: CoordinateDecimals });
}

function geoJsonToFeature(geoJson: string): Feature<Geometry> {
	return format.readFeature(geoJson) as Feature<Geometry>;
}

// Null if it isn't a line or an area with real numbers for corners. For anything
// that's been in someone else's hands: one that throws, or is all NaN, takes
// everything drawn with it.
function readShape(geoJson: unknown): Feature<LineString | Polygon> | null {
	if (typeof geoJson !== "string") return null;
	try {
		const feature = geoJsonToFeature(geoJson);
		const geometry = feature.getGeometry();
		if (!(geometry instanceof LineString || geometry instanceof Polygon)) return null;
		const numbers = geometry.getFlatCoordinates();
		return numbers.length > 0 && numbers.every(Number.isFinite) ? (feature as Feature<LineString | Polygon>) : null;
	} catch {
		return null;
	}
}

export { featureToGeoJson, geoJsonToFeature, readShape };
