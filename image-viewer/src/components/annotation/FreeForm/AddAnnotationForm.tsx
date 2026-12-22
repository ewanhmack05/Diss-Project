import { useState } from "react";
import { useDrawContext } from "../../../context/DrawContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { featureToGeoJson } from "../../open-layers/GeoJSON";
import ColourPicker from "../../colour-picker/ColourPicker";
import GroupField from "./GroupField";
import "./FreeForm.css";
import { newId } from "../../../newId";
import { useSliceContext } from "../../../context/SliceContext";
import { sliceOf } from "../../depth/markers";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";

function AddAnnotationForm() {
	const { pending, colour, lineThickness, lineStyle, setColour, setPending } = useDrawContext();
	const { groupNamed } = useAnnotationGroupContext();
	const { addAnnotation } = useAnnotationStoreContext();
	const [label, setLabel] = useState("");
	const [notes, setNotes] = useState("");
	const [group, setGroup] = useState("");
	// On a volume a shape goes on the slice it's drawn on, unless it's for all of them.
	const { volume, current } = useSliceContext();
	const [everySlice, setEverySlice] = useState(false);

	if (!pending) return null;

	const handleSave = () => {
		if (!label.trim()) return;
		const annotation = {
			id: newId(),
			label: label.trim(),
			notes: notes.trim(),
			colour,
			shape: pending.shape,
			lineStyle,
			lineThickness,
			geoJson: featureToGeoJson(pending.feature),
			created: new Date().toISOString(),
			...sliceOf(volume, current, everySlice),
		};
		void groupNamed(group).then((groupId) => addAnnotation({ ...annotation, groupId }));
		// Closes the form too, so there's nothing to clear.
		setPending(null);
	};

	// feature.set() fires OL's own change event, which the draw layer is
	// already listening for - re-styling the pending shape immediately, no
	// extra re-render plumbing needed.
	const handleColourChange = (next: string) => {
		setColour(next);
		pending.feature.set("colour", next);
	};

	return (
		<>
			<div className="an-body">
				<div className="pn-cols ff-cols">
					<section className="pn-col pn-sec">
						<label className="an-field">
							Label
							<input type="text" className="pn-field" value={label} maxLength={64} autoFocus placeholder="Name this annotation" onChange={(e) => setLabel(e.target.value)} />
						</label>
						<label className="an-field">
							Notes
							<textarea className="pn-field" value={notes} maxLength={256} rows={3} placeholder="Optional" onChange={(e) => setNotes(e.target.value)} />
						</label>
						<GroupField value={group} onChange={setGroup} newNote="A new group, made when you save." />
					</section>

					<section className="pn-col pn-sec">
						<h3 className="pn-sec-h">Colour</h3>
						<ColourPicker value={colour} onChange={handleColourChange} />
						{volume && (
							<label className="an-check ff-every">
								<input type="checkbox" checked={everySlice} onChange={(e) => setEverySlice(e.target.checked)} />
								On every slice, not just slice {current + 1}
							</label>
						)}
					</section>
				</div>
			</div>
			<div className="pn-foot ff-foot">
				<button type="button" className="pn-btn" onClick={() => setPending(null)}>
					Redraw
				</button>
				<button type="button" className="pn-btn pn-btn-primary" disabled={!label.trim()} onClick={handleSave}>
					Save
				</button>
			</div>
		</>
	);
}

export default AddAnnotationForm;
