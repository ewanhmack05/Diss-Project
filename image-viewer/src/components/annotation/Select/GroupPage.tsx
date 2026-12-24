import { useCallback, useEffect, useRef, useState } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { UNDO_DELETE_MS, useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useLayersContext } from "../../../context/LayersContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import { useToolbarContext } from "../../../context/ToolbarContext";
import { useToastContext } from "../../../context/ToastContext";
import type { AnnotationGroup } from "../../../interfaces/AnnotationGroup";
import ColourPicker from "../../colour-picker/ColourPicker";
import { debounce } from "../../realtime/realtime";
import { useBox } from "../../realtime/useBox";
import { TEXT_SAVE_MS } from "../../realtime/autosave";
import { newChangeSet } from "../bulk";
import { DefaultColour } from "../Tools";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import { shownInGroup } from "../../collections/map/layers";
import MoreMenu from "../../panel/MoreMenu";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { groupPageItems, plural } from "../annotationMenus";
import { useOnlyOnMap } from "./useOnlyOnMap";
import "./Select.css";

// Group notes save once you pause, like an annotation's.
const NOTES_MAX = 10_000;

interface GroupPageProps {
	group: AnnotationGroup;
	editable: boolean;
	onBack: () => void;
	// Where Back goes - the On the map tab unless said otherwise.
	backLabel?: string;
}

