import { useState } from "react";
import { useSliceContext } from "../../context/SliceContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useDrawContext } from "../../context/DrawContext";
import { newId } from "../../newId";
import { isUsable, markerGeoJson, type MarkerBox } from "./markers";

// What to do next, step by step. Each says which of the three clicks it is.
const HINTS = {
	first: "1 of 3: click one corner",
	second: "2 of 3: click the opposite corner",
	depth: "3 of 3: click a slice to set the depth",
} as const;

// The Depth tab's Mark section, in 3D: placing a box round a feature that
// spans slices, and saving it as a rectangle annotation with its slices (see
// markers.ts). The 3D view takes the three clicks - a corner, the opposite
// corner on the same slice, then how deep; this says what to do and names it.
function MarkerSection({ count, locked }: { count: number; locked: boolean }) {
	const { marking, setMarking } = useSliceContext();
	const { canEdit } = useCollectionContext();
	if (!canEdit || locked) return null;

	return (
		<section className="pn-col pn-sec depth-marker">
			<h3 className="pn-sec-h">Mark</h3>
			{marking === null && (
				<button type="button" className="pn-btn pn-btn-primary depth-wide-btn" onClick={() => setMarking({ stage: "first" })}>
					Mark a box
				</button>
			)}
			{marking && marking.stage !== "form" && (
				<>
					<p className="pn-note depth-step">{HINTS[marking.stage]}</p>
					<button type="button" className="pn-btn depth-wide-btn" onClick={() => setMarking(null)}>
						Cancel
					</button>
				</>
			)}
			{marking?.stage === "form" && <MarkerForm key={JSON.stringify(marking.box)} box={marking.box} count={count} />}
		</section>
	);
}

// Naming it, and the slices it spans - from the clicks, but changeable.
function MarkerForm({ box, count }: { box: MarkerBox; count: number }) {
	const { setMarking } = useSliceContext();
	const { addAnnotation } = useAnnotationStoreContext();
	const { colour } = useDrawContext();
	const [label, setLabel] = useState("Marker");
	// Shown from 1, like the slider.
	const [from, setFrom] = useState(box.sliceFrom + 1);
	const [to, setTo] = useState(box.sliceTo + 1);
	const ranged = { ...box, sliceFrom: Math.min(from, to) - 1, sliceTo: Math.max(from, to) - 1 };
	const inVolume = from >= 1 && to >= 1 && from <= count && to <= count;
	const ok = label.trim() !== "" && inVolume && isUsable(ranged);

	const save = () => {
		if (!ok) return;
		addAnnotation({
			id: newId(),
			label: label.trim(),
			notes: "",
			colour,
			shape: "rectangle",
			lineStyle: "solid",
			lineThickness: 2,
			geoJson: markerGeoJson(ranged),
			groupId: null,
			created: new Date().toISOString(),
			sliceFrom: ranged.sliceFrom,
			sliceTo: ranged.sliceTo,
		});
		setMarking(null);
	};

	return (
		<form
			className="depth-marker-form"
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<label className="depth-field">
				<span>Label</span>
				<input className="pn-field" type="text" value={label} maxLength={200} onChange={(event) => setLabel(event.target.value)} autoFocus />
			</label>
			<div className="depth-field-row">
				<label className="depth-field">
					<span>Slices from</span>
					<input className="pn-field pn-num" type="number" min={1} max={count} value={from} onChange={(event) => setFrom(Number(event.target.value))} />
				</label>
				<label className="depth-field">
					<span>to</span>
					<input className="pn-field pn-num" type="number" min={1} max={count} value={to} onChange={(event) => setTo(Number(event.target.value))} />
				</label>
			</div>
			{!isUsable(ranged) && <p className="pn-note warn">Too small - click corners further apart</p>}
			{!inVolume && <p className="pn-note warn">Slices go from 1 to {count}</p>}
			<div className="depth-form-buttons">
				<button type="button" className="pn-btn" onClick={() => setMarking(null)}>
					Cancel
				</button>
				<button type="submit" className="pn-btn pn-btn-primary" disabled={!ok}>
					Save
				</button>
			</div>
		</form>
	);
}

export default MarkerSection;
