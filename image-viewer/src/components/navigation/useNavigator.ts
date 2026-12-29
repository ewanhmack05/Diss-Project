import { useMemo } from "react";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { useSliceContext } from "../../context/SliceContext";
import { mapNavigator, type Navigator } from "./navigation";

// Whichever's on screen, the map or the block. Null until there's one to move -
// in 3D that's while the slices load, as the map's covered by then.
function useNavigator(): Navigator | null {
	const { slideMap, block } = useSlideMapContext();
	const { view } = useSliceContext();
	return useMemo(() => (view === "3d" ? block : slideMap && mapNavigator(slideMap)), [view, block, slideMap]);
}

export { useNavigator };
