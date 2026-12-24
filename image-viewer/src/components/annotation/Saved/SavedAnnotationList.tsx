import { useEffect, useMemo, useState } from "react";
import type { Annotation } from "../../../interfaces/Annotation";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { ShapeOrder, ShapeTools } from "../Tools";
import { LinePreview, ShapeGlyph } from "../ShapeGlyph";
import { annotationFacts } from "../annotationFacts";
import { detailsMenuItems, groupHeadingItems } from "../annotationMenus";
import { useAnnotationMenu } from "../useAnnotationMenu";
import Icon from "../../../icons/Icon";
import eyeSvg from "../../../icons/eye.svg?raw";
import eyeOffSvg from "../../../icons/eye-off.svg?raw";
import SavedAnnotationEdit from "./SavedAnnotationEdit";
import { newestFirst, placeOf, savedSections } from "./sections";
import ItemHistory from "../../collections/history/ItemHistory";
import { GroupedList, ListDetails, ListRow, SplitDetails, type ListGroup, type OpenGroups } from "../../panel/GroupedList";
import { mostUsedColour } from "../../panel/grouping";
import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { useLayersContext } from "../../../context/LayersContext";
import { UNGROUPED, isShown, toggledAll } from "../../collections/map/layers";
import GroupPage from "../Select/GroupPage";
import PickedActions from "../Select/PickedActions";
import { useOnlyOnMap } from "../Select/useOnlyOnMap";
import { foldMenuItems } from "../../panel/menuItems";
import { useCopyText } from "../../panel/useCopyText";
import { formatShortDate } from "../../saved/savedDates";
import { sliceTagText } from "../../depth/markers";
import { SAVED_PAGE_SIZE, clampPage, isFiltered } from "../../saved/paging";
import { NO_FILTERS, NO_GROUP, type SavedFilters } from "../../saved/filters";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import GroupPager from "../../saved/GroupPager";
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
		baseUrl,
		selectedAnnotationId,
		setSelectedAnnotationId,
		viewedAnnotationId,
		setViewedAnnotationId,
		setMapFilter,
		savedClears,
		savedGoTo,
		goToSaved,
	} = useAnnotationStoreContext();
	const { canEdit, collectionId } = useCollectionContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const { user } = useAuthContext();
	// Kept here rather than reset on edit, so Back returns to the same results.
	const [search, setSearch] = useState("");
	// Same as the search - kept through an edit, and back to the first page
	// when changed.
	const [filters, setFilters] = useState<SavedFilters>(NO_FILTERS);
	const { groups } = useAnnotationGroupContext();
	const { menuFor, send } = useAnnotationMenu();
	const onlyOnMap = useOnlyOnMap();
	const copyText = useCopyText();
	// One open at a time. Kept through an edit too, so Back lands on it.
	const [openId, setOpenId] = useState<string | null>(null);
	// The group whose page is showing, in place of the list.
	const [groupOf, setGroupOf] = useState<string | null>(null);
	const { selectedIds, select, toggle } = useAnnotationSelectContext();
	const { hidden, toggle: toggleLayer, setRow } = useLayersContext();
	// The one whose timeline is showing, in place of the list.
	const [historyOf, setHistoryOf] = useState<{
		id: string;
		name: string;
	} | null>(null);
	// Kept through an edit too. Each group has its own page, all back to the
	// first by a new search.
	const [pages, setPages] = useState<ReadonlyMap<string | null, number>>(new Map());
	const [openGroups, setOpenGroups] = useState<OpenGroups>(new Map());
	// The On the map tab's Show all clears them. Reset while rendering, so the
	// list and the map never show the old filters for a render.
	const [clearsSeen, setClearsSeen] = useState(savedClears);
	if (clearsSeen !== savedClears) {
		setClearsSeen(savedClears);
		setSearch("");
		setFilters(NO_FILTERS);
		setPages(new Map());
	}
	// Every annotation's already here for the map, so the list is made from those.
	const sorted = useMemo(() => newestFirst(annotations), [annotations]);
	const sections = useMemo(() => savedSections(sorted, search, filters, groups), [sorted, search, filters, groups]);
	// One clicked on the map - its group open on its page, with its row open.
	const [goneTo, setGoneTo] = useState<{ id: string } | null>(null);
	if (savedGoTo && goneTo !== savedGoTo) {
		setGoneTo(savedGoTo);
		const place = placeOf(sections, savedGoTo.id, SAVED_PAGE_SIZE);
		if (place) {
			setOpenGroups(new Map(openGroups).set(place.groupId, true));
			setPages(new Map(pages).set(place.groupId, place.page));
			setOpenId(savedGoTo.id);
			setHistoryOf(null);
			setGroupOf(null);
		}
	}
	// Forgotten once the list closes, so it doesn't go there again next time.
	useEffect(() => () => goToSaved(null), [goToSaved]);
	const facets = useSavedFacets(baseUrl, "annotations", collectionId, revision);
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

	const total = sections.reduce((sum, section) => sum + section.items.length, 0);
	const ready = status === "ready";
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
		return (
			<SavedAnnotationEdit
				key={editing.id}
				annotation={editing}
				onBack={() => setSelectedAnnotationId(null)}
				onHistory={() => {
					setSelectedAnnotationId(null);
					setHistoryOf({ id: editing.id, name: editing.label });
				}}
			/>
		);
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

	if (status === "loading") {
		return <p className="pn-empty">Loading...</p>;
	}

	if (status === "error") {
		return <p className="pn-empty">Couldn't reach the annotation store.</p>;
	}

	if (total === 0 && groups.length === 0 && !filtered) {
		return <p className="pn-empty">Nothing saved yet.</p>;
	}

	const row = (annotation: Annotation) => {
		const line = `${annotation.lineThickness}px ${annotation.lineStyle}`;
		const by = savedBy(annotation, user.id);
		const isViewing = viewedAnnotationId === annotation.id;
		const name = annotation.label || "this annotation";
		const view = () => setViewedAnnotationId(isViewing ? null : annotation.id);
		const history = () => setHistoryOf({ id: annotation.id, name: annotation.label });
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
				reveal={goneTo?.id === annotation.id && openId === annotation.id ? goneTo : undefined}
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
				menu={menuFor(annotation, { onHistory: history })}
			>
				<ListDetails
					facts={annotationFacts(annotation, user.id)}
					menu={{
						label: `Copy from ${annotation.label}`,
						// With your name rather than You, as it's for pasting somewhere else.
						items: (term) => detailsMenuItems(annotation.label, annotationFacts(annotation, ""), term, copyText),
					}}
					actions={
						<>
							<button type="button" className="pn-btn" onClick={view}>
								{isViewing ? "Stop viewing" : "View on map"}
							</button>
							<button type="button" className="pn-btn" onClick={history}>
								History
							</button>
							{send && (
								<button type="button" className="pn-btn" onClick={() => send(annotation)}>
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

	// The eye beside the search works on the groups listed, so a search narrows it too.
	const layerKeys = sections.map((group) => group.id ?? UNGROUPED);
	const anyShown = layerKeys.some((key) => !hidden.groups.has(key));
	const toggleAllLabel = `${anyShown ? "Hide" : "Show"} all ${filtered ? "listed " : ""}groups on the map`;

	// Folded, so every group's in sight - unless there's only one, or it's been
	// searched, when the matches are what's wanted.
	const startOpen = filtered || sections.length === 1;
	const fold = foldMenuItems(
		sections.map((group) => group.id),
		openGroups,
		startOpen,
		setOpenGroups,
	);

	const listGroups: ListGroup[] = sections.map((group) => {
		const page = clampPage(pages.get(group.id) ?? 0, group.items.length, SAVED_PAGE_SIZE);
		const layerKey = group.id ?? UNGROUPED;
		const shown = !hidden.groups.has(layerKey);
		const id = group.id;
		// The ones listed, so Pick these never picks one a filter's left out.
		const onMap = group.items.filter((a) => isShown(a, hidden)).map((a) => a.id);
		return {
			id,
			name: group.name,
			colour: mostUsedColour(membersOf.get(id ?? NO_GROUP) ?? [], (a) => a.colour),
			count: group.items.length,
			eye: {
				on: shown,
				onToggle: () => toggleLayer("groups", layerKey),
				label: shown ? `Hide ${group.name} on the map` : `Show ${group.name} on the map`,
			},
			menu: groupHeadingItems({
				onOpen: id === null ? null : () => setGroupOf(id),
				onPick: canEdit ? () => select(onMap, false) : null,
				shown: onMap.length,
				only: onlyOnMap(id, group.name),
				fold,
				onSend:
					id === null || messaging === "off"
						? null
						: () =>
								sendToSomeone({
									label: `Group: ${group.name}`,
									pick: { kind: "group", id },
								}),
			}),
			rows: () =>
				group.items.length === 0 ? (
					<li className="pn-meta gl-empty">Nothing in it yet</li>
				) : (
					<>
						{group.items.slice(page * SAVED_PAGE_SIZE, (page + 1) * SAVED_PAGE_SIZE).map(row)}
						<GroupPager page={page} total={group.items.length} onPage={(next) => setPages(new Map(pages).set(id, next))} />
					</>
				),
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
								setPages(new Map());
							}}
						/>
						<button
							type="button"
							className={`pn-ib${anyShown ? " on" : ""}`}
							aria-label={toggleAllLabel}
							title={toggleAllLabel}
							disabled={layerKeys.length === 0}
							onClick={() => setRow("groups", (current) => toggledAll(current, layerKeys))}
						>
							<Icon svg={anyShown ? eyeSvg : eyeOffSvg} size={16} />
						</button>
						<SavedFilterMenu
							filters={filters}
							onChange={(next) => {
								setFilters(next);
								setPages(new Map());
							}}
							facets={facets}
							myId={user.id}
							shapes={SHAPE_CHOICES}
							colours
							groups={groupChoices}
							menus
						/>
					</div>
					{listGroups.length === 0 ? (
						<p className="pn-empty">No matches.</p>
					) : (
						<GroupedList
							groups={listGroups}
							label="Saved annotations"
							openGroups={openGroups}
							onOpenGroups={setOpenGroups}
							startOpen={startOpen}
						/>
					)}
				</div>
			</SplitDetails>
			{canEdit && selectedIds.size > 0 && <PickedActions clears />}
		</>
	);
}

export default SavedAnnotationList;
