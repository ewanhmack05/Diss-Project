import { useEffect, useState } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useAnnotationSelectContext, type SelectMode } from "../../../context/AnnotationSelectContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useLayersContext } from "../../../context/LayersContext";
import { UNGROUPED, isShown, shownInGroup } from "../../collections/map/layers";
import { useDialogContext } from "../../../context/DialogContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import type { Annotation } from "../../../interfaces/Annotation";
import { GroupLookup, GroupManager, GroupMembers, type ManagedGroup, type Member } from "../../panel/GroupManager";
import { lookupMatches, mostUsedColour } from "../../panel/grouping";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { groupHeadingItems, plural } from "../annotationMenus";
import { ShapeGlyph } from "../ShapeGlyph";
import { useAnnotationMenu } from "../useAnnotationMenu";
import GroupPage from "./GroupPage";
import Icon from "../../../icons/Icon";
import selectBoxSvg from "../../../icons/select-box.svg?raw";
import lassoSvg from "../../../icons/lasso.svg?raw";
import PickedActions from "./PickedActions";
import { useOnlyOnMap } from "./useOnlyOnMap";
import { usePickedMenu } from "./usePickedMenu";
import "./Select.css";

// How many of a group's annotations it lists, and how many a lookup offers.
const MEMBERS_SHOWN = 20;
const LOOKUP_SHOWN = 8;

const asMember = (a: Annotation): Member => ({ id: a.id, glyph: <ShapeGlyph shape={a.shape} colour={a.colour} />, name: a.label });

function AnnotationLookup({ groupId }: { groupId: string }) {
	const { annotations, updateMany } = useAnnotationStoreContext();
	const { foundMenu } = useAnnotationMenu();
	const [search, setSearch] = useState("");
	const results = lookupMatches(annotations, search, (a) => a.groupId === groupId, LOOKUP_SHOWN).map(asMember);
	return <GroupLookup search={search} onSearch={setSearch} results={results} onAdd={(id) => updateMany([id], { groupId })} menu={foundMenu} noun="annotation" />;
}

