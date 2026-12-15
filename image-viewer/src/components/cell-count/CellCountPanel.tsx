import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { useCellCountDrawContext } from "../../context/CellCountDrawContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import PresenterNote from "../realtime/PresenterNote";
import { useState } from "react";
import { savedTabLabel, type ListTotal } from "../saved/useSavedTotal";
import { PanelActions, usePanelLayout } from "../panel/PanelContext";
import CellCounter from "./CellCounter/CellCounter";
import SavedCountList from "./Saved/SavedCountList";
import CountGroupsTab from "./Saved/CountGroupsTab";
import useCountPicks from "./Saved/useCountPicks";
import "./CellCountPanel.css";

type CellCountTab = "new" | "groups" | "saved";

function CellCountPanel() {
	const { total, setSelectedCellCountId, setViewedCellCountId } = useCellCountStoreContext();
	const { canEdit } = useCollectionContext();
	// In the toolbar's context so Present can follow the host's tab.
	const { panelTabs, setPanelTab } = useToolbarContext();
	const tab = (panelTabs.cellcount ?? "new") as CellCountTab;
	const setTab = (next: CellCountTab) => setPanelTab("cellcount", next);
	const { pending } = useCellCountDrawContext();
	// The Saved list's own count while it's open - it follows the search and
	// filters, and takes deletes off straight away.
	const [listTotal, setListTotal] = useState<ListTotal | null>(null);

	const shownTab = canEdit ? tab : "saved";
	const picks = useCountPicks();
	// Docked along the top or bottom, the tabs sit in the header to save height.
	const wide = usePanelLayout().startsWith("wide");
	const tabs = (
		<div className="pn-seg" role="group" aria-label="Cell count">
			{canEdit && (
				<button
					type="button"
					aria-pressed={shownTab === "new"}
					onClick={() => {
						// Selection and viewing are shared context state - leaving Saved
						// drops both, so coming back reopens the plain list and the map
						// doesn't keep showing a count you've left behind.
						setSelectedCellCountId(null);
						setViewedCellCountId(null);
						// Picks are for grouping, which New has nothing to do with.
						picks.clear();
						setTab("new");
					}}
				>
					New
				</button>
			)}
			{canEdit && (
				<button
					type="button"
					aria-pressed={shownTab === "groups"}
					disabled={!!pending}
					title={pending ? "Save or recount first" : undefined}
					onClick={() => {
						setSelectedCellCountId(null);
						setTab("groups");
					}}
				>
					Groups
				</button>
			)}
			<button
				type="button"
				aria-pressed={shownTab === "saved"}
				disabled={!!pending}
				title={pending ? "Save or recount first" : undefined}
				onClick={() => setTab("saved")}
			>
				{savedTabLabel(total, shownTab === "saved" ? listTotal : null)}
			</button>
		</div>
	);
	return (
		<div className="cc-panel">
			{wide ? <PanelActions>{tabs}</PanelActions> : <div className="cc-tabs">{tabs}</div>}
			<PresenterNote panel="cellcount" />
			{shownTab === "new" ? (
				<CellCounter />
			) : shownTab === "groups" ? (
				<CountGroupsTab picks={picks} onSaved={() => setTab("saved")} />
			) : (
				<SavedCountList onTotal={setListTotal} picks={canEdit ? picks : undefined} />
			)}
		</div>
	);
}

export default CellCountPanel;
