import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import type { CellCount } from "../../../interfaces/CellCount";
import { countSummary } from "../CellCountDots";
import { toggleViewedCellCountId } from "../CellCountView";
import CellCountColourSwatch from "../CellCountColourSwatch";
import CountedBy, { ColourCounts } from "../CountedBy";
import SavedCountEdit from "./SavedCountEdit";
import ItemHistory from "../../collections/history/ItemHistory";
import { countSliceText } from "../../depth/markers";
import { formatLongDate, formatShortDate } from "../../saved/savedDates";
import { NO_FILTERS, NO_GROUP, type SavedFilters } from "../../saved/filters";
import SavedFilterMenu from "../../saved/SavedFilterMenu";
import { useSavedFacets } from "../../saved/useSavedFacets";
import { savedBy } from "../../saved/savedBy";
import { useAuthContext } from "../../../context/AuthContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import { CountGroupPage, NewGroupForm } from "./CountGroups";
import { useDeleteGroup, useSendGroup } from "./useCountGroups";
import { countMeta, currentPicks, mainColour, savedGroups } from "./savedGroups";
import { GroupedList, ListDetails, ListRow, SplitDetails, type ListGroup, type OpenGroups } from "../../panel/GroupedList";
import { mostUsedColour } from "../../panel/grouping";
import type { MenuItem } from "../../panel/MoreMenu";
import MoreMenu from "../../panel/MoreMenu";
import { groupMenuItems } from "../../panel/menuItems";
import { PanelActions } from "../../panel/PanelContext";
import type { ListTotal } from "../../saved/useSavedTotal";
import CountGroupRows from "./CountGroupRows";
import useGroupCounts from "./useGroupCounts";
import CountPickedActions from "./CountPickedActions";
import type { CountPicks } from "./useCountPicks";
import "./SavedCountList.css";

interface SavedCountRowProps {
	cellCount: CellCount;
	open: boolean;
	onToggle: () => void;
	onHistory: () => void;
	picked?: boolean;
	onPick?: () => void;
}

