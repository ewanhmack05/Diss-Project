import { useEffect, type ReactNode } from "react";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import type { CellCount } from "../../../interfaces/CellCount";
import { NO_GROUP, passes, type SavedFilters } from "../../saved/filters";
import GroupPager from "../../saved/GroupPager";
import { SAVED_PAGE_SIZE, clampPage, mergePage } from "../../saved/paging";
import useSavedPage from "../../saved/useSavedPage";

interface CountGroupRowsProps {
	groupId: string | null;
	search: string;
	// The list's own - which group is added here.
	filters: SavedFilters;
	page: number;
	onPage: (page: number) => void;
	row: (cellCount: CellCount) => ReactNode;
	// Hears what's showing, for Pick these.
	onShown: (cellCounts: CellCount[]) => void;
}

// One open group's counts, a page at a time from annotation-store - all of them
// at once meant every count's dots, which ran to tens of megabytes.
function CountGroupRows({ groupId, search, filters, page, onPage, row, onShown }: CountGroupRowsProps) {
	const { baseUrl, cellCounts, revision, wasDeleted, rememberCellCounts } = useCellCountStoreContext();
	const { collectionId } = useCollectionContext();
	const here: SavedFilters = { ...filters, groups: [groupId ?? NO_GROUP] };
	const saved = useSavedPage<CellCount>({ baseUrl, path: "cellcounts", collectionId, page, pageSize: SAVED_PAGE_SIZE, search, filters: here, revision });
	// So View and Edit find a count from this page in the store.
	useEffect(() => {
		rememberCellCounts(saved.fetched);
	}, [saved.fetched, rememberCellCounts]);

	const { items, total } = mergePage({
		fetched: saved.fetched,
		total: saved.total,
		live: cellCounts,
		isDeleted: wasDeleted,
		page,
		search,
		filters: here,
		pageSize: SAVED_PAGE_SIZE,
	});
	// One that's just been moved out goes straight away.
	const shown = items.filter((c) => passes(c, here));
	useEffect(() => {
		onShown(shown);
	});

	// A delete can leave this page past the end - step back to the last one.
	const lastPage = clampPage(page, total, SAVED_PAGE_SIZE);
	const pastEnd = saved.status === "ready" && !saved.loadingMore && lastPage !== page;
	useEffect(() => {
		if (pastEnd) onPage(lastPage);
	});

	if (saved.status === "loading") return <li className="pn-meta gl-empty">Loading...</li>;
	if (saved.status === "error") return <li className="pn-meta gl-empty">Couldn't load them</li>;
	if (shown.length === 0) return <li className="pn-meta gl-empty">{saved.loadingMore ? "Loading..." : "Nothing in it yet"}</li>;
	return (
		<>
			{shown.map(row)}
			<GroupPager page={page} total={total} loading={saved.loadingMore} onPage={onPage} />
		</>
	);
}

export default CountGroupRows;
