import { useGroupRequest } from "../../../context/ToolbarContext";
import { useState } from "react";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import type { CellCount } from "../../../interfaces/CellCount";
import { NO_FILTERS, NO_GROUP } from "../../saved/filters";
import useSavedPage from "../../saved/useSavedPage";
import { GroupLookup, GroupManager, GroupMembers, type ManagedGroup, type Member } from "../../panel/GroupManager";
import { mostUsedColour } from "../../panel/grouping";
import { countSummary } from "../CellCountDots";
import CellCountColourSwatch from "../CellCountColourSwatch";
import { CountGroupPage } from "./CountGroups";
import CountPickedActions from "./CountPickedActions";
import { currentPicks, mainColour } from "./savedGroups";
import { useDeleteGroup, useSendGroup } from "./useCountGroups";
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
	if (page.status === "loading") return <p className="pn-meta gm-note">Loading...</p>;
	if (page.status === "error") return <p className="pn-meta gm-note">Couldn't load them</p>;
	return (
		<GroupMembers
			members={page.fetched.map(asMember)}
			more={Math.max(page.total - page.fetched.length, 0)}
			onRemove={groupKey === NO_GROUP ? undefined : (id) => moveToGroup([id], null).catch(() => {})}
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
			status={page.loadingMore ? "loading" : page.status}
			noun="count"
		/>
	);
}

// Cell Count's Groups tab, built the same as the annotations one: what's
// picked, then every group to show, fill, rename or delete. Counts are picked
// in Saved - they can't be picked on the map the way annotations can.
function CountGroupsTab({ picks, onSaved }: { picks: CountPicks; onSaved: () => void }) {
	const { cellCounts, wasDeleted, shownGroups, toggleShownGroup, loadingGroups, total } = useCellCountStoreContext();
	const { groups, createGroup, updateGroup, moveToGroup } = useCellCountGroupContext();
	const confirmDelete = useDeleteGroup();
	const sendGroup = useSendGroup();
	const [pageOf, setPageOf] = useState<string | null>(null);
	useGroupRequest("cellcount", setPageOf);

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
			menu: sendGroup ? [{ label: "Send", disabled: g.count === 0, onSelect: () => sendGroup(g) }] : [],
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
			count: Math.max((total ?? 0) - grouped, 0),
			eye: eyeFor(NO_GROUP, "Ungrouped"),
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
