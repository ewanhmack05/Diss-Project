import { useState } from "react";
import type { Collection } from "../../../context/CollectionContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import { RightClickRow } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import useSavedPage from "../../saved/useSavedPage";
import SavedFilterMenu from "../../saved/SavedFilterMenu";
import { useSavedFacets } from "../../saved/useSavedFacets";
import { NO_FILTERS, activeFilterCount, type SavedFilters } from "../../saved/filters";
import { useAuthContext } from "../../../context/AuthContext";
import SavedPager from "../../saved/SavedPager";
import { SAVED_PAGE_SIZE, clampPage } from "../../saved/paging";
import { dayHeading, formatFullDate, formatTime } from "../../saved/savedDates";
import { changeRowItems } from "../collectionMenus";
import ChangeIcon from "./ChangeIcon";
import CollectionRollbackPanel from "./CollectionRollbackPanel";
import type { DeletedView } from "./DeletedList";
import HistoryDetail from "./HistoryDetail";
import ItemHistory from "./ItemHistory";
import type { Item } from "./itemVersions";
import { KIND_LABELS, byDay, changeKind, changeLabel, initials, lastAddedAt, wasPutBack, type ChangeKind, type ChangeSet } from "./history";
import useRestoreChangeSet from "./useRestoreChangeSet";
import { censorText } from "../../../textFilter";
import "./HistoryList.css";

