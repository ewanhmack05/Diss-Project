import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { DotSizeOptions } from "../Tools";
import { useComparisonContext } from "../../../context/ComparisonContext";
import { useSharedCountContext } from "../../../context/SharedCountContext";
import CountSection from "../CountSection";
import { boxColour } from "../roiBox";
import CountColour from "./CountColour";
import "./CellCounter.css";

// Dot size and colour - set before a count and changed during one.
function DotSettings() {
	const { colour, dotSize, setColour, setDotSize, withRoi, roiColour } = useCellCountDrawContext();
	const comparison = useComparisonContext();
	const shared = useSharedCountContext();
	const joinedBox = comparison.fixedRoiGeoJson ?? shared.fixedRoiGeoJson;
	return (
		<CountSection title="Dots" className="cc-dots">
			<label className="cc-field">
				Dot size
				<select className="pn-field" value={dotSize} onChange={(e) => setDotSize(Number(e.target.value))}>
					{DotSizeOptions.map((size) => (
						<option key={size} value={size}>
							{size}px
						</option>
					))}
				</select>
			</label>
			<CountColour of="dot" value={colour} onChange={setColour} match={withRoi ? boxColour(joinedBox, roiColour) : undefined} />
		</CountSection>
	);
}

export default DotSettings;
