import { useEffect, useRef, useState } from "react";
import { useAuthContext } from "../../../context/AuthContext";
import { filterKey, filterParams, type SavedFilters } from "../../saved/filters";
import { isFiltered } from "../../saved/paging";
import type { GroupCount } from "./savedGroups";

interface GroupCounts {
	counts: GroupCount[];
	// What the store was asked - the list goes by these, so a search that's
	// still on its way doesn't change which groups show.
	filtered: boolean;
	at: number;
	asked: number;
	status: "loading" | "ready" | "error";
	loadingMore: boolean;
}

const LOADING: GroupCounts = { counts: [], filtered: false, at: -1, asked: -1, status: "loading", loadingMore: false };
// Same as useSavedPage - typing settles before the store's asked.
const SETTLE_MS = 250;

// How many saved counts are in each group, with the list's search and
// filters. Counts aren't all loaded here, so the store works it out.
function useGroupCounts(baseUrl: string, collectionId: string | null, search: string, filters: SavedFilters, revision: number): GroupCounts {
	const { authFetch } = useAuthContext();
	const [state, setState] = useState<GroupCounts & { collectionId: string | null }>({ ...LOADING, collectionId: null });
	const key = filterKey(filters);
	const previousRef = useRef<string | null>(null);

	useEffect(() => {
		if (collectionId === null) return;
		let cancelled = false;
		// Only typing and a burst of saves wait.
		const asking = `${collectionId} ${key}`;
		const immediate = previousRef.current !== asking;
		previousRef.current = asking;
		const timer = setTimeout(
			() => {
				setState((current) => ({ ...current, loadingMore: true }));
				const picked = JSON.parse(key) as SavedFilters;
				const query = new URLSearchParams({ collectionId });
				if (search.trim()) query.set("search", search.trim());
				filterParams(picked, query);
				const answer = { collectionId, filtered: isFiltered(search, picked), at: revision, asked: performance.now(), loadingMore: false };
				authFetch(`${baseUrl}/cellcounts/groups?${query}`)
					.then((response) => {
						if (!response.ok) throw new Error(String(response.status));
						return response.json() as Promise<GroupCount[]>;
					})
					.then((counts) => {
						if (!cancelled) setState({ ...answer, counts, status: "ready" });
					})
					.catch(() => {
						if (!cancelled) setState({ ...answer, counts: [], status: "error" });
					});
			},
			immediate ? 0 : SETTLE_MS,
		);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [baseUrl, collectionId, search, key, revision, authFetch]);

	// Never another collection's.
	return state.collectionId === collectionId ? state : LOADING;
}

export default useGroupCounts;