// Every change made in the collection you're in, newest first, one line
// each under day headings. Clicking one opens it - who, when, what. Anything
// it deleted can be put back from there, or from its menu here. Editors only;
// everyone else just looks. Can be narrowed to who made it, what kind of
// change and when, with the Saved lists' filter popout, and turned round to
// go oldest first.
function HistoryList({ collection }: { collection: Collection }) {
	const { canEdit } = useCollectionContext();
	const { baseUrl, revision: annotationRevision } = useAnnotationStoreContext();
	const { revision: cellCountRevision } = useCellCountStoreContext();
	const restore = useRestoreChangeSet();
	const { user } = useAuthContext();
	const { status: messaging, messageUser } = useMessagingContext();
	const copyText = useCopyText();
	const [page, setPage] = useState(0);
	// Kept through opening a change and coming back.
	const [filters, setFilters] = useState<SavedFilters>(NO_FILTERS);
	const [order, setOrder] = useState<"newest" | "oldest">("newest");
	// A copy of the one opened, so it stays put while the list refetches.
	const [opened, setOpened] = useState<ChangeSet | null>(null);
	// One row the opened change deleted, on its own timeline. Back lands on the change.
	const [openedItem, setOpenedItem] = useState<{ item: Item; bringBack: boolean } | null>(null);
	// Where you are in everything the opened change deleted.
	const [allDeleted, setAllDeleted] = useState<DeletedView | null>(null);
	const [restoring, setRestoring] = useState(false);
	// The last one put back, so the one opened can say so. By ID, as another can
	// be opened while it's on its way.
	const [putBackId, setPutBackId] = useState<string | null>(null);
	// Putting the whole collection back to one, in place of the list or the change.
	const [rollingBack, setRollingBack] = useState<ChangeSet | null>(null);
	// A restore is a change of its own, so the list loads again after one.
	const [restores, setRestores] = useState(0);
	// A new name, someone joining or a session ending is a change to list too,
	// and neither store hears of it.
	const settingsKey = JSON.stringify([
		collection.collectionName,
		collection.shared,
		collection.ended,
		collection.members.map((m) => [m.userId, m.role]),
	]);
	const [settings, setSettings] = useState({ key: settingsKey, changes: 0 });
	if (settings.key !== settingsKey) setSettings({ key: settingsKey, changes: settings.changes + 1 });
	// They only go up, so the sum does too - any save or delete settling
	// means a new change to list.
	const revision = annotationRevision + cellCountRevision + restores + settings.changes;
	const savedPage = useSavedPage<ChangeSet>({
		baseUrl,
		path: "changesets",
		collectionId: collection.collectionId,
		page,
		pageSize: SAVED_PAGE_SIZE,
		search: "",
		filters,
		order,
		revision,
	});
	const facets = useSavedFacets(baseUrl, "changesets", collection.collectionId, revision);
	const kinds = (facets?.kinds ?? []).map((k) => ({
		kind: k.kind,
		label: KIND_LABELS[k.kind as ChangeKind] ?? k.kind,
		glyph: <ChangeIcon kind={k.kind as ChangeKind} className="co-h-icon" />,
		count: k.count,
	}));
	const filtered = activeFilterCount(filters) > 0;
	const changeFilters = (next: SavedFilters) => {
		setFilters(next);
		setPage(0);
	};
	const onMessage = messaging === "off" ? null : messageUser;

	const putBack = (changeSet: ChangeSet) => {
		setRestoring(true);
		restore(changeSet)
			// Stays open, now saying it's back.
			.then(() => setPutBackId(changeSet.id))
			.catch(() => {})
			.finally(() => {
				setRestoring(false);
				setRestores((n) => n + 1);
			});
	};

	if (rollingBack) {
		return (
			<CollectionRollbackPanel
				changeSet={rollingBack}
				backLabel={opened ? "Change" : "History"}
				onCancel={() => setRollingBack(null)}
				onDone={() => {
					setRollingBack(null);
					setOpened(null);
					setPage(0);
					setRestores((n) => n + 1);
				}}
			/>
		);
	}

	if (openedItem) {
		return (
			<ItemHistory
				item={openedItem.item}
				bringBack={openedItem.bringBack}
				backLabel="Change"
				onBack={() => setOpenedItem(null)}
				onWentBack={() => setRestores((n) => n + 1)}
			/>
		);
	}

	if (opened) {
		// Some of it can come back on its own. The list has the new count, unless
		// it's moved off this page.
		const listed = savedPage.fetched.find((c) => c.id === opened.id) ?? opened;
		return (
			<HistoryDetail
				changeSet={opened}
				me={user.id}
				canEdit={canEdit}
				restoring={restoring}
				deletedNow={putBackId === opened.id ? 0 : listed.deleted}
				onRestore={() => putBack(opened)}
				onBack={() => setOpened(null)}
				onOpenItem={(item) => setOpenedItem({ item, bringBack: false })}
				onBringBack={(item) => setOpenedItem({ item, bringBack: true })}
				allDeleted={allDeleted}
				onAllDeleted={setAllDeleted}
				onMessage={onMessage}
				onRollBack={() => setRollingBack(opened)}
			/>
		);
	}

	if (savedPage.status === "loading") return <p className="pn-empty">Loading…</p>;
	if (savedPage.status === "error") return <p className="pn-empty">Couldn't load the history.</p>;

	const { fetched: changeSets, total } = savedPage;
	const shownPage = clampPage(page, total, SAVED_PAGE_SIZE);
	if (shownPage !== page) setPage(shownPage);
	const now = new Date();

	return (
		<div className="co-body">
			<div className="co-h-tools">
				<h3 className="pn-sec-h co-h-title" title={`History of ${censorText(collection.collectionName)}`}>
					History <span className="pn-count">{total.toLocaleString("en-GB")}</span>
				</h3>
				<SavedFilterMenu
					filters={filters}
					onChange={changeFilters}
					facets={facets}
					myId={user.id}
					kinds={kinds}
					peopleTitle="Made by"
					whenTitle="When"
					notes={false}
				/>
				<button
					type="button"
					className="pn-btn"
					aria-label={order === "newest" ? "Newest first - show oldest first" : "Oldest first - show newest first"}
					onClick={() => {
						setOrder(order === "newest" ? "oldest" : "newest");
						setPage(0);
					}}
				>
					{order === "newest" ? "Newest" : "Oldest"}
				</button>
			</div>
			{changeSets.length === 0 ? (
				<p className="pn-empty">{filtered ? "No changes match." : "Nothing's changed yet."}</p>
			) : (
				byDay(changeSets, (iso) => dayHeading(iso, now)).map((day) => (
					<section key={day.heading} aria-label={day.heading}>
						<h4 className="pn-sec-h co-h-day">{day.heading}</h4>
						<ul className="co-list co-h-list">
							{day.items.map((changeSet) => {
								const kind = changeKind(changeSet.what);
								const stillDeleted = kind === "delete" && !wasPutBack(changeSet);
								return (
									<li key={changeSet.id}>
										<RightClickRow
											label={`Options for ${changeLabel(changeSet)}`}
											className="pn-row"
											items={changeRowItems(
												changeSet,
												{
													me: user.id,
													canEdit,
													restoring,
													onPutBack: () => putBack(changeSet),
													filters,
													onFilters: changeFilters,
													onClearFilters: filtered ? () => changeFilters(NO_FILTERS) : null,
													onMessage,
													onRollBack: () => setRollingBack(changeSet),
													copy: copyText,
												},
												now,
											)}
										>
											<button
												type="button"
												className="pn-row-main"
												title={`${changeSet.userName || "Someone"}, ${[formatFullDate(changeSet.created), lastAddedAt(changeSet, formatFullDate)].filter(Boolean).join(" to ")}`}
												onClick={() => {
													setOpened(changeSet);
													setPutBackId(null);
													setAllDeleted(null);
												}}
											>
												<ChangeIcon kind={kind} className={`co-h-icon${stillDeleted ? " deleted" : ""}`} />
												<span className="co-h-label">{censorText(changeLabel(changeSet))}</span>
												<span className="co-avatar" aria-label={changeSet.userName || "Someone"}>
													{initials(changeSet.userName)}
												</span>
												<span className="pn-meta pn-num">{[formatTime(changeSet.created), lastAddedAt(changeSet, formatTime)].filter(Boolean).join("–")}</span>
											</button>
										</RightClickRow>
									</li>
								);
							})}
						</ul>
					</section>
				))
			)}
			<div className="co-pager">
				<SavedPager page={shownPage} total={total} pageSize={SAVED_PAGE_SIZE} loading={savedPage.loadingMore} onPage={setPage} />
			</div>
		</div>
	);
}

export default HistoryList;