// How many are picked, with the same menu as the bar at the foot.
function PickedCount({ count }: { count: number }) {
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${count.toLocaleString()} picked`, usePickedMenu(false));
	return (
		<>
			<span className="sel-count pn-num" onContextMenu={onContextMenu}>
				{count.toLocaleString()} picked
			</span>
			{popup}
		</>
	);
}

const MODES: { mode: SelectMode; label: string; hint: string; icon: string }[] = [
	{ mode: "box", label: "Box", hint: "Drag a box round them", icon: selectBoxSvg },
	{ mode: "lasso", label: "Lasso", hint: "Draw round them", icon: lassoSvg },
];

// Picking many annotations on the map at once - by box, lasso, clicking them
// or a whole group - to recolour, group, send or delete together (see
// PickedActions). Editors only. Shift adds to what's picked, a click puts one
// in or takes it out, Esc clears.
function SelectTab() {
	const { setSelecting, mode, setMode, selectedIds, select, clear } = useAnnotationSelectContext();
	const { annotations } = useAnnotationStoreContext();
	const { groups, createGroup, updateGroup, deleteGroup } = useAnnotationGroupContext();
	const { hidden, toggle: toggleLayer } = useLayersContext();
	const { showDialog } = useDialogContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const { updateMany } = useAnnotationStoreContext();
	const { memberMenu } = useAnnotationMenu();
	const onlyOnMap = useOnlyOnMap();
	// A group's own page, in place of the tab.
	const [pageOf, setPageOf] = useState<string | null>(null);
	const { canEdit } = useCollectionContext();
	const { counting } = useCellCountDrawContext();

	// Clicks on the map are counting's while a count's going.
	const active = canEdit && !counting;
	useEffect(() => {
		setSelecting(active);
		return () => setSelecting(false);
	}, [active, setSelecting]);

	// Leaving the tab clears what's picked - see useClearPickedOnLeave. What's
	// hidden stays hidden: that's the On the map tab's, until you move collection.

	// Hidden things can't be picked, so anything hidden on the On the map tab
	// comes out of what's picked.
	useEffect(() => {
		const stillShown = [...selectedIds].filter((id) => {
			const annotation = annotations.find((a) => a.id === id);
			return !annotation || isShown(annotation, hidden);
		});
		if (stillShown.length !== selectedIds.size) select(stillShown, false);
		// Only when what's hidden changes - picking more is picking what's shown.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [hidden]);

	// The Annotations panel only offers this tab to editors, but you can lose
	// edit while on it - the session ending, or the host making you a viewer.
	if (!canEdit) return <p className="pn-empty">You can only look at this collection now.</p>;

	const pageGroup = groups.find((g) => g.id === pageOf);
	if (pageGroup) return <GroupPage group={pageGroup} editable onBack={() => setPageOf(null)} backLabel="Groups" />;

	const count = selectedIds.size;
	const visible = annotations.filter((a) => isShown(a, hidden));
	const shownIn = (groupId: string) => shownInGroup(annotations, groupId, hidden);
	const picked = [...selectedIds];
	const confirmDelete = (id: string, name: string, size: number) =>
		showDialog({
			title: `Delete ${name}?`,
			message: size > 0 ? `The ${plural(size)} in it stay - they just won't be in a group.` : "It's empty, so nothing else changes.",
			actions: [{ label: "Delete group", variant: "danger", onClick: () => deleteGroup(id).catch(() => {}) }, { label: "Cancel" }],
		});
	const managed: ManagedGroup[] = [...groups.map((g) => ({ id: g.id as string | null, name: g.name })), { id: null, name: "Ungrouped" }].map(
		({ id, name }) => {
			const members = annotations.filter((a) => (a.groupId ?? null) === id);
			const layerKey = id ?? UNGROUPED;
			const shown = !hidden.groups.has(layerKey);
			const shownHere = shownIn(layerKey);
			return {
				id,
				name,
				colour: mostUsedColour(members, (a) => a.colour),
				count: members.length,
				eye: { on: shown, onToggle: () => toggleLayer("groups", layerKey), label: shown ? `Hide ${name} on the map` : `Show ${name} on the map` },
				onAddPicked: id ? () => updateMany(picked, { groupId: id }) : undefined,
				menu: groupHeadingItems({
					onOpen: null,
					onPick: () => select(shownHere, false),
					shown: shownHere.length,
					only: onlyOnMap(id, name),
					onSend: id && messaging !== "off" ? () => sendToSomeone({ label: `Group: ${name}`, pick: { kind: "group", id } }) : null,
					nothingToSend: members.length === 0,
				}),
				onRename: id ? (next: string) => updateGroup(id, { name: next }) : undefined,
				onOpen: id ? () => setPageOf(id) : undefined,
				onDelete: id ? () => confirmDelete(id, name, members.length) : undefined,
				body: (
					<>
						<GroupMembers
							members={members.slice(0, MEMBERS_SHOWN).map(asMember)}
							more={Math.max(members.length - MEMBERS_SHOWN, 0)}
							onRemove={id ? (memberId) => updateMany([memberId], { groupId: null }) : undefined}
							menu={(memberId) => {
								const member = members.find((a) => a.id === memberId);
								return member ? memberMenu(member) : [];
							}}
							noun="annotation"
						/>
						{id && <AnnotationLookup groupId={id} />}
					</>
				),
			};
		},
	);

	return (
		<>
			<div className="an-body">
				<div className="pn-cols sel-cols">
					<section className="pn-col pn-sec">
						<h3 className="pn-sec-h">Pick by</h3>
						<div className="sel-tools" role="group" aria-label="Pick by">
							{MODES.map((m) => (
								<button
									key={m.mode}
									type="button"
									className={`pn-ib${mode === m.mode ? " on" : ""}`}
									aria-label={m.label}
									title={`${m.label} - ${m.hint}`}
									aria-pressed={mode === m.mode}
									onClick={() => setMode(m.mode)}
								>
									<Icon svg={m.icon} size={18} />
								</button>
							))}
						</div>
						<p className="pn-meta sel-hint">{counting ? "Stop counting to pick." : "Space or middle-drag to pan"}</p>
					</section>

					<section className="pn-col pn-sec">
						<div className="sel-line">
							{count > 0 ? <PickedCount count={count} /> : <span className="sel-count pn-num">Nothing picked</span>}
							<button
								type="button"
								className="pn-btn"
								disabled={visible.length === 0}
								onClick={() =>
									select(
										visible.map((a) => a.id),
										false,
									)
								}
							>
								All
							</button>
							<button type="button" className="pn-btn" disabled={count === 0} onClick={clear}>
								Clear
							</button>
						</div>
					</section>
				</div>
				<GroupManager groups={managed} picked={count} onCreate={(name) => createGroup(name, picked)} noun="group" />
			</div>
			{count > 0 && <PickedActions />}
		</>
	);
}

export default SelectTab;