function SavedCountRow({ cellCount, open, onToggle, onHistory, picked, onPick }: SavedCountRowProps) {
	const { viewedCellCountId, setSelectedCellCountId, setViewedCellCountId, deleteCellCount } = useCellCountStoreContext();
	const { canEdit } = useCollectionContext();
	const { user } = useAuthContext();
	const { groups, createGroup, moveToGroup } = useCellCountGroupContext();
	const { showDialog } = useDialogContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const groupName = groups.find((g) => g.id === cellCount.groupId)?.name;
	const by = savedBy(cellCount, user.id);
	// From the summary the list sends - the dots themselves only load for
	// View on map. Memoised for a count you've just saved, which is worked
	// out from its dots.
	const { colourCounts, placedByCounts, dots } = cellCount;
	const { colours, people } = useMemo(() => countSummary({ colourCounts, placedByCounts, dots }), [colourCounts, placedByCounts, dots]);
	const isViewing = viewedCellCountId === cellCount.id;
	// Nothing to draw without dots or a location.
	const canView = cellCount.withAnnotation && cellCount.locationX !== null && cellCount.locationY !== null;
	const noView = "Nothing to show - no dots or location were recorded";
	const toggleView = () => setViewedCellCountId(toggleViewedCellCountId(viewedCellCountId, cellCount.id));
	const send =
		messaging === "off"
			? null
			: () =>
					sendToSomeone({
						label: cellCount.label || "this cell count",
						pick: { kind: "cellCount", id: cellCount.id },
					});
	const edit = () => setSelectedCellCountId(cellCount.id);
	const slice = countSliceText(cellCount);
	const confirmDelete = () =>
		showDialog({
			title: `Delete ${cellCount.label}?`,
			message: "It'll be gone for everyone in this collection. It can be put back from the collection's history.",
			actions: [{ label: "Delete", variant: "danger", onClick: () => deleteCellCount(cellCount.id) }, { label: "Cancel" }],
		});

	const facts: [string, ReactNode][] = [
		["Colours", colours.length > 0 ? <ColourCounts key="colours" colours={colours} /> : "Tally only, no dots"],
		["Region", cellCount.withRoi ? "Region of interest box" : "None"],
	];
	if (people.length > 0) facts.push(["Counted by", <CountedBy key="people" people={people} />]);
	if (slice) facts.push(["Counted on", slice]);
	if (canEdit && groups.length > 0) {
		facts.push([
			"Group",
			<select
				key="group"
				className="pn-field cc-group-pick"
				aria-label="Move to a group"
				value={cellCount.groupId ?? ""}
				onChange={(e) => moveToGroup([cellCount.id], e.target.value || null).catch(() => {})}
			>
				<option value="">No group</option>
				{groups.map((group) => (
					<option key={group.id} value={group.id}>
						{group.name}
					</option>
				))}
			</select>,
		]);
	} else if (groupName) {
		facts.push(["Group", groupName]);
	}
	if (cellCount.notes) facts.push(["Notes", cellCount.notes]);
	if (by) facts.push(["Saved by", by]);
	facts.push(["Saved", formatLongDate(cellCount.created)]);

	const menu: MenuItem[] = [
		{ label: "Edit", disabled: !canEdit, onSelect: edit },
		...(canEdit
			? groupMenuItems({
					groups,
					groupId: cellCount.groupId,
					onMove: (groupId) => void moveToGroup([cellCount.id], groupId).catch(() => {}),
					onNew: (newName) => void createGroup(newName, [cellCount.id]).catch(() => {}),
				})
			: []),
		{ label: "History", onSelect: onHistory },
		...(send ? [{ label: "Send", onSelect: send }] : []),
		...(canEdit ? [{ label: "Delete", danger: true, onSelect: confirmDelete }] : []),
	];

	return (
		<ListRow
			glyph={<CellCountColourSwatch breakdown={colours} className="cc-swatch" />}
			name={cellCount.label}
			meta={countMeta({
				count: cellCount.count,
				withRoi: cellCount.withRoi,
				people: people.length,
				tallyOnly: colours.length === 0,
				slice,
				by,
				date: formatShortDate(cellCount.created),
			})}
			open={open}
			onOpen={onToggle}
			picked={picked}
			onPick={onPick}
			eye={{
				on: isViewing,
				onToggle: toggleView,
				label: isViewing ? `Hide ${cellCount.label} from the map` : `View ${cellCount.label} on the map`,
				disabledReason: canView ? undefined : noView,
			}}
			menu={menu}
		>
			<ListDetails
				facts={facts}
				actions={
					<>
						<button type="button" className="pn-btn" disabled={!canView} title={canView ? undefined : noView} onClick={toggleView}>
							{isViewing ? "Hide from map" : "View on map"}
						</button>
						<button type="button" className="pn-btn" onClick={onHistory}>
							History
						</button>
						{send && (
							<button type="button" className="pn-btn" onClick={send}>
								Send
							</button>
						)}
						<button type="button" className="pn-btn pn-btn-primary" disabled={!canEdit} onClick={edit}>
							Edit
						</button>
					</>
				}
			/>
		</ListRow>
	);
}

