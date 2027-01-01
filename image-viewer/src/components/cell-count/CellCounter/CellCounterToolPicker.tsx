import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useDrawContext } from "../../../context/DrawContext";
import { RoiBoxSizeOptions } from "../Tools";
import { countSummary } from "../CellCountDots";
import { mostRecentCellCount } from "../CellCountView";
import CellCountColourSwatch from "../CellCountColourSwatch";
import CountInvites from "../CountInvites";
import CountSection from "../CountSection";
import DotSettings from "./DotSettings";
import { useComparisonContext } from "../../../context/ComparisonContext";
import { useSharedCountContext } from "../../../context/SharedCountContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useSliceContext } from "../../../context/SliceContext";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCountMenu } from "../useCountMenu";
import CountColour from "./CountColour";
import { censorText } from "../../../textFilter";
import "./CellCounter.css";

const NO_ONE_TO_COUNT_WITH = "Needs someone else on the slide, and nothing already running";

// Settings before a count - only while idle (see CellCounter). Once Start is
// pressed, CellCounterDuring takes over for the rest of the session.
function CellCounterToolPicker() {
	const {
		withAnnotation,
		withRoi,
		boxSizeMicrons,
		colour,
		roiColour,
		setCounting,
		setWithAnnotation,
		setWithRoi,
		setBoxSizeMicrons,
		setRoiColour,
		setRoiConfirmed,
		resetCount,
		setSlice,
	} = useCellCountDrawContext();
	const { volume, current } = useSliceContext();
	// A map click can't mean both "add a shape vertex" and "tally a cell", so
	// counting can't start while a shape tool is selected.
	const { activeTool } = useDrawContext();
	const busy = activeTool !== null;
	const { cellCounts } = useCellCountStoreContext();
	const { roomId } = useCollectionContext();
	const recentCellCount = mostRecentCellCount(cellCounts);
	const { recentMenu } = useCountMenu();
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${recentCellCount?.label}`, recentCellCount ? recentMenu(recentCellCount) : undefined);
	const comparison = useComparisonContext();
	const shared = useSharedCountContext();

	const handleStart = () => {
		resetCount();
		setRoiConfirmed(false);
		setSlice(volume ? current : null);
		setCounting(true);
	};

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountInvites col />
				<DotSettings />
				<CountSection title="Options" fold>
					<div className="cc-chips cc-options">
						<button type="button" className="pn-chip" aria-pressed={withAnnotation} onClick={() => setWithAnnotation(!withAnnotation)}>
							With annotation
						</button>
						<button type="button" className="pn-chip" aria-pressed={withRoi} onClick={() => setWithRoi(!withRoi)}>
							With region of interest
						</button>
					</div>
					{withRoi && (
						<>
							<label className="cc-field">
								Box size
								<select className="pn-field" value={boxSizeMicrons} onChange={(e) => setBoxSizeMicrons(Number(e.target.value))}>
									{RoiBoxSizeOptions.map((size) => (
										<option key={size} value={size}>
											{size} µm
										</option>
									))}
								</select>
							</label>
							<div className="cc-field" role="group" aria-label="Box colour">
								Box colour
								<CountColour of="box" value={roiColour} onChange={setRoiColour} match={colour} />
							</div>
						</>
					)}
				</CountSection>
				<CountSection title="Recent" fold>
					{recentCellCount ? (
						<p className="cc-recent" onContextMenu={onContextMenu}>
							<CellCountColourSwatch breakdown={countSummary(recentCellCount).colours} className="cc-swatch" />
							<span className="cc-recent-label">{censorText(recentCellCount.label)}</span>
							<span className="pn-num">{recentCellCount.count}</span>
						</p>
					) : (
						<p className="pn-meta">No counts saved yet</p>
					)}
					{popup}
				</CountSection>
				{/* Both need the hub, so they're not offered at all without one. */}
				{roomId && (
					<CountSection title="Count together" fold>
						<div className="cc-buttons">
							<button
								type="button"
								className="pn-btn"
								disabled={busy || !comparison.canHost}
								title={comparison.canHost ? "Everyone counts the same region on their own, then compare" : NO_ONE_TO_COUNT_WITH}
								onClick={comparison.host}
							>
								Comparison
							</button>
							<button
								type="button"
								className="pn-btn"
								disabled={busy || !shared.canHost}
								title={shared.canHost ? "Everyone adds to one count. Uses the region of interest option" : NO_ONE_TO_COUNT_WITH}
								onClick={shared.host}
							>
								Shared count
							</button>
						</div>
					</CountSection>
				)}
			</div>
			{busy && <p className="pn-note warn cc-hint">Deselect the annotation tool first</p>}
			<div className="pn-foot cc-foot">
				<button type="button" className="pn-btn pn-btn-primary" disabled={busy} onClick={handleStart}>
					Start counting
				</button>
			</div>
		</>
	);
}

export default CellCounterToolPicker;
