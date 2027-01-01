import { useState } from "react";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import type { CellCount } from "../../../interfaces/CellCount";
import MoreMenu from "../../panel/MoreMenu";
import { pickedGroupItems } from "../../panel/menuItems";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { censorText } from "../../../textFilter";

// The foot of the Groups tab and the Saved list once counts are picked - put
// them in a new group or one that's there, or take them out. clears gives its
// menu Clear picks - the Groups tab has a button for it.
function CountPickedActions({ picked, onClear, clears = false }: { picked: CellCount[]; onClear: () => void; clears?: boolean }) {
	const { groups, createGroup, moveToGroup } = useCellCountGroupContext();
	const [open, setOpen] = useState(false);
	const [newName, setNewName] = useState("");
	const [addTo, setAddTo] = useState("");
	const [busy, setBusy] = useState(false);

	const ids = picked.map((c) => c.id);
	const inAGroup = picked.filter((c) => c.groupId).length;
	const target = groups.find((g) => g.id === addTo);
	const adding = target ? picked.filter((c) => c.groupId !== target.id).length : 0;

	const run = (work: Promise<unknown>) => {
		setBusy(true);
		work
			.then(onClear)
			.catch(() => {})
			.finally(() => setBusy(false));
	};

	const menu = pickedGroupItems({ count: ids.length, inAGroup, onUngroup: () => run(moveToGroup(ids, null)), onClear: clears ? onClear : null });
	const { onContextMenu, popup } = useRightClickMenu(`Options for the ${ids.length.toLocaleString()} picked`, menu);

	return (
		<>
			{open && (
				<section className="pn-sec cc-picked-sec">
					<h3 className="pn-sec-h">Group</h3>
					<form
						className="cc-line"
						onSubmit={(e) => {
							e.preventDefault();
							if (newName.trim() && !busy) run(createGroup(newName.trim(), ids).then(() => setNewName("")));
						}}
					>
						<input
							className="pn-field"
							aria-label="New group name"
							placeholder="New group"
							value={newName}
							maxLength={64}
							onChange={(e) => setNewName(e.target.value)}
						/>
						<button type="submit" className="pn-btn pn-btn-primary" disabled={busy || !newName.trim()}>
							Group {ids.length}
						</button>
					</form>
					{groups.length > 0 && (
						<form
							className="cc-line"
							onSubmit={(e) => {
								e.preventDefault();
								if (target && adding > 0 && !busy) run(moveToGroup(ids, target.id));
							}}
						>
							<select className="pn-field" aria-label="Add to a group" value={target ? addTo : ""} onChange={(e) => setAddTo(e.target.value)}>
								<option value="">Add to a group…</option>
								{groups.map((group) => (
									<option key={group.id} value={group.id}>
										{censorText(group.name)}
									</option>
								))}
							</select>
							<button type="submit" className="pn-btn" disabled={busy || !target || adding === 0}>
								{target && adding > 0 ? `Add ${adding}` : "Add"}
							</button>
						</form>
					)}
				</section>
			)}
			<div className="pn-foot cc-picked" onContextMenu={onContextMenu}>
				<span className="cc-picked-count pn-num">{ids.length.toLocaleString()} picked</span>
				<button type="button" className="pn-btn" aria-pressed={open} onClick={() => setOpen((current) => !current)}>
					Group
				</button>
				{menu.length > 0 && <MoreMenu label="More for the picked counts" items={menu} />}
				{popup}
			</div>
		</>
	);
}

export default CountPickedActions;
