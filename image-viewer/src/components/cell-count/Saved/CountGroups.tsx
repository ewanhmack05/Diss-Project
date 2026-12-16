import { useState } from "react";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useBox } from "../../realtime/useBox";
import MoreMenu from "../../panel/MoreMenu";
import CountSection from "../CountSection";
import BackBar from "./BackBar";
import type { CellCountGroup } from "../../../interfaces/CellCountGroup";
import { plural, useDeleteGroup, useSendGroup } from "./useCountGroups";
import "./SavedCountList.css";

interface CountGroupPageProps {
	group: CellCountGroup;
	onBack: () => void;
	onShow: () => void;
}

// One group's own page - its name, notes, and what can be done with all of it.
function CountGroupPage({ group, onBack, onShow }: CountGroupPageProps) {
	const { groups, updateGroup, mergeGroup } = useCellCountGroupContext();
	const { canEdit } = useCollectionContext();
	const { showDialog } = useDialogContext();
	const confirmDelete = useDeleteGroup();
	const send = useSendGroup();
	const [mergeInto, setMergeInto] = useState("");
	const others = groups.filter((g) => g.id !== group.id);
	const target = others.find((g) => g.id === mergeInto);
	// Someone else's change comes through, unless you're in the middle of yours.
	const { text: name, type: setName, typed: nameTyped, reset: resetName } = useBox(group.name);
	const { text: notes, type: setNotes, typed: notesTyped, reset: resetNotes } = useBox(group.notes);

	const saveName = () => {
		const tidy = name.trim();
		if (!nameTyped || !tidy || tidy === group.name) resetName();
		else updateGroup(group.id, { name: tidy }).catch(() => {}).finally(resetName);
	};

	const saveNotes = () => {
		if (!notesTyped || notes === group.notes) resetNotes();
		else updateGroup(group.id, { notes }).catch(() => {}).finally(resetNotes);
	};

	const confirmMerge = () => {
		if (!target) return;
		showDialog({
			title: `Merge ${group.name} into ${target.name}?`,
			message: `${group.count > 0 ? `Its ${plural(group.count)} move into ${target.name}, and ${group.name} goes.` : `${group.name} goes.`} Any notes are kept. You can put it back from History.`,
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

	return (
		<>
			<BackBar onBack={onBack}>
				{canEdit && <MoreMenu label={`More for ${group.name}`} items={[{ label: "Delete group", danger: true, onSelect: () => confirmDelete(group, onBack) }]} />}
			</BackBar>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection className="cc-form">
					{canEdit ? (
						<label className="cc-field">
							Group name
							<input
								className="pn-field"
								value={name}
								maxLength={64}
								onChange={(e) => setName(e.target.value)}
								onBlur={saveName}
								onKeyDown={(e) => {
									if (e.key === "Enter") e.currentTarget.blur();
								}}
							/>
						</label>
					) : (
						<h2 className="cc-title">{group.name}</h2>
					)}
					<div className="cc-row">
						<span className="pn-meta">{plural(group.count)}</span>
						<button type="button" className="pn-btn cc-small" disabled={group.count === 0} onClick={onShow}>
							Show in the list
						</button>
					</div>
				</CountSection>
				<CountSection title="Notes">
					{canEdit ? (
						<textarea
							className="pn-field cc-notes"
							aria-label="Group notes"
							rows={4}
							maxLength={10000}
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							onBlur={saveNotes}
						/>
					) : (
						<p className="cc-text">{group.notes || "No notes"}</p>
					)}
				</CountSection>
				{canEdit && others.length > 0 && (
					<CountSection title="Merge">
						<div className="cc-row">
							<select className="pn-field cc-grow" aria-label="Merge into" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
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
						<p className="pn-meta">History can undo this</p>
					</CountSection>
				)}
			</div>
			{send && (
				<div className="pn-foot cc-foot">
					<button
						type="button"
						className="pn-btn pn-btn-primary"
						disabled={group.count === 0}
						title={group.count === 0 ? "There's nothing in it to send" : undefined}
						onClick={() => send(group)}
					>
						Send
					</button>
				</div>
			)}
		</>
	);
}

// Naming a new group, at the top of the Saved list.
function NewGroupForm({ onDone }: { onDone: () => void }) {
	const { createGroup } = useCellCountGroupContext();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);

	const make = () => {
		const tidy = name.trim();
		if (!tidy || busy) return;
		setBusy(true);
		createGroup(tidy)
			.then(() => {
				setName("");
				onDone();
			})
			.catch(() => {})
			.finally(() => setBusy(false));
	};

	return (
		<form
			className="cc-strip"
			onSubmit={(e) => {
				e.preventDefault();
				make();
			}}
		>
			<input
				className="pn-field cc-grow"
				aria-label="New group name"
				placeholder="New group"
				value={name}
				maxLength={64}
				autoFocus
				onChange={(e) => setName(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape") onDone();
				}}
			/>
			<button type="submit" className="pn-btn pn-btn-primary" disabled={busy || !name.trim()}>
				Add
			</button>
		</form>
	);
}

export { CountGroupPage, NewGroupForm };
