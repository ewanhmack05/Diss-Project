import { useEffect } from "react";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { useComparisonContext } from "../../../context/ComparisonContext";
import CellCounterToolPicker from "./CellCounterToolPicker";
import CellCounterDuring from "./CellCounterDuring";
import AddCellCountForm from "./AddCellCountForm";
import ComparisonWaiting from "../comparison/ComparisonWaiting";
import ComparisonResults from "../comparison/ComparisonResults";

// Three stages: pick settings and Start (CellCounterToolPicker), the
// counting session itself - ROI placement then the live tally
// (CellCounterDuring) - and, once stopped, naming and saving the result
// (AddCellCountForm, mirrors FreeForm.tsx's own pending swap). A comparison
// count adds waiting on everyone else and the results between the last two.
function CellCounter() {
	const { pending, counting } = useCellCountDrawContext();
	const { stage } = useComparisonContext();
	const { setViewedCellCountId } = useCellCountStoreContext();
	// The last count can be put on the map from here. Its dots look the same as
	// new ones, and nothing here takes it off once counting starts.
	useEffect(() => {
		if (counting) setViewedCellCountId(null);
	}, [counting, setViewedCellCountId]);

	if (stage === "results") return <ComparisonResults />;
	if (stage === "waiting") return <ComparisonWaiting />;
	if (pending) return <AddCellCountForm />;
	if (counting) return <CellCounterDuring />;
	return <CellCounterToolPicker />;
}

export default CellCounter;
