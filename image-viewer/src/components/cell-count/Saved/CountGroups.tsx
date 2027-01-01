import { useState } from "react";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useBox } from "../../realtime/useBox";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import CountSection from "../CountSection";
import { countGroupPageItems, countGroupTextItems } from "../countMenus";
import BackBar from "./BackBar";
import type { CellCountGroup } from "../../../interfaces/CellCountGroup";
import { plural, useDeleteGroup, useGroupMapItem, useMergeGroup, useSendGroup } from "./useCountGroups";
import { censorText } from "../../../textFilter";
import "./SavedCountList.css";

interface CountGroupPageProps {
	group: CellCountGroup;
	onBack: () => void;
	onShow: () => void;
}

// One group's own page - its name, notes, and what can be done with all of it.
function CountGroupPage({ group, onBack, onShow }: CountGroupPageProps) {
	const { groups, updateGroup } = useCellCountGroupContext();
	const { canEdit } = useCollectionContext();
	const confirmDelete = useDeleteGroup();
	const confirmMerge = useMergeGroup();
	const send = useSendGroup();
	const groupMapItem = useGroupMapItem();
	const copyText = useCopyText();
	const [mergeInto, setMergeInto] = useState("");
	const others = groups.filter((g) => g.id !== group.id);
	const target = others.find((g) => g.id === mergeInto);
	// Someone else's change comes through, unless you're in the middle of yours.
	const { text: name, type: setName, typed: nameTyped, reset: resetName, settled: nameSettled } = useBox(group.name);
	const { text: notes, type: setNotes, typed: notesTyped, reset: resetNotes, settled: notesSettled } = useBox(group.notes);

	const saveName = () => {
		const tidy = name.trim();
		if (!nameTyped || !tidy || tidy === group.name) resetName();
		else updateGroup(group.id, { name: tidy }).then(() => nameSettled(name), () => {});
	};

	const saveNotes = () => {
		if (!notesTyped || notes === group.notes) resetNotes();
		else updateGroup(group.id, { notes }).then(() => notesSettled(notes), () => {});
	};

	const menu = countGroupPageItems(groupMapItem(group.id, group.name, group.count === 0), canEdit ? () => confirmDelete(group, onBack) : null);
	const textMenu = useRightClickMenu(`Copy from ${group.name}`, countGroupTextItems(group, copyText));

	return (
		<>
			<BackBar onBack={onBack} name={group.name} menu={menu} />
			{textMenu.popup}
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
						<h2 className="cc-title" onContextMenu={textMenu.onContextMenu}>{censorText(group.name)}</h2>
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
						<p className="cc-text" onContextMenu={textMenu.onContextMenu}>
							{censorText(group.notes) || "No notes"}
						</p>
					)}
				</CountSection>
				{canEdit && others.length > 0 && (
					<CountSection title="Merge">
						<div className="cc-row">
							<select className="pn-field cc-grow" aria-label="Merge into" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
								<option value="">Into…</option>
								{others.map((g) => (
									<option key={g.id} value={g.id}>
										{censorText(g.name)}
									</option>
								))}
							</select>
							<button type="button" className="pn-btn" disabled={!target} onClick={() => target && confirmMerge(group, target, onBack)}>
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
