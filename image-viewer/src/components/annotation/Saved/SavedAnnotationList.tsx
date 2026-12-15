import { useEffect, useState } from "react";
import type { Annotation } from "../../../interfaces/Annotation";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { ShapeOrder, ShapeTools } from "../Tools";
import { LinePreview, ShapeGlyph } from "../ShapeGlyph";
import SavedAnnotationEdit from "./SavedAnnotationEdit";
import ItemHistory from "../../collections/history/ItemHistory";
import { GroupedList, ListDetails, ListRow, SplitDetails, type ListGroup } from "../../panel/GroupedList";
import { groupItems, mostUsedColour } from "../../panel/grouping";
import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { useLayersContext } from "../../../context/LayersContext";
import { UNGROUPED } from "../../collections/map/layers";
import GroupPage from "../Select/GroupPage";
import PickedActions from "../Select/PickedActions";
import { useDeleteAnnotations } from "../Select/useDeleteAnnotations";
import { groupMenuItems } from "../../panel/menuItems";
import { formatLongDate, formatShortDate } from "../../saved/savedDates";
import { sliceRangeText, sliceTagText } from "../../depth/markers";
import { SAVED_PAGE_SIZE, clampPage, isFiltered, mergePage } from "../../saved/paging";
import { NO_FILTERS, NO_GROUP, type SavedFilters } from "../../saved/filters";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import useSavedPage from "../../saved/useSavedPage";
import SavedPager from "../../saved/SavedPager";
import SavedFilterMenu from "../../saved/SavedFilterMenu";
import { useSavedFacets } from "../../saved/useSavedFacets";
import { savedBy } from "../../saved/savedBy";
import { useAuthContext } from "../../../context/AuthContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import type { ListTotal } from "../../saved/useSavedTotal";
import "./Saved.css";

// How long typing in the search waits before the map follows.
const MAP_SEARCH_SETTLE_MS = 250;

const SHAPE_CHOICES = ShapeOrder.map((shape) => ({
	value: shape,
	label: ShapeTools[shape].label,
	glyph: <ShapeGlyph shape={shape} />,
}));

