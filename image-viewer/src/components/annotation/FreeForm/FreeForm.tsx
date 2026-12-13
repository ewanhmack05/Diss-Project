import { useEffect, useState } from "react";
import { useDrawContext } from "../../../context/DrawContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import FreeFormToolPicker from "./FreeFormToolPicker";
import AddAnnotationForm from "./AddAnnotationForm";

// Swaps the tool picker for the save form as soon as a shape has been
// drawn (pending non-null).
function FreeForm() {
	const { pending, activeTool, setActiveTool } = useDrawContext();
	const { counting } = useCellCountDrawContext();

	// Line is picked when the tab opens, and cleared again when it closes (or
	// switches to Saved), so the map isn't left drawing with no panel showing.
	// Lives here rather than in the tool picker - that remounts every time the
	// save form closes, which kept snapping the tool back to Line. A shape
	// already picked on the way in (the shortcut wheel) is kept - held from the
	// first render, since StrictMode's extra cleanup has cleared it by the rerun.
	const [startTool] = useState(() => activeTool ?? "line");
	useEffect(() => {
		if (!counting) setActiveTool(startTool);
		return () => setActiveTool(null);
	}, []);

	return pending ? <AddAnnotationForm /> : <FreeFormToolPicker />;
}

export default FreeForm;
