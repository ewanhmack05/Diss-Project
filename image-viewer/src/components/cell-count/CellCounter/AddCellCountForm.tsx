import { useState, type ReactNode } from "react";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { ListDetails } from "../../panel/GroupedList";
import CountSection from "../CountSection";
import CountedBy from "../CountedBy";
import { colourBreakdownFromDots, placedByBreakdown } from "../CellCountDots";
import { countFacts } from "../countFacts";
import { countDetailsItems } from "../countMenus";
import { useCopyText } from "../../panel/useCopyText";
import "./CellCounter.css";
import { newId } from "../../../newId";

// Only once a count has been stopped (pending non-null). Colour, count and
// dot size were decided while counting, so this just names and saves it.
function AddCellCountForm() {
	const { addCellCount } = useCellCountStoreContext();
	const { pending, setPending, resetCount } = useCellCountDrawContext();
	const [label, setLabel] = useState("");
	const [notes, setNotes] = useState("");
	const copyText = useCopyText();

	if (!pending) return null;

	const handleSave = () => {
		if (!label.trim()) return;
		addCellCount({
			id: newId(),
			label: label.trim(),
			notes: notes.trim(),
			dots: JSON.stringify(pending.dots),
			withAnnotation: pending.withAnnotation,
			withRoi: pending.withRoi,
			count: pending.count,
			dotSize: pending.dotSize,
			locationX: pending.location?.x ?? null,
			locationY: pending.location?.y ?? null,
			regionOfInterest: pending.roiGeoJson ? { id: newId(), geoJson: pending.roiGeoJson, created: new Date().toISOString() } : null,
			created: new Date().toISOString(),
			// On a volume, the slice it was counted on, wherever you are now.
			...(pending.slice !== null ? { slice: pending.slice } : {}),
		});
		setPending(null);
		resetCount();
	};

	const handleRecount = () => {
		setPending(null);
		resetCount();
	};

	const people = placedByBreakdown(pending.dots);
	const facts: [string, ReactNode][] = [];
	if (people.length > 0) facts.push(["Counted by", <CountedBy key="people" people={people} />]);
	facts.push(["Count", pending.count], ["Dot size", `${pending.dotSize}px`]);

	const name = label.trim() || "New count";
	const copied = countFacts({ ...pending, dots: null, colourCounts: colourBreakdownFromDots(pending.dots), placedByCounts: people });

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection className="cc-form">
					<label className="cc-field">
						Label
						<input className="pn-field" type="text" value={label} maxLength={64} autoFocus placeholder="Name this count" onChange={(e) => setLabel(e.target.value)} />
					</label>
					<label className="cc-field">
						Notes
						<textarea className="pn-field cc-notes" value={notes} maxLength={256} rows={3} placeholder="Any thoughts on this count" onChange={(e) => setNotes(e.target.value)} />
					</label>
				</CountSection>
				<CountSection title="Details" fold>
					<ListDetails facts={facts} menu={{ label: `Copy from ${name}`, items: () => countDetailsItems(name, pending.count, copied, copyText) }} />
				</CountSection>
			</div>
			<div className="pn-foot cc-foot">
				<button type="button" className="pn-btn" onClick={handleRecount}>
					Recount
				</button>
				<button type="button" className="pn-btn pn-btn-primary" disabled={!label.trim()} onClick={handleSave}>
					Save
				</button>
			</div>
		</>
	);
}

export default AddCellCountForm;