// onTotal hears how many the list is showing, for the tab's label - null
// while it's loading, and once it's closed.
function SavedAnnotationList({ onTotal }: { onTotal?: (total: ListTotal | null) => void }) {
	const {
		annotations,
		status,
		revision,
		wasDeleted,
		baseUrl,
		selectedAnnotationId,
		setSelectedAnnotationId,
		viewedAnnotationId,
		setViewedAnnotationId,
		pendingRemoved,
		setMapFilter,
		updateMany,
		savedClears,
		seenTotal,
	} = useAnnotationStoreContext();
	const { canEdit, collectionId } = useCollectionContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const { user } = useAuthContext();
	// Kept here rather than reset on edit, so Back returns to the same results.
	const [search, setSearch] = useState("");
	// Same as the search - kept through an edit, and back to the first page
	// when changed.
	const [filters, setFilters] = useState<SavedFilters>(NO_FILTERS);
	const { groups, createGroup } = useAnnotationGroupContext();
	const deleteAnnotations = useDeleteAnnotations();
	// One open at a time. Kept through an edit too, so Back lands on it.
	const [openId, setOpenId] = useState<string | null>(null);
	// The group whose page is showing, in place of the list.
	const [groupOf, setGroupOf] = useState<string | null>(null);
	const { selectedIds, toggle } = useAnnotationSelectContext();
	const { hidden, toggle: toggleLayer } = useLayersContext();
	// The one whose timeline is showing, in place of the list.
	const [historyOf, setHistoryOf] = useState<{
		id: string;
		name: string;
	} | null>(null);
	// Kept through an edit too, and reset to the first page by a new search.
	const [page, setPage] = useState(0);
	// The On the map tab's Show all clears them. Reset while rendering, so the
	// list and the map never show the old filters for a render.
	const [clearsSeen, setClearsSeen] = useState(savedClears);
	if (clearsSeen !== savedClears) {
		setClearsSeen(savedClears);
		setSearch("");
		setFilters(NO_FILTERS);
		setPage(0);
	}
	// A page at a time from annotation-store, searched there too. The map
	// still has every annotation (the store's `annotations`); this list only
	// shows SAVED_PAGE_SIZE of them.
	const savedPage = useSavedPage<Annotation>({
		baseUrl,
		path: "annotations",
		collectionId,
		page,
		pageSize: SAVED_PAGE_SIZE,
		search,
		filters,
		revision,
	});
	const facets = useSavedFacets(baseUrl, "annotations", collectionId, revision);
	// An unfiltered page knows the whole collection's total - pass it on, so
	// the tab still says it once the list's closed.
	useEffect(() => {
		if (savedPage.status === "ready" && !savedPage.filtered) seenTotal(savedPage.total, savedPage.at, savedPage.asked);
	}, [savedPage.status, savedPage.filtered, savedPage.total, savedPage.at, savedPage.asked, seenTotal]);
	// Counted from the map's copy, which has every annotation. A group picked
	// and then deleted is still listed, so it can be unpicked.
	const inGroup = new Map<string, number>();
	// And each group's annotations, for its swatch.
	const membersOf = new Map<string, Annotation[]>();
	for (const a of annotations) {
		const key = a.groupId ?? NO_GROUP;
		inGroup.set(key, (inGroup.get(key) ?? 0) + 1);
		const members = membersOf.get(key);
		if (members) members.push(a);
		else membersOf.set(key, [a]);
	}
	const groupChoices = [
		...groups.map((g) => ({
			id: g.id,
			name: g.name,
			count: inGroup.get(g.id) ?? 0,
		})),
		...filters.groups.filter((id) => id !== NO_GROUP && !groups.some((g) => g.id === id)).map((id) => ({ id, name: "Deleted group", count: 0 })),
		{ id: NO_GROUP, name: "No group", count: inGroup.get(NO_GROUP) ?? 0 },
	];

	// Worked out before anything's shown, so the tab has it during an edit too.
	const { items, total } = mergePage({
		fetched: savedPage.fetched,
		total: savedPage.total,
		live: annotations,
		isDeleted: wasDeleted,
		pendingRemoved: pendingRemoved(savedPage.at),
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

	// The map draws only what this list would - picked filters straight away,
	// typing once it settles, so the map isn't rebuilt on every key. Back to
	// everything when the list closes.
	const filterKey = JSON.stringify(filters);
	useEffect(() => {
		const narrowed = filtered ? { search, filters: JSON.parse(filterKey) as SavedFilters } : null;
		const timer = setTimeout(() => setMapFilter(narrowed), search.trim() ? MAP_SEARCH_SETTLE_MS : 0);
		return () => clearTimeout(timer);
	}, [filtered, search, filterKey, setMapFilter]);
	useEffect(() => () => setMapFilter(null), [setMapFilter]);

	const editing = annotations.find((a) => a.id === selectedAnnotationId);
	if (editing && canEdit) {
		return <SavedAnnotationEdit key={editing.id} annotation={editing} onBack={() => setSelectedAnnotationId(null)} />;
	}

	if (historyOf) {
		return (
			<div className="an-body">
				<ItemHistory item={{ entity: "annotation", ...historyOf }} backLabel="Saved" onBack={() => setHistoryOf(null)} />
			</div>
		);
	}

	const openGroup = groups.find((g) => g.id === groupOf);
	if (openGroup) {
		return (
			<div className="an-body">
				<GroupPage key={openGroup.id} group={openGroup} editable={canEdit} backLabel="Saved" onBack={() => setGroupOf(null)} />
			</div>
		);
	}

	if (status === "loading" || savedPage.status === "loading") {
		return <p className="pn-empty">Loading...</p>;
	}

	if (status === "error" || savedPage.status === "error") {
		return <p className="pn-empty">Couldn't reach the annotation store.</p>;
	}

	// A delete can leave this page past the end - step back to the last one.
	const shownPage = clampPage(page, total, SAVED_PAGE_SIZE);
	if (shownPage !== page) setPage(shownPage);

	if (total === 0 && !isFiltered(search, filters)) {
		return <p className="pn-empty">Nothing saved yet.</p>;
	}

	const row = (annotation: Annotation) => {
		const shape = ShapeTools[annotation.shape].label;
		const line = `${annotation.lineThickness}px ${annotation.lineStyle}`;
		const by = savedBy(annotation, user.id);
		const isViewing = viewedAnnotationId === annotation.id;
		const name = annotation.label || "this annotation";
		const view = () => setViewedAnnotationId(isViewing ? null : annotation.id);
		const history = () => setHistoryOf({ id: annotation.id, name: annotation.label });
		const send = () =>
			sendToSomeone({
				label: name,
				pick: { kind: "annotations", ids: [annotation.id] },
			});
		const edit = () => setSelectedAnnotationId(annotation.id);
		return (
			<ListRow
				key={annotation.id}
				glyph={<ShapeGlyph shape={annotation.shape} colour={annotation.colour} />}
				name={annotation.label}
				meta={
					<>
						<LinePreview colour={annotation.colour} thickness={annotation.lineThickness} lineStyle={annotation.lineStyle} />
						{[line, sliceTagText(annotation), by, formatShortDate(annotation.created)].filter(Boolean).join(" · ")}
					</>
				}
				open={openId === annotation.id}
				onOpen={() => setOpenId((current) => (current === annotation.id ? null : annotation.id))}
				picked={canEdit ? selectedIds.has(annotation.id) : undefined}
				onPick={canEdit ? () => toggle(annotation.id) : undefined}
				// Open to viewers too - looking isn't editing.
				eye={{
					kind: "view",
					on: isViewing,
					onToggle: view,
					label: isViewing ? `Stop viewing ${name}` : `View ${name} on map`,
				}}
				menu={[
					{ label: "Edit", onSelect: edit, disabled: !canEdit },
					...(canEdit
						? groupMenuItems({
								groups,
								groupId: annotation.groupId,
								onMove: (groupId) => updateMany([annotation.id], { groupId }),
								onNew: (newName) => void createGroup(newName, [annotation.id]).catch(() => {}),
							})
						: []),
					{ label: "History", onSelect: history },
					...(messaging !== "off" ? [{ label: "Send", onSelect: send }] : []),
					...(canEdit ? [{ label: "Delete", danger: true, onSelect: () => deleteAnnotations([annotation.id]) }] : []),
				]}
			>
				<ListDetails
					facts={[
						["Shape", shape],
						["Line", line],
						...(sliceRangeText(annotation) ? [["Slices", sliceRangeText(annotation)!] as [string, string]] : []),
						...(annotation.notes ? [["Notes", annotation.notes] as [string, string]] : []),
						...(by ? [["Saved by", by] as [string, string]] : []),
						["Saved", formatLongDate(annotation.created)],
					]}
					actions={
						<>
							<button type="button" className="pn-btn" onClick={view}>
								{isViewing ? "Stop viewing" : "View on map"}
							</button>
							<button type="button" className="pn-btn" onClick={history}>
								History
							</button>
							{messaging !== "off" && (
								<button type="button" className="pn-btn" onClick={send}>
									Send
								</button>
							)}
							<button type="button" className="pn-btn pn-btn-primary" onClick={edit} disabled={!canEdit}>
								Edit
							</button>
						</>
					}
				/>
			</ListRow>
		);
	};

	const listGroups: ListGroup[] = groupItems(items, (a) => a.groupId, groups).map((group) => {
		const layerKey = group.id ?? UNGROUPED;
		const shown = !hidden.groups.has(layerKey);
		const id = group.id;
		return {
			id,
			name: group.name,
			colour: mostUsedColour(membersOf.get(id ?? NO_GROUP) ?? [], (a) => a.colour),
			count: inGroup.get(id ?? NO_GROUP) ?? 0,
			eye: {
				on: shown,
				onToggle: () => toggleLayer("groups", layerKey),
				label: shown ? `Hide ${group.name} on the map` : `Show ${group.name} on the map`,
			},
			menu:
				id === null
					? []
					: [
							{ label: "Open group", onSelect: () => setGroupOf(id) },
							...(messaging !== "off"
								? [
										{
											label: "Send",
											onSelect: () =>
												sendToSomeone({
													label: `Group: ${group.name}`,
													pick: { kind: "group" as const, id },
												}),
										},
									]
								: []),
						],
			rows: group.items.map(row),
		};
	});

	return (
		<>
			<SplitDetails>
				<div className="an-body">
					<div className="saved-search-row sv-search">
						<input
							type="search"
							className="pn-field"
							value={search}
							placeholder="Search"
							aria-label="Search saved annotations"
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
							shapes={SHAPE_CHOICES}
							colours
							groups={groupChoices}
						/>
					</div>
					{items.length === 0 ? (
						<p className="pn-empty">{savedPage.loadingMore ? "Searching..." : "No matches."}</p>
					) : (
						<GroupedList groups={listGroups} label="Saved annotations" />
					)}
					<div className="sv-pager">
						<SavedPager page={page} total={total} pageSize={SAVED_PAGE_SIZE} loading={savedPage.loadingMore} onPage={setPage} />
					</div>
				</div>
			</SplitDetails>
			{canEdit && selectedIds.size > 0 && <PickedActions />}
		</>
	);
}

export default SavedAnnotationList;
