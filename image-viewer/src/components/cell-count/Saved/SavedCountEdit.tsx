import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import type { CellCount } from "../../../interfaces/CellCount";
import { useSharedText } from "../../realtime/useSharedText";
import { LABEL_MAX, NOTES_MAX } from "../../realtime/autosave";
import { newChangeSet } from "../../annotation/bulk";
import EditingWith from "../../realtime/EditingWith";
import { countSummary } from "../CellCountDots";
import CountedBy, { ColourCounts } from "../CountedBy";
import CellCountColourSwatch from "../CellCountColourSwatch";
import CountSection from "../CountSection";
import { ListDetails } from "../../panel/GroupedList";
import { useCopyText } from "../../panel/useCopyText";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { countFacts } from "../countFacts";
import { countDetailsItems } from "../countMenus";
import { useCountMenu } from "../useCountMenu";
import BackBar from "./BackBar";
import "./SavedCountList.css";

interface SavedCountEditProps {
	cellCount: CellCount;
	onBack: () => void;
	// Closes the form and shows its timeline.
	onHistory: () => void;
}

// Same as SavedAnnotationEdit: label and notes are shared live, so several
// people can type in them at once, and everything saves as it changes.
// The rest are facts about how it was counted - they still ride along in the
// PUT body unchanged (the endpoint overwrites whatever it's given).
function SavedCountEdit({ cellCount, onBack, onHistory }: SavedCountEditProps) {
	const { storedText, updateCellCount, deleteCellCount } = useCellCountStoreContext();
	const { groups } = useCellCountGroupContext();
	const { menuFor } = useCountMenu();
	const copyText = useCopyText();
	const groupName = groups.find((g) => g.id === cellCount.groupId)?.name;

	// Read by the save, which outlives any one render.
	const { withAnnotation, withRoi, count, dotSize } = cellCount;
	const factsRef = useRef({ withAnnotation, withRoi, count, dotSize });
	// Every save while the form's open is one change - see SavedAnnotationEdit.
	const [changeSet] = useState(newChangeSet);
	const updateRef = useRef(updateCellCount);
	useEffect(() => {
		updateRef.current = updateCellCount;
		factsRef.current = { withAnnotation, withRoi, count, dotSize };
	});

	const { values, editors, fieldProps, cancel } = useSharedText({
		docId: `cellCount:${cellCount.id}`,
		id: cellCount.id,
		label: cellCount.label,
		notes: cellCount.notes ?? "",
		stored: storedText,
		save: (text, options) => updateRef.current(cellCount.id, factsRef.current, text, changeSet, options),
	});

	// The summary, not the dots - editing a label doesn't need them loaded.
	const { colours, people } = countSummary(cellCount);

	const handleDelete = () => {
		cancel();
		deleteCellCount(cellCount.id);
		onBack();
	};

	const facts: [string, ReactNode][] = [
		[
			"Colour",
			colours.length > 0 ? (
				<span key="colour" className="cc-chips">
					<CellCountColourSwatch breakdown={colours} className="cc-swatch" />
					<ColourCounts colours={colours} />
				</span>
			) : (
				"No colour recorded"
			),
		],
	];
	if (people.length > 0) facts.push(["Counted by", <CountedBy key="people" people={people} />]);
	facts.push(
		["With annotation", withAnnotation ? "Yes" : "No"],
		["With region of interest", withRoi ? "Yes" : "No"],
		["Count", count],
		["Dot size", `${dotSize}px`],
	);
	if (groupName) facts.push(["Group", groupName]);

	return (
		<>
			<BackBar onBack={onBack} name={cellCount.label} menu={menuFor(cellCount, onHistory, handleDelete)} />
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection className="cc-form">
					<label className="cc-field">
						Label
						<input className="pn-field" type="text" maxLength={LABEL_MAX} {...fieldProps("label")} />
					</label>
					{!values.label.trim() && <p className="pn-note warn">Label needed - the last one's kept for now</p>}
					<label className="cc-field">
						Notes
						<textarea className="pn-field cc-notes" maxLength={NOTES_MAX} rows={3} placeholder="Any thoughts on this count" {...fieldProps("notes")} />
					</label>
					<p className="pn-meta">Saves as you go</p>
					<EditingWith editors={editors} menus />
				</CountSection>
				<CountSection title="Details" fold>
					<ListDetails
						facts={facts}
						menu={{
							label: `Copy from ${cellCount.label}`,
							items: () => countDetailsItems(cellCount.label, count, countFacts(cellCount, groupName), copyText),
						}}
					/>
				</CountSection>
			</div>
			<div className="pn-foot cc-foot">
				<button type="button" className="pn-btn pn-btn-primary" onClick={onBack}>
					Done
				</button>
			</div>
		</>
	);
}

export default SavedCountEdit;
