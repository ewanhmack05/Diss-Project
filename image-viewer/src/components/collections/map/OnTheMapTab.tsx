import { useState, type KeyboardEvent } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useAuthContext } from "../../../context/AuthContext";
import { useCollectionContext, type Collection } from "../../../context/CollectionContext";
import { useLayersContext } from "../../../context/LayersContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import GroupPage from "../../annotation/Select/GroupPage";
import { usePickOnMap } from "../../annotation/Select/usePickOnMap";
import { staged } from "../../messages/attachable";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import type { MenuItem } from "../../panel/menuItems";
import { groupChipItems, hereItems, personChipItems } from "../collectionMenus";
import { useSendCollection } from "../useSendCollection";
import { groupsIn, peopleIn, reasons, shownInGroup, toggledOnly, type Chip, type Hidden, type Person } from "./layers";
import { useMapTally } from "./useMapTally";
import { censorText } from "../../../textFilter";
import "./OnTheMap.css";

type Row = keyof Hidden;

// A row shows this many, then "+N more".
const ROW_LIMIT = 12;

const plural = (n: number) => `${n} ${n === 1 ? "annotation" : "annotations"}`;

interface ChipButtonProps {
	chip: Chip;
	on: boolean;
	// Worked out when it's opened, as finding what can be picked goes through
	// every annotation.
	menu: () => MenuItem[];
	onToggle: () => void;
	onOnly: () => void;
}

