import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { useToolbarContext } from "../../../context/ToolbarContext";

// Picking happens on the Annotations panel's Groups tab, so that's where this
// goes, with them picked.
function usePickOnMap(): (ids: string[]) => void {
	const { select } = useAnnotationSelectContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	return (ids) => {
		select(ids, false);
		raiseTool("annotations");
		setPanelTab("annotations", "select");
	};
}

export { usePickOnMap };
