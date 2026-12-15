import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { DotSizeOptions } from "../Tools";
import ColourPicker from "../../colour-picker/ColourPicker";
import CountSection from "../CountSection";
import "./CellCounter.css";

// Dot size and colour - set before a count and changed during one.
function DotSettings() {
	const { colour, dotSize, setColour, setDotSize } = useCellCountDrawContext();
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
			<ColourPicker value={colour} onChange={setColour} />
		</CountSection>
	);
}

export default DotSettings;