function ChipButton({ chip, on, menu, onToggle, onOnly }: ChipButtonProps) {
	const name = censorText(chip.name);
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${name}`, menu);
	return (
		<>
			<button
				type="button"
				className="pn-chip co-chip"
				aria-pressed={on}
				aria-label={`${name}, ${plural(chip.count)}`}
				title={`${on ? "Click to hide" : "Click to show"} · double-click for only this one`}
				onClick={onToggle}
				// Two clicks have just toggled it and back, so this starts from
				// where it was.
				onDoubleClick={onOnly}
				onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
					if (event.key === "Enter" && event.shiftKey) {
						event.preventDefault();
						onOnly();
					}
				}}
				onContextMenu={onContextMenu}
			>
				<span className="co-chip-name">{name}</span>
				<span className="co-chip-count pn-num">{chip.count}</span>
			</button>
			{popup}
		</>
	);
}

// What's on the map from the collection you're in, and why the rest isn't:
// a chip per person and per group, on or off. See docs/layers.md.
function OnTheMapTab({
	onSwitch,
	onExport,
	onImport,
}: {
	onSwitch: () => void;
	onExport: (collection: Collection) => void;
	onImport: (collection: Collection) => void;
}) {
	const { active, personalCollectionId, canEdit, leaveSession } = useCollectionContext();
	const { annotations, mapFilter, clearSaved } = useAnnotationStoreContext();
	const { groups } = useAnnotationGroupContext();
	const { user } = useAuthContext();
	const { hidden, toggle, setRow, showAll } = useLayersContext();
	const { status: messaging, messageUser, sendToSomeone } = useMessagingContext();
	const sendCollection = useSendCollection();
	const pickOnMap = usePickOnMap();
	const [expanded, setExpanded] = useState<Record<Row, boolean>>({ people: false, groups: false });
	// A group's own page, in place of the tab, while it's open.
	const [openGroupId, setOpenGroupId] = useState<string | null>(null);

	const counts = useMapTally();
	const mine = active?.collectionId === personalCollectionId;
	const title = !active ? "" : mine ? "Your own" : censorText(active.kind === "session" ? `Session: ${active.collectionName}` : active.collectionName);
	const headMenu = useRightClickMenu(
		`Options for ${title}`,
		active
			? hereItems({
					canEdit,
					onBack: mine ? null : leaveSession,
					onExport: () => onExport(active),
					onSend: sendCollection && (() => sendCollection(active)),
					onImport: () => onImport(active),
				})
			: undefined,
	);

	if (!active) return null;

	// Gone if someone else deletes or merges it - back to the chips then.
	const openGroup = groups.find((g) => g.id === openGroupId);
	if (openGroup) {
		return (
			<div className="co-body">
				<GroupPage key={openGroup.id} group={openGroup} editable={canEdit} onBack={() => setOpenGroupId(null)} />
			</div>
		);
	}

	const rows: { people: Person[]; groups: Chip[] } = { people: peopleIn(annotations, user.id), groups: groupsIn(annotations, groups) };
	const why = reasons(counts);
	// Something's narrowing what's drawn - the chips, or the open Saved list.
	const anyOff = hidden.people.size > 0 || hidden.groups.size > 0 || mapFilter !== null;
	const everything = () => {
		showAll();
		if (mapFilter) clearSaved();
	};

	// From the row as it is when it's applied - two clicks then a double-click
	// arrive faster than renders. What's hidden comes out of what's picked on
	// the Groups tab, which watches for it.
	const only = (row: Row, key: string) => setRow(row, (current) => toggledOnly(rows[row], current, key));

	const chipMenu = (row: Row, key: string) => ({
		row: rows[row],
		hidden: hidden[row],
		onOnly: () => only(row, key),
		onShowAll: () => setRow(row, new Set()),
	});
	const personMenu = (person: Person) => personChipItems(person, chipMenu("people", person.key), messaging === "off" ? null : messageUser);
	const groupMenu = (chip: Chip) => {
		const shown = shownInGroup(annotations, chip.key, hidden);
		return groupChipItems(chip, {
			...chipMenu("groups", chip.key),
			canEdit,
			shown: shown.length,
			onOpen: () => setOpenGroupId(chip.key),
			onPick: () => pickOnMap(shown),
			onSend: messaging === "off" ? null : () => sendToSomeone(staged.annotationGroup({ id: chip.key, name: chip.name })),
		});
	};

	const chipRow = <T extends Chip>(row: Row, chips: T[], menuFor: (chip: T) => MenuItem[], heading: string, empty: string, hint?: string) => {
		const shown = expanded[row] ? chips : chips.slice(0, ROW_LIMIT);
		return (
			<section className="pn-col pn-sec" aria-label={heading}>
				<h3 className="pn-sec-h">
					{heading} <span className="pn-count">{chips.length}</span>
				</h3>
				{hint && chips.length > 0 && <p className="pn-meta co-map-hint">{hint}</p>}
				{chips.length === 0 ? (
					<p className="pn-meta co-map-empty">{empty}</p>
				) : (
					<div className="co-chips">
						{shown.map((chip) => (
							<ChipButton
								key={chip.key}
								chip={chip}
								on={!hidden[row].has(chip.key)}
								menu={() => menuFor(chip)}
								onToggle={() => toggle(row, chip.key)}
								onOnly={() => only(row, chip.key)}
							/>
						))}
						{chips.length > ROW_LIMIT && (
							<button type="button" className="pn-chip co-chip-more" onClick={() => setExpanded((current) => ({ ...current, [row]: !current[row] }))}>
								{expanded[row] ? "Fewer" : `+${chips.length - ROW_LIMIT} more`}
							</button>
						)}
					</div>
				)}
			</section>
		);
	};

	return (
		<>
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec co-map-head" aria-label="Where you are" onContextMenu={headMenu.onContextMenu}>
					{headMenu.popup}
					<div className="co-map-top">
						<strong className="co-map-title" title={title}>
							{title}
						</strong>
						<button type="button" className="pn-btn" onClick={onSwitch}>
							Switch
						</button>
					</div>
					<p className="pn-meta">{canEdit ? "New annotations save here" : "View only"}</p>
					<div className="co-bar" role="meter" aria-label="On the map" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.shown}>
						<span className="co-bar-fill" style={{ width: counts.total === 0 ? "0%" : `${(counts.shown / counts.total) * 100}%` }} />
					</div>
					<div className="co-map-count">
						<span className="pn-meta co-map-tally" title={why.length > 1 ? `Off the map: ${why.join(", ")}` : undefined} aria-live="polite">
							{counts.total === 0
								? "Nothing drawn here yet"
								: counts.shown === counts.total
									? `All ${counts.total} shown`
									: `${counts.shown} of ${counts.total} shown · ${why[0]}`}
						</span>
						{anyOff && (
							<button type="button" className="co-link" onClick={everything}>
								Show all
							</button>
						)}
					</div>
					{counts.bySaved > 0 && <p className="pn-note warn">Narrowed by the Saved list's filters.</p>}
				</section>

				{chipRow("people", rows.people, personMenu, "People", "Nobody's drawn here yet.")}
				{chipRow(
					"groups",
					rows.groups,
					groupMenu,
					"Groups",
					canEdit ? "No groups yet - make one on the Annotations panel's Groups tab." : "No groups yet.",
					groups.length > 0 ? "Right-click to open a group." : canEdit ? "Make groups on the Annotations panel's Groups tab." : undefined,
				)}
			</div>
		</>
	);
}

export default OnTheMapTab;