// One group - its name and notes, and everything in it at once: recolour,
// pick on the map, send, delete, or merge it into another group. Viewers see
// the name, notes and how many are in it, and can send it. Opened from the
// group's chip on the Collections panel's On the map tab, or a group in the
// Saved list.
function GroupPage({ group, editable, onBack, backLabel = "On the map" }: GroupPageProps) {
	const { groups, updateGroup, mergeGroup, deleteGroup } = useAnnotationGroupContext();
	const { annotations, updateMany, deleteMany } = useAnnotationStoreContext();
	const { select } = useAnnotationSelectContext();
	const { hidden } = useLayersContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const { showDialog } = useDialogContext();
	const { addToast } = useToastContext();
	const members = annotations.filter((a) => a.groupId === group.id).map((a) => a.id);
	// The ones on the map - hidden ones can't be picked.
	const shownMembers = shownInGroup(annotations, group.id, hidden);
	// Picking happens on the Annotations panel's Groups tab, so that's where
	// this goes, with them picked.
	const pickOnMap = () => {
		select(shownMembers, false);
		raiseTool("annotations");
		setPanelTab("annotations", "select");
	};
	// The most used colour in it, to start the picker on.
	const [colour, setColour] = useState(() => {
		const counts = new Map<string, number>();
		for (const a of annotations) if (a.groupId === group.id) counts.set(a.colour, (counts.get(a.colour) ?? 0) + 1);
		return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DefaultColour;
	});
	const [mergeInto, setMergeInto] = useState("");

	// Someone else changing them shows here, unless you're typing in that box.
	const { text: name, type: setName, typed: nameTyped, reset: resetName } = useBox(group.name);
	const cancelRef = useRef(() => {});
	const { text: notes, type: setNotes, reset: resetNotes } = useBox(
		group.notes,
		useCallback(() => cancelRef.current(), []),
	);
	// Back to following the saved notes, once you've left the box and it's in.
	const notesFocusedRef = useRef(false);
	const savingRef = useRef(0);
	const settleNotes = useCallback(() => {
		if (!notesFocusedRef.current && savingRef.current === 0) resetNotes();
	}, [resetNotes]);

	// Renaming and every notes save while the page is open are one change -
	// see SavedAnnotationEdit. Merging and deleting are changes of their own.
	const [changeSet] = useState(newChangeSet);
	const updateRef = useRef(updateGroup);
	useEffect(() => {
		updateRef.current = updateGroup;
	});
	const [saveNotes] = useState(() =>
		debounce((id: string, text: string) => {
			savingRef.current++;
			updateRef
				.current(id, { notes: text }, changeSet)
				.catch(() => {})
				.finally(() => {
					savingRef.current--;
					settleNotes();
				});
		}, TEXT_SAVE_MS),
	);
	useEffect(() => {
		cancelRef.current = saveNotes.cancel;
	}, [saveNotes]);
	// Leaving the page doesn't lose the last few keys.
	useEffect(() => () => saveNotes.flush(), [saveNotes]);

	const saveName = () => {
		const trimmed = name.trim();
		if (!nameTyped || !trimmed || trimmed === group.name) resetName();
		else updateGroup(group.id, { name: trimmed }, changeSet).catch(() => {}).finally(resetName);
	};

	const others = groups.filter((g) => g.id !== group.id);
	const target = others.find((g) => g.id === mergeInto);

	const confirmMerge = () => {
		if (!target) return;
		showDialog({
			title: `Merge ${group.name} into ${target.name}?`,
			message: `${members.length > 0 ? `Its ${plural(members.length)} move into ${target.name}, and` : "It"} ${group.name} is deleted. Any notes are kept, added to ${target.name}'s.`,
			actions: [
				{
					label: "Merge",
					variant: "accent",
					onClick: () =>
						mergeGroup(group.id, target.id)
							.then(onBack)
							.catch(() => {}),
				},
				{ label: "Cancel" },
			],
		});
	};

	const confirmDeleteAnnotations = () =>
		showDialog({
			title: `Delete the ${plural(members.length)} in ${group.name}?`,
			message: "They'll be gone for everyone in this collection - the group stays, empty. You'll have a few seconds to undo it.",
			actions: [
				{
					label: "Delete",
					variant: "danger",
					onClick: () => {
						const count = members.length;
						const undo = deleteMany(members);
						if (!undo) return;
						addToast(`Deleted ${plural(count)}`, "success", {
							actions: [{ label: "Undo", primary: true, onClick: undo }],
							duration: UNDO_DELETE_MS - 500,
						});
					},
				},
				{ label: "Cancel" },
			],
		});

	const confirmDeleteGroup = () =>
		showDialog({
			title: `Delete ${group.name}?`,
			message:
				members.length > 0 ? `The ${plural(members.length)} in it stay - they just won't be in a group.` : "It's empty, so nothing else changes.",
			actions: [
				{
					label: "Delete group",
					variant: "danger",
					onClick: () =>
						deleteGroup(group.id)
							.then(onBack)
							.catch(() => {}),
				},
				{ label: "Cancel" },
			],
		});

	const onlyOnMap = useOnlyOnMap();
	const copyText = useCopyText();
	const menu = groupPageItems({
		editable,
		only: onlyOnMap(group.id, group.name),
		count: members.length,
		onDeleteAnnotations: confirmDeleteAnnotations,
		onDeleteGroup: confirmDeleteGroup,
	});
	const headMenu = useRightClickMenu(`Options for ${group.name}`, menu);
	const notesMenu = useRightClickMenu(
		`Notes for ${group.name}`,
		group.notes ? [{ label: "Copy notes", onSelect: () => copyText(group.notes, "the notes") }] : undefined,
	);

	return (
		<div className="sel-page">
			<button type="button" className="an-back" onClick={onBack}>
				<Icon svg={chevronLeftSvg} size={12} />
				{backLabel}
			</button>

			<section className="pn-sec" onContextMenu={headMenu.onContextMenu}>
				{headMenu.popup}
				<div className="sel-line">
					{editable ? (
						<input
							className="pn-field sel-page-name"
							aria-label="Group name"
							value={name}
							maxLength={64}
							onChange={(e) => setName(e.target.value)}
							onBlur={saveName}
							onKeyDown={(e) => {
								if (e.key === "Enter") e.currentTarget.blur();
								if (e.key === "Escape") {
									setName(group.name);
									e.currentTarget.blur();
								}
							}}
						/>
					) : (
						<h2 className="sel-page-title">{group.name}</h2>
					)}
					{menu.length > 0 && <MoreMenu label={`More options for ${group.name}`} items={menu} />}
				</div>
				<div className="sel-line sel-page-count">
					<span className="sel-count pn-num">{plural(members.length)}</span>
					{editable && (
						<button
							type="button"
							className="pn-btn"
							disabled={shownMembers.length === 0}
							title={members.length > 0 && shownMembers.length === 0 ? "They're all hidden on the map" : "Pick them on the Groups tab"}
							onClick={pickOnMap}
						>
							Select on map
						</button>
					)}
					{messaging !== "off" && (
						<button
							type="button"
							className="pn-btn"
							disabled={members.length === 0}
							title={members.length === 0 ? "There's nothing in it to send" : `Send ${group.name} to someone`}
							onClick={() => sendToSomeone({ label: `Group: ${group.name}`, pick: { kind: "group", id: group.id } })}
						>
							Send
						</button>
					)}
				</div>
			</section>

			<section className="pn-sec">
				<h3 className="pn-sec-h">Notes</h3>
				{editable ? (
					<textarea
						className="pn-field sel-notes"
						aria-label="Group notes"
						placeholder="What's this group for?"
						value={notes}
						maxLength={NOTES_MAX}
						rows={4}
						onFocus={() => {
							notesFocusedRef.current = true;
						}}
						onBlur={() => {
							notesFocusedRef.current = false;
							saveNotes.flush();
							settleNotes();
						}}
						onChange={(e) => {
							setNotes(e.target.value);
							saveNotes(group.id, e.target.value);
						}}
					/>
				) : (
					<>
						<p className="pn-note" onContextMenu={notesMenu.onContextMenu}>
							{group.notes || "No notes."}
						</p>
						{notesMenu.popup}
					</>
				)}
			</section>

			{editable && (
				<section className="pn-sec">
					<h3 className="pn-sec-h">Colour</h3>
					<ColourPicker value={colour} onChange={setColour} />
					<button type="button" className="pn-btn sel-wide" disabled={members.length === 0} onClick={() => updateMany(members, { colour })}>
						Recolour {plural(members.length)}
					</button>
				</section>
			)}

			{editable && others.length > 0 && (
				<section className="pn-sec">
					<h3 className="pn-sec-h">Merge</h3>
					<div className="sel-line">
						<select className="pn-field" aria-label="Merge into" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
							<option value="">Into…</option>
							{others.map((g) => (
								<option key={g.id} value={g.id}>
									{g.name}
								</option>
							))}
						</select>
						<button type="button" className="pn-btn" disabled={!target} onClick={confirmMerge}>
							Merge
						</button>
					</div>
				</section>
			)}
		</div>
	);
}

export default GroupPage;
