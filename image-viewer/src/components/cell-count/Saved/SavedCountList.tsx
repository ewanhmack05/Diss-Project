import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { SAVED_PAGE_SIZE, clampPage, isFiltered, mergePage } from "../../saved/paging";
import { NO_FILTERS, NO_GROUP, type SavedFilters } from "../../saved/filters";
import SavedFilterMenu from "../../saved/SavedFilterMenu";
import { useSavedFacets } from "../../saved/useSavedFacets";
import useSavedPage from "../../saved/useSavedPage";
import SavedPager from "../../saved/SavedPager";
import { savedBy } from "../../saved/savedBy";
import { useAuthContext } from "../../../context/AuthContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import { CountGroupPage, NewGroupForm } from "./CountGroups";
import { useDeleteGroup, useSendGroup } from "./useCountGroups";
import { countMeta, currentPicks, mainColour, savedGroups } from "./savedGroups";
import { GroupedList, ListDetails, ListRow, SplitDetails, type ListGroup } from "../../panel/GroupedList";
import { mostUsedColour } from "../../panel/grouping";
import type { MenuItem } from "../../panel/MoreMenu";
import MoreMenu from "../../panel/MoreMenu";
import { groupMenuItems } from "../../panel/menuItems";
import { PanelActions } from "../../panel/PanelContext";
import type { ListTotal } from "../../saved/useSavedTotal";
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
		rememberCellCounts,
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
	// The one whose timeline is showing, in place of the list.
	const [historyOf, setHistoryOf] = useState<{
		id: string;
		name: string;
	} | null>(null);
	// Kept through an edit too, and reset to the first page by a new search.
	const [page, setPage] = useState(0);
	// A page at a time from annotation-store, searched there too - all of
	// them at once meant every count's dots, which ran to tens of megabytes.
	const savedPage = useSavedPage<CellCount>({
		baseUrl,
		path: "cellcounts",
		collectionId,
		page,
		pageSize: SAVED_PAGE_SIZE,
		search,
		filters,
		revision,
	});
	const facets = useSavedFacets(baseUrl, "cellcounts", collectionId, revision);
	// An unfiltered page knows the whole collection's total - pass it on, so
	// the tab still says it once the list's closed.
	useEffect(() => {
		if (savedPage.status === "ready" && !savedPage.filtered) seenTotal(savedPage.total, savedPage.at, savedPage.asked);
	}, [savedPage.status, savedPage.filtered, savedPage.total, savedPage.at, savedPage.asked, seenTotal]);
	// So View and Edit find a count from this page in the store.
	useEffect(() => {
		rememberCellCounts(savedPage.fetched);
	}, [savedPage.fetched, rememberCellCounts]);

	// Worked out before anything's shown, so the tab has it during an edit too.
	const { items, total } = mergePage({
		fetched: savedPage.fetched,
		total: savedPage.total,
		live: cellCounts,
		isDeleted: wasDeleted,
		page,
		search,
		filters,
		pageSize: SAVED_PAGE_SIZE,
	});
	const ready = status === "ready" && savedPage.status === "ready";
	const filtered = isFiltered(search, filters);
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
		setPage(0);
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

	if (status === "loading" || savedPage.status === "loading") {
		return (
			<>
				{actions}
				{newGroup}
				<p className="pn-empty">Loading...</p>
			</>
		);
	}

	if (status === "error" || savedPage.status === "error") {
		return (
			<>
				{actions}
				<p className="pn-empty">Couldn't reach the annotation store</p>
			</>
		);
	}

	// A delete can leave this page past the end - step back to the last one.
	const shownPage = clampPage(page, total, SAVED_PAGE_SIZE);
	if (shownPage !== page) setPage(shownPage);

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

	const listGroups: ListGroup[] = savedGroups(items, (c) => c.groupId, groups, looseCount, filtered).map((listed) => {
		const group = groups.find((g) => g.id === listed.id);
		const menu: MenuItem[] = group
			? [
					...(picks && listed.items.length > 0 ? [{ label: "Pick these", onSelect: () => picks.addAll(listed.items) }] : []),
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
					...(picks && listed.items.length > 0 ? [{ label: "Pick these", onSelect: () => picks.addAll(listed.items) }] : []),
					{ label: "Show in the list", onSelect: () => showGroup(NO_GROUP) },
				];
		return {
			id: listed.id,
			name: listed.name,
			colour: mostUsedColour(listed.items, (c) => mainColour(countSummary(c).colours)),
			count: listed.count,
			menu,
			rows:
				listed.items.length > 0 ? (
					listed.items.map(row)
				) : (
					<li className="pn-meta cc-group-empty">{listed.count === 0 ? "Nothing in it yet" : "None on this page"}</li>
				),
		};
	});

	const empty = total === 0 && !filtered;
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
								setPage(0);
							}}
						/>
						<SavedFilterMenu
							filters={filters}
							onChange={(next) => {
								setFilters(next);
								setPage(0);
							}}
							facets={facets}
							myId={user.id}
							roi
							groups={groupChoices}
						/>
					</div>
				)}
				<div className="cc-list-scroll themed-scroll">
					{listGroups.length > 0 && <GroupedList groups={listGroups} label="Saved cell counts" />}
					{empty ? (
						<p className="pn-empty">Nothing saved yet</p>
					) : (
						items.length === 0 && <p className="pn-empty">{savedPage.loadingMore ? "Searching..." : "No matches"}</p>
					)}
				</div>
				<SavedPager page={page} total={total} pageSize={SAVED_PAGE_SIZE} loading={savedPage.loadingMore} onPage={setPage} />
			</SplitDetails>
			{picks && pickedNow.length > 0 && <CountPickedActions picked={pickedNow} onClear={picks.clear} />}
		</>
	);
}

export default SavedCountList;
