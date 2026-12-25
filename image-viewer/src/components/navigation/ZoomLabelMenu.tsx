import { useNavigationContext } from "../../context/NavigationContext";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { useRightClickMenuOn } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import { showWholeSlide, zoomToResolution } from "./navigation";
import { zoomLabelItems } from "./navigationMenus";

// The right-click menu of the magnification above the overview.
function ZoomLabelMenu() {
	const { slideMap } = useSlideMapContext();
	const { presenting } = useNavigationContext();
	const copyText = useCopyText();
	const zoomLabel = slideMap?.zoomLabel ?? null;

	return useRightClickMenuOn(
		zoomLabel,
		"Options for magnification",
		slideMap
			? zoomLabelItems({
					scannedAt: slideMap.objectivePower,
					furthest: slideMap.map.getView().getMaxResolution(),
					presenting,
					onGo: (resolution) => zoomToResolution(slideMap.map, resolution),
					onWhole: () => showWholeSlide(slideMap),
					onCopy: () => copyText(zoomLabel?.textContent ?? "", "the magnification"),
				})
			: undefined,
	);
}

export default ZoomLabelMenu;
