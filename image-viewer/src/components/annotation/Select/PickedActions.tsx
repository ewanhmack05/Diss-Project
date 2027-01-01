import { useState } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import ColourPicker from "../../colour-picker/ColourPicker";
import MoreMenu from "../../panel/MoreMenu";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { DefaultColour } from "../Tools";
import { plural } from "../annotationMenus";
import { usePickedMenu } from "./usePickedMenu";
import { censorText } from "../../../textFilter";
import "./Select.css";

// What can be done to the picked annotations all at once - recolour, group,
// send or delete. The foot of the Groups tab and the Saved list. clears gives
// its menu Clear picks - the Groups tab has a button for it.
function PickedActions({ clears = false }: { clears?: boolean }) {
	const { selectedIds } = useAnnotationSelectContext();
	const { annotations, updateMany } = useAnnotationStoreContext();
	const { groups, createGroup } = useAnnotationGroupContext();
	const [open, setOpen] = useState<"group" | "colour" | null>(null);
	const [colour, setColour] = useState(DefaultColour);
	const [newName, setNewName] = useState("");
	const [addTo, setAddTo] = useState("");
	const [busy, setBusy] = useState(false);

	const ids = [...selectedIds];
	const menu = usePickedMenu(clears);
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${ids.length.toLocaleString()} picked`, menu);
	// The group picked to add to, if it's still there.
	const target = groups.find((g) => g.id === addTo);
	const adding = target ? ids.filter((id) => annotations.find((a) => a.id === id)?.groupId !== target.id).length : 0;

	const newGroup = () => {
		if (!newName.trim() || busy) return;
		setBusy(true);
		createGroup(newName.trim(), ids)
			.then(() => setNewName(""))
			.catch(() => {})
			.finally(() => setBusy(false));
	};

	const flip = (next: "group" | "colour") => setOpen((current) => (current === next ? null : next));

	return (
		<>
			{open === "colour" && (
				<section className="pn-sec sel-picked-sec">
					<h3 className="pn-sec-h">Recolour</h3>
					<ColourPicker value={colour} onChange={setColour} />
					<button type="button" className="pn-btn pn-btn-primary sel-wide" onClick={() => updateMany(ids, { colour })}>
						Recolour {plural(ids.length)}
					</button>
				</section>
			)}
			{open === "group" && (
				<section className="pn-sec sel-picked-sec">
					<h3 className="pn-sec-h">Group</h3>
					<form
						className="sel-line"
						onSubmit={(e) => {
							e.preventDefault();
							newGroup();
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
							className="sel-line"
							onSubmit={(e) => {
								e.preventDefault();
								if (target && adding > 0) updateMany(ids, { groupId: target.id });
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
							<button type="submit" className="pn-btn" disabled={!target || adding === 0}>
								{target && adding > 0 ? `Add ${adding}` : "Add"}
							</button>
						</form>
					)}
				</section>
			)}
			<div className="pn-foot sel-picked" onContextMenu={onContextMenu}>
				<span className="sel-picked-count pn-num">{ids.length.toLocaleString()} picked</span>
				<button type="button" className="pn-btn" aria-pressed={open === "group"} onClick={() => flip("group")}>
					Group
				</button>
				<button type="button" className="pn-btn" aria-pressed={open === "colour"} onClick={() => flip("colour")}>
					Recolour
				</button>
				<MoreMenu label="More for the picked annotations" items={menu} />
				{popup}
			</div>
		</>
	);
}

export default PickedActions;
