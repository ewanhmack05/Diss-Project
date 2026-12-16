import { useMemo } from "react";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useLayersContext } from "../../../context/LayersContext";
import { tally, type Tally } from "./layers";
import { savedCheck, useLookingAt } from "./useOnTheMap";

// How many of the collection's annotations are on the map, and why the rest
// aren't - the On the map tab's line and the Collections button's dot both
// read this, so they can't disagree.
function useMapTally(): Tally {
	const { annotations, mapFilter } = useAnnotationStoreContext();
	const { hidden } = useLayersContext();
	const lookingAt = useLookingAt();
	return useMemo(() => tally(annotations, hidden, savedCheck(mapFilter), lookingAt), [annotations, hidden, mapFilter, lookingAt]);
}

export { useMapTally };
