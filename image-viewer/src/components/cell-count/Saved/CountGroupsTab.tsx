import { useEffect, useState } from "react";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import type { CellCount } from "../../../interfaces/CellCount";
import { NO_FILTERS, NO_GROUP } from "../../saved/filters";
import useSavedPage from "../../saved/useSavedPage";
import { GroupLookup, GroupManager, GroupMembers, type ManagedGroup, type Member } from "../../panel/GroupManager";
import { mostUsedColour } from "../../panel/grouping";
import { mergeMenuItems, type MenuItem } from "../../panel/menuItems";
import { countSummary } from "../CellCountDots";
import CellCountColourSwatch from "../CellCountColourSwatch";
import { countManagedItems, togglesForOnly } from "../countMenus";
import { useCountMenu } from "../useCountMenu";
import { CountGroupPage } from "./CountGroups";
import CountPickedActions from "./CountPickedActions";
import { currentPicks, mainColour } from "./savedGroups";
import { useDeleteGroup, useMergeGroup, useSendGroup } from "./useCountGroups";
import type { CountPicks } from "./useCountPicks";
import "./SavedCountList.css";

// How many of a group's counts it lists, and how many a lookup offers.
const MEMBERS_SHOWN = 20;
const LOOKUP_SHOWN = 8;

const asMember = (c: CellCount): Member => ({
	id: c.id,
	glyph: <CellCountColourSwatch breakdown={countSummary(c).colours} className="cc-swatch" />,
	name: c.label,
	meta: c.count.toLocaleString(),
});

// A member's menu, from the store's copy of it - which it's given here, so View
// and Edit find it.
function useMemberMenu(fetched: CellCount[], menuFor: (cellCount: CellCount) => MenuItem[]) {
	const { cellCounts, rememberCellCounts } = useCellCountStoreContext();
	useEffect(() => {
		rememberCellCounts(fetched);
	}, [fetched, rememberCellCounts]);
	return (id: string) => {
		const cellCount = cellCounts.find((c) => c.id === id);
		return cellCount ? menuFor(cellCount) : [];
	};
}

// Counts aren't all loaded, so a group's own are asked for when it's opened.
function CountMembers({ groupKey }: { groupKey: string }) {
	const { baseUrl, revision } = useCellCountStoreContext();
	const { collectionId } = useCollectionContext();
	const { moveToGroup } = useCellCountGroupContext();
	const page = useSavedPage<CellCount>({
		baseUrl,
		path: "cellcounts",
		collectionId,
		page: 0,
		pageSize: MEMBERS_SHOWN,
		search: "",
		filters: { ...NO_FILTERS, groups: [groupKey] },
		revision,
	});
	const menu = useMemberMenu(page.fetched, useCountMenu().memberMenu);
	if (page.status === "loading") return <p className="pn-meta gm-note">Loading...</p>;
	if (page.status === "error") return <p className="pn-meta gm-note">Couldn't load them</p>;
	return (
		<GroupMembers
			members={page.fetched.map(asMember)}
			more={Math.max(page.total - page.fetched.length, 0)}
			onRemove={groupKey === NO_GROUP ? undefined : (id) => moveToGroup([id], null).catch(() => {})}
			menu={menu}
			noun="count"
		/>
	);
}

function CountLookup({ groupId }: { groupId: string }) {
	const { baseUrl, revision } = useCellCountStoreContext();
	const { collectionId } = useCollectionContext();
	const { moveToGroup } = useCellCountGroupContext();
	const [search, setSearch] = useState("");
	// Searched on the server, like the Saved list - most counts aren't loaded.
	const page = useSavedPage<CellCount>({ baseUrl, path: "cellcounts", collectionId, page: 0, pageSize: LOOKUP_SHOWN * 2, search, revision });
	const menu = useMemberMenu(page.fetched, useCountMenu().foundMenu);
	const results = search.trim()
		? page.fetched
				.filter((c) => c.groupId !== groupId)
				.slice(0, LOOKUP_SHOWN)
				.map(asMember)
		: [];
	return (
		<GroupLookup
			search={search}
			onSearch={setSearch}
			results={results}
			onAdd={(id) => moveToGroup([id], groupId).catch(() => {})}
			menu={menu}
			status={page.loadingMore ? "loading" : page.status}
			noun="count"
		/>
	);
}

