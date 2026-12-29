import Feature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import { featureToGeoJson, readShape } from "../open-layers/GeoJSON";

// What boxes were before they had a colour, so ones saved without still look the same.
const RoiBoxColour = "#00e0ff";

// The colour is saved in the box's own GeoJson, as a property, so it goes
// wherever the box does - the store, a session, a comparison, a message. It can
// come from someone else's viewer, so it's checked. The picker can add an
// opacity on the end, which the box doesn't use.
function roiColourOf(colour: unknown): string {
	return (typeof colour === "string" && /^#[0-9a-f]{6}/i.exec(colour)?.[0]) || RoiBoxColour;
}

// fillColour is worked out here since the GPU style can't fade a colour itself.
function roiFeature<T extends Geometry>(geometry: T, colour: unknown): Feature<T> {
	const stroke = roiColourOf(colour);
	const feature = new Feature<T>(geometry);
	feature.setProperties({ colour: stroke, fillColour: `${stroke}1a` });
	return feature;
}

// Null if it can't be read, so a count with a broken box still shows its dots.
function roiFromGeoJson(geoJson: string): Feature<Geometry> | null {
	const saved = readShape(geoJson);
	return saved && roiFeature<Geometry>(saved.getGeometry()!, saved.get("colour"));
}

// The colour of the box being counted in: someone else's when you've joined
// theirs, or the one you've picked.
function boxColour(joinedGeoJson: string | null, picked: string): string {
	return joinedGeoJson ? ((roiFromGeoJson(joinedGeoJson)?.get("colour") as string | undefined) ?? RoiBoxColour) : roiColourOf(picked);
}

function roiToGeoJson(roi: Feature<Geometry>): string {
	return featureToGeoJson(new Feature({ geometry: roi.getGeometry(), colour: roi.get("colour") }));
}

export { RoiBoxColour, boxColour, roiColourOf, roiFeature, roiFromGeoJson, roiToGeoJson };
