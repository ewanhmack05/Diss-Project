import type Feature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import type VectorSource from "ol/source/Vector";
import type { Annotation } from "../../interfaces/Annotation";
import { geoJsonToFeature } from "./GeoJSON";
import { setAnnotationRenderProperties } from "./Styles";

// Each annotation's shape, kept while the annotation is - so hiding a group and
// showing it again doesn't read its GeoJSON twice. An edit makes a new
// annotation object, which gets a new shape.
const made = new WeakMap<Annotation, Feature<Geometry>>();

function featureOf(annotation: Annotation): Feature<Geometry> {
	const known = made.get(annotation);
	// The edit form tries colours out on the shape itself, and a save that's
	// turned down goes back to the old annotation - so not if they differ.
	if (known && known.get("colour") === annotation.colour) return known;
	const feature = geoJsonToFeature(annotation.geoJson);
	feature.setId(annotation.id);
	feature.set("colour", annotation.colour);
	feature.set("lineThickness", annotation.lineThickness);
	feature.set("lineStyle", annotation.lineStyle);
	feature.set("shape", annotation.shape);
	// AnnotationLayer keeps a group's shapes together.
	feature.set("groupId", annotation.groupId ?? null);
	setAnnotationRenderProperties(feature);
	made.set(annotation, feature);
	return feature;
}

// Puts exactly these on the map, only touching what's different from what's
// there now - everything else keeps what's already on the GPU.
function showAnnotations(source: VectorSource, annotations: readonly Annotation[]): void {
	const wanted = new Set<Feature>(annotations.map(featureOf));
	const current = source.getFeatures();
	const gone = current.filter((feature) => !wanted.has(feature));
	// One go rather than one at a time, when it's another collection.
	if (gone.length === current.length) source.clear();
	else if (gone.length > 0) source.removeFeatures(gone);
	const added = [...wanted].filter((feature) => !source.hasFeature(feature));
	if (added.length > 0) source.addFeatures(added);
}

export { showAnnotations };