// Cell Count's Groups tab, built the same as the annotations one: what's
// picked, then every group to show, fill, rename or delete. Counts are picked
// in Saved - they can't be picked on the map the way annotations can.
function CountGroupsTab({ picks, onSaved }: { picks: CountPicks; onSaved: () => void }) {
	const { cellCounts, wasDeleted, shownGroups, toggleShownGroup, loadingGroups, total, setViewedCellCountId } = useCellCountStoreContext();
	const { groups, createGroup, updateGroup, moveToGroup } = useCellCountGroupContext();
	const confirmDelete = useDeleteGroup();
	const confirmMerge = useMergeGroup();
	const sendGroup = useSendGroup();
	const [pageOf, setPageOf] = useState<string | null>(null);

	const pageGroup = groups.find((g) => g.id === pageOf);
	if (pageGroup) return <CountGroupPage group={pageGroup} onBack={() => setPageOf(null)} onShow={onSaved} />;

	const picked = currentPicks(picks.picked.values(), cellCounts, wasDeleted);
	const ids = picked.map((c) => c.id);
	const grouped = groups.reduce((sum, g) => sum + g.count, 0);

	const eyeFor = (key: string, name: string) => {
		const on = shownGroups.has(key);
		const loading = loadingGroups.has(key);
		return {
			on,
			onToggle: () => toggleShownGroup(key),
			label: loading ? `Loading ${name}` : on ? `Stop drawing ${name}` : `Draw every count in ${name}`,
		};
	};

	const onlyThis = (key: string) => {
		for (const other of togglesForOnly(shownGroups, key)) toggleShownGroup(other);
		// One being viewed is drawn as well as the groups.
		setViewedCellCountId(null);
	};
	const looseCount = Math.max((total ?? 0) - grouped, 0);

	const managed: ManagedGroup[] = [
		...groups.map((g): ManagedGroup => ({
			id: g.id,
			name: g.name,
			colour: mostUsedColour(
				cellCounts.filter((c) => c.groupId === g.id),
				(c) => mainColour(countSummary(c).colours),
			),
			count: g.count,
			eye: eyeFor(g.id, g.name),
			onAddPicked: () => moveToGroup(ids, g.id).then(picks.clear, () => {}),
			menu: countManagedItems(g.count === 0, () => onlyThis(g.id), sendGroup && (() => sendGroup(g))),
			merge: mergeMenuItems(
				groups.filter((other) => other.id !== g.id),
				(into) => confirmMerge(g, into),
			),
			onRename: (name) => updateGroup(g.id, { name }),
			onOpen: () => setPageOf(g.id),
			onDelete: () => confirmDelete(g),
			body: (
				<>
					<CountMembers groupKey={g.id} />
					<CountLookup groupId={g.id} />
				</>
			),
		})),
		{
			id: null,
			name: "Ungrouped",
			colour: null,
			count: looseCount,
			eye: eyeFor(NO_GROUP, "Ungrouped"),
			menu: countManagedItems(looseCount === 0, () => onlyThis(NO_GROUP), null),
			body: <CountMembers groupKey={NO_GROUP} />,
		},
	];

	return (
		<>
			<div className="cc-list-scroll themed-scroll">
				<section className="pn-sec">
					<div className="cc-line">
						<span className="cc-picked-count pn-num">{ids.length > 0 ? `${ids.length.toLocaleString()} picked` : "Nothing picked"}</span>
						<button type="button" className="pn-btn" disabled={ids.length === 0} onClick={picks.clear}>
							Clear
						</button>
					</div>
					{ids.length === 0 && <p className="pn-meta cc-pick-hint">Tick counts in Saved to pick them</p>}
				</section>
				<GroupManager groups={managed} picked={ids.length} onCreate={(name) => createGroup(name, ids).then(picks.clear)} noun="group" />
			</div>
			{ids.length > 0 && <CountPickedActions picked={picked} onClear={picks.clear} />}
		</>
	);
}

export default CountGroupsTab;
