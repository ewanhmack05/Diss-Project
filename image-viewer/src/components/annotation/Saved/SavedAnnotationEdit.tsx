import { useEffect, useRef, useState } from "react";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import type { Annotation } from "../../../interfaces/Annotation";
import { setAnnotationRenderProperties } from "../../open-layers/Styles";
import { throttle } from "../../realtime/realtime";
import { useSharedText } from "../../realtime/useSharedText";
import EditingWith from "../../realtime/EditingWith";
import { LABEL_MAX, NOTES_MAX } from "../../realtime/autosave";
import { newChangeSet } from "../bulk";
import { colourMenuItems } from "../annotationMenus";
import { useAnnotationMenu } from "../useAnnotationMenu";
import { useDrawContext } from "../../../context/DrawContext";
import { useToastContext } from "../../../context/ToastContext";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import ColourPicker from "../../colour-picker/ColourPicker";
import MoreMenu from "../../panel/MoreMenu";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import SliceRangeCard from "./SliceRangeCard";
import "./Saved.css";

interface SavedAnnotationEditProps {
	annotation: Annotation;
	onBack: () => void;
	// Closes the form and shows its timeline.
	onHistory: () => void;
}

// Colour goes out while you drag the custom picker so everyone else sees it
// change.
const COLOUR_MS = 200;

// Label and notes are shared live (see useSharedText), so two people can
// type in the same box at once. Everything saves as it changes - there's
// no Save button, because with several people in here "unsaved" would mean
// something different for each of them.
function SavedAnnotationEdit({ annotation, onBack, onHistory }: SavedAnnotationEditProps) {
	const { annotationsSource, storedText, updateAnnotation, deleteAnnotation } = useAnnotationStoreContext();
	const { setColour: setDrawColour } = useDrawContext();
	const { menuFor } = useAnnotationMenu();
	const { addToast } = useToastContext();
	const copyText = useCopyText();
	const [colour, setColour] = useState(annotation.colour);

	// Every save while the form's open is one change - one row in History,
	// from how it was when the form opened to how it was when it closed.
	const [changeSet] = useState(newChangeSet);
	// Read by the saves, which outlive any one render.
	const colourRef = useRef({ latest: annotation.colour, saved: annotation.colour });
	const updateRef = useRef(updateAnnotation);
	useEffect(() => {
		updateRef.current = updateAnnotation;
	});

	const { values, editors, fieldProps, edit, cancel } = useSharedText({
		docId: `annotation:${annotation.id}`,
		id: annotation.id,
		label: annotation.label,
		notes: annotation.notes ?? "",
		stored: storedText,
		save: (text, options) => {
			colourRef.current.saved = colourRef.current.latest;
			return updateRef.current(annotation.id, colourRef.current.latest, text, changeSet, options);
		},
	});

	const [saveColour] = useState(() =>
		throttle(() => {
			const { latest, saved } = colourRef.current;
			if (latest === saved) return;
			colourRef.current.saved = latest;
			void updateRef.current(annotation.id, latest, edit, changeSet);
		}, COLOUR_MS),
	);

	// Closing the form, however it happens, saves whatever's still waiting.
	useEffect(() => () => saveColour.flush(), [saveColour]);

	// Someone else changed the colour - follow it, unless it's just our own
	// save coming back round.
	useEffect(() => {
		if (annotation.colour === colourRef.current.saved) return;
		colourRef.current = { latest: annotation.colour, saved: annotation.colour };
		setColour(annotation.colour);
	}, [annotation.colour]);

	const handleColourChange = (next: string) => {
		setColour(next);
		colourRef.current.latest = next;
		const feature = annotationsSource.getFeatureById(annotation.id);
		if (feature) {
			feature.set("colour", next);
			setAnnotationRenderProperties(feature);
		}
		saveColour();
	};

	const handleDelete = () => {
		cancel();
		saveColour.cancel();
		deleteAnnotation(annotation.id);
		onBack();
	};

	// With the colour as it's showing, which may not be saved yet.
	const menu = menuFor({ ...annotation, colour }, { onHistory, formDelete: handleDelete });
	const footMenu = useRightClickMenu(`Options for ${annotation.label}`, menu);
	const colourMenu = useRightClickMenu(
		`Colour ${colour.toUpperCase()}`,
		colourMenuItems(
			colour,
			() => {
				setDrawColour(colour);
				addToast("Your next shape will be this colour", "success");
			},
			copyText,
		),
	);

	return (
		<>
			<div className="an-body">
				<button type="button" className="an-back" onClick={onBack}>
					<Icon svg={chevronLeftSvg} size={12} />
					Saved
				</button>
				<div className="pn-cols sv-cols">
					<section className="pn-col pn-sec">
						<label className="an-field">
							Label
							<input type="text" className="pn-field" maxLength={LABEL_MAX} {...fieldProps("label")} />
						</label>
						{!values.label.trim() && <p className="pn-note warn an-hint">Needs a label - keeping the last one.</p>}
						<label className="an-field">
							Notes
							<textarea className="pn-field" maxLength={NOTES_MAX} rows={3} placeholder="Optional" {...fieldProps("notes")} />
						</label>
					</section>

					<section className="pn-col pn-sec" onContextMenu={colourMenu.onContextMenu}>
						<h3 className="pn-sec-h">Colour</h3>
						<ColourPicker value={colour} onChange={handleColourChange} />
						{colourMenu.popup}
					</section>

					<SliceRangeCard annotation={annotation} changeSet={changeSet} />
				</div>
			</div>
			<div className="pn-foot sv-foot" onContextMenu={footMenu.onContextMenu}>
				<div className="sv-saving">
					<span className="pn-meta">Saves as you go</span>
					<EditingWith editors={editors} />
				</div>
				<button type="button" className="pn-btn pn-btn-primary" onClick={onBack}>
					Done
				</button>
				<MoreMenu label="More options for this annotation" items={menu} />
				{footMenu.popup}
			</div>
		</>
	);
}

export default SavedAnnotationEdit;