// onTotal hears how many the list is showing, for the tab's label - null
// while it's loading, and once it's closed. picks gives each row a pick box,
// for the Groups tab - editors only.
function SavedCountList({ onTotal, picks }: { onTotal?: (total: ListTotal | null) => void; picks?: CountPicks }) {
	const {
		cellCounts,
		status,
		revision,
		wasDeleted,
		baseUrl,
		selectedCellCountId,
		setSelectedCellCountId,
		seenTotal,
		total: collectionTotal,
	} = useCellCountStoreContext();
	const { canEdit, collectionId } = useCollectionContext();
	const { user } = useAuthContext();
	const { groups } = useCellCountGroupContext();
	const confirmDelete = useDeleteGroup();
	const sendGroup = useSendGroup();
	// A group's own page, in place of the list.
	const [openGroupId, setOpenGroupId] = useState<string | null>(null);
	const openGroup = groups.find((g) => g.id === openGroupId);
	// Naming a new group, at the top of the list.
	const [adding, setAdding] = useState(false);
	// Kept here rather than reset on edit, so Back returns to the same results.
	const [search, setSearch] = useState("");
	// Same as the search - kept through an edit, and back to the first page
	// when changed.
	const [filters, setFilters] = useState<SavedFilters>(NO_FILTERS);
	// One open at a time. Kept through an edit too, so Back lands on it.
	const [openId, setOpenId] = useState<string | null>(null);
	const [openGroups, setOpenGroups] = useState<OpenGroups>(new Map());
	// The one whose timeline is showing, in place of the list.
	const [historyOf, setHistoryOf] = useState<{
		id: string;
		name: string;
	} | null>(null);
	// Kept through an edit too. Each group has its own page, all back to the
	// first by a new search.
	const [pages, setPages] = useState<ReadonlyMap<string | null, number>>(new Map());
	// What each open group has on its page, for Pick these.
	const shownRef = useRef(new Map<string | null, CellCount[]>());
	const inGroups = useGroupCounts(baseUrl, collectionId, search, filters, revision);
	const total = inGroups.counts.reduce((sum, group) => sum + group.count, 0);
	const facets = useSavedFacets(baseUrl, "cellcounts", collectionId, revision);
	// Unfiltered, that's the whole collection's total - pass it on, so the tab
	// still says it once the list's closed.
	useEffect(() => {
		if (inGroups.status === "ready" && !inGroups.filtered) seenTotal(total, inGroups.at, inGroups.asked);
	}, [inGroups.status, inGroups.filtered, inGroups.at, inGroups.asked, total, seenTotal]);

	const ready = status === "ready" && inGroups.status === "ready";
	const filtered = inGroups.filtered;
	useEffect(() => {
		onTotal?.(ready ? { total, filtered } : null);
	}, [onTotal, ready, total, filtered]);
	useEffect(() => () => onTotal?.(null), [onTotal]);

	// From what the store says is in each, since the counts aren't all loaded. A
	// group picked and then deleted is still listed, so it can be unpicked.
	const inAGroup = groups.reduce((sum, g) => sum + g.count, 0);
	const looseCount = Math.max((collectionTotal ?? 0) - inAGroup, 0);
	const groupChoices = [
		...groups.map((g) => ({ id: g.id, name: g.name, count: g.count })),
		...filters.groups.filter((id) => id !== NO_GROUP && !groups.some((g) => g.id === id)).map((id) => ({ id, name: "Deleted group", count: 0 })),
		{ id: NO_GROUP, name: "No group", count: looseCount },
	];

	const showGroup = (id: string) => {
		setFilters({ ...NO_FILTERS, groups: [id] });
		setSearch("");
		setPages(new Map());
		// Even if it was folded.
		setOpenGroups(new Map(openGroups).set(id === NO_GROUP ? null : id, true));
		setOpenGroupId(null);
	};

	const editing = cellCounts.find((c) => c.id === selectedCellCountId);
	if (editing && canEdit) {
		return <SavedCountEdit key={editing.id} cellCount={editing} onBack={() => setSelectedCellCountId(null)} />;
	}

	if (historyOf) {
		return <ItemHistory item={{ entity: "cellCount", ...historyOf }} backLabel="Saved" onBack={() => setHistoryOf(null)} />;
	}

	if (openGroup) {
		return <CountGroupPage key={openGroup.id} group={openGroup} onBack={() => setOpenGroupId(null)} onShow={() => showGroup(openGroup.id)} />;
	}

	const actions = canEdit && (
		<PanelActions>
			<MoreMenu label="More saved count options" items={[{ label: "New group", onSelect: () => setAdding(true) }]} />
		</PanelActions>
	);
	const newGroup = adding && <NewGroupForm onDone={() => setAdding(false)} />;

	if (status === "loading" || inGroups.status === "loading") {
		return (
			<>
				{actions}
				{newGroup}
				<p className="pn-empty">Loading...</p>
			</>
		);
	}

	if (status === "error" || inGroups.status === "error") {
		return (
			<>
				{actions}
				<p className="pn-empty">Couldn't reach the annotation store</p>
			</>
		);
	}

	const row = (cellCount: CellCount) => (
		<SavedCountRow
			key={cellCount.id}
			cellCount={cellCount}
			open={openId === cellCount.id}
			onToggle={() => setOpenId((current) => (current === cellCount.id ? null : cellCount.id))}
			onHistory={() => setHistoryOf({ id: cellCount.id, name: cellCount.label })}
			picked={picks?.picked.has(cellCount.id)}
			onPick={picks ? () => picks.toggle(cellCount) : undefined}
		/>
	);

	const sections = savedGroups(inGroups.counts, groups, filtered);
	// Folded, so every group's in sight - unless there's only one, or it's been
	// searched, when the matches are what's wanted.
	const startOpen = filtered || sections.length === 1;
	const listGroups: ListGroup[] = sections.map((listed) => {
		const open = openGroups.get(listed.id) ?? startOpen;
		const pickThese = picks && open && listed.count > 0 ? [{ label: "Pick these", onSelect: () => picks.addAll(shownRef.current.get(listed.id) ?? []) }] : [];
		const group = groups.find((g) => g.id === listed.id);
		const menu: MenuItem[] = group
			? [
					...pickThese,
					{ label: "Open group", onSelect: () => setOpenGroupId(group.id) },
					{
						label: "Show in the list",
						disabled: group.count === 0,
						onSelect: () => showGroup(group.id),
					},
					...(sendGroup
						? [
								{
									label: "Send",
									disabled: group.count === 0,
									onSelect: () => sendGroup(group),
								},
							]
						: []),
					...(canEdit
						? [
								{
									label: "Delete group",
									danger: true,
									onSelect: () => confirmDelete(group),
								},
							]
						: []),
				]
			: [
					...pickThese,
					{ label: "Show in the list", onSelect: () => showGroup(listed.id ?? NO_GROUP) },
				];
		return {
			id: listed.id,
			name: listed.name,
			// From the ones loaded so far.
			colour: mostUsedColour(
				cellCounts.filter((c) => (c.groupId ?? null) === listed.id),
				(c) => mainColour(countSummary(c).colours),
			),
			count: listed.count,
			menu,
			rows: () => (
				<CountGroupRows
					groupId={listed.id}
					search={search}
					filters={filters}
					page={pages.get(listed.id) ?? 0}
					onPage={(next) => setPages(new Map(pages).set(listed.id, next))}
					row={row}
					onShown={(cellCounts) => shownRef.current.set(listed.id, cellCounts)}
				/>
			),
		};
	});

	const empty = total === 0 && groups.length === 0 && !filtered;
	// The latest copy of each, so a move made by anyone shows; deleted ones drop out.
	const pickedNow = picks ? currentPicks(picks.picked.values(), cellCounts, wasDeleted) : [];
	return (
		<>
			{actions}
			{newGroup}
			<SplitDetails>
				{!empty && (
					<div className="cc-strip">
						<input
							type="search"
							className="pn-field cc-grow"
							aria-label="Search saved counts"
							value={search}
							placeholder="Search"
							onChange={(e) => {
								setSearch(e.target.value);
								setPages(new Map());
							}}
						/>
						<SavedFilterMenu
							filters={filters}
							onChange={(next) => {
								setFilters(next);
								setPages(new Map());
							}}
							facets={facets}
							myId={user.id}
							roi
							groups={groupChoices}
						/>
					</div>
				)}
				<div className="cc-list-scroll themed-scroll">
					{listGroups.length > 0 && <GroupedList groups={listGroups} label="Saved cell counts" openGroups={openGroups} onOpenGroups={setOpenGroups} startOpen={startOpen} />}
					{empty ? (
						<p className="pn-empty">Nothing saved yet</p>
					) : (
						listGroups.length === 0 && <p className="pn-empty">{inGroups.loadingMore ? "Searching..." : "No matches"}</p>
					)}
				</div>
			</SplitDetails>
			{picks && pickedNow.length > 0 && <CountPickedActions picked={pickedNow} onClear={picks.clear} />}
		</>
	);
}

export default SavedCountList;
