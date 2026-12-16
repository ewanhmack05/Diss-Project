import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useDrawContext } from "../../context/DrawContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import PresenterNote from "../realtime/PresenterNote";
import { useState } from "react";
import { savedTabLabel, type ListTotal } from "../saved/useSavedTotal";
import { PanelActions, usePanelLayout } from "../panel/PanelContext";
import MoreMenu from "../panel/MoreMenu";
import FreeForm from "./FreeForm/FreeForm";
import SavedAnnotationList from "./Saved/SavedAnnotationList";
import SelectTab from "./Select/SelectTab";
import "./AnnotationsPanel.css";

type AnnotationsTab = "free-form" | "select" | "saved";

function AnnotationsPanel() {
	const { total, status, setSelectedAnnotationId, setViewedAnnotationId } = useAnnotationStoreContext();
	const { canEdit } = useCollectionContext();
	// In the toolbar's context so Present can follow the host's tab.
	const { panelTabs, setPanelTab, openTool } = useToolbarContext();
	const tab = (panelTabs.annotations ?? "free-form") as AnnotationsTab;
	const { pending } = useDrawContext();
	// The Saved list's own count while it's open - it follows the search and
	// filters, and takes deletes off straight away.
	const [listTotal, setListTotal] = useState<ListTotal | null>(null);

	// Viewers can't draw or pick, so they get the Saved list.
	const shownTab = canEdit ? tab : "saved";

	// Selection and viewing are shared context state (so the map can pan to
	// them) - leaving Saved for Draw or Select drops both, or coming back
	// reopens straight into whatever was last edited, and the halo stays on
	// one you've left behind.
	const leaveSaved = (next: AnnotationsTab) => {
		setSelectedAnnotationId(null);
		setViewedAnnotationId(null);
		setPanelTab("annotations", next);
	};

	// Docked along the top or bottom, the tabs sit in the header to save height.
	const wide = usePanelLayout().startsWith("wide");
	// Viewers only get Saved - still shown, for its count.
	const tabs = (
		<div className="pn-seg an-tabs" role="group" aria-label="Annotations">
			{canEdit && (
				<button type="button" aria-pressed={shownTab === "free-form"} onClick={() => leaveSaved("free-form")}>
					Draw
				</button>
			)}
			{canEdit && (
				<button type="button" aria-pressed={shownTab === "select"} disabled={!!pending} onClick={() => leaveSaved("select")}>
					Groups
				</button>
			)}
			<button type="button" aria-pressed={shownTab === "saved"} disabled={!!pending} onClick={() => setPanelTab("annotations", "saved")}>
				{savedTabLabel(total, shownTab === "saved" ? listTotal : null)}
			</button>
		</div>
	);

	return (
		<div className="an-panel">
			<PanelActions>
				<MoreMenu label="More annotation options" items={[{ label: "Open Collections panel", onSelect: () => openTool("collections") }]} />
			</PanelActions>
			{wide ? <PanelActions>{tabs}</PanelActions> : tabs}
			<div className="an-note">
				<PresenterNote panel="annotations" />
				{/* The Saved list says so itself. */}
				{status === "loading" && shownTab !== "saved" && <p className="pn-note">Loading saved annotations...</p>}
			</div>
			{shownTab === "free-form" ? <FreeForm /> : shownTab === "select" ? <SelectTab /> : <SavedAnnotationList onTotal={setListTotal} />}
		</div>
	);
}

export default AnnotationsPanel;
