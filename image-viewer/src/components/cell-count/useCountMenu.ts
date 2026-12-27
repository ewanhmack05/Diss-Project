import { useCellCountGroupContext } from "../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useDialogContext } from "../../context/DialogContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import type { CellCount } from "../../interfaces/CellCount";
import { groupMenuItems, type MenuItem } from "../panel/menuItems";
import { useCopyText } from "../panel/useCopyText";
import { toggleViewedCellCountId } from "./CellCountView";
import { countMenuItems, foundCountItems, memberCountItems, recentCountItems, viewCountItem } from "./countMenus";

// One saved count's menus, wherever it's listed.
function useCountMenu() {
	const { viewedCellCountId, setViewedCellCountId, setSelectedCellCountId, deleteCellCount } = useCellCountStoreContext();
	const { groups, createGroup, moveToGroup } = useCellCountGroupContext();
	const { canEdit } = useCollectionContext();
	const { setPanelTab } = useToolbarContext();
	const { showDialog } = useDialogContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const copyText = useCopyText();

	const send =
		messaging === "off"
			? null
			: ({ id, label }: CellCount) => sendToSomeone({ label: label || "this cell count", pick: { kind: "cellCount", id } });
	const viewOf = ({ id, withAnnotation, locationX, locationY }: CellCount) => ({
		viewing: viewedCellCountId === id,
		// Nothing to draw without dots or a location.
		canView: withAnnotation && locationX !== null && locationY !== null,
		onView: () => setViewedCellCountId(toggleViewedCellCountId(viewedCellCountId, id)),
	});
	// The form's on the Saved tab, wherever it's opened from.
	const edit = ({ id }: CellCount) => {
		setSelectedCellCountId(id);
		setPanelTab("cellcount", "saved");
	};
	const confirmDelete = ({ id, label }: CellCount, onDelete = () => deleteCellCount(id)) =>
		showDialog({
			title: `Delete ${label}?`,
			message: "It'll be gone for everyone in this collection. It can be put back from the collection's history.",
			actions: [{ label: "Delete", variant: "danger", onClick: onDelete }, { label: "Cancel" }],
		});
	const groupItems = ({ id, groupId }: CellCount) =>
		groupMenuItems({
			groups,
			groupId,
			onMove: (next) => void moveToGroup([id], next).catch(() => {}),
			onNew: (name) => void createGroup(name, [id]).catch(() => {}),
		});
	const found = (cellCount: CellCount) => ({ ...viewOf(cellCount), onEdit: () => edit(cellCount) });

	// formDelete is the edit form's own delete, when it's in there.
	const menuFor = (cellCount: CellCount, onHistory: () => void, formDelete?: () => void): MenuItem[] =>
		countMenuItems({
			canEdit,
			first: formDelete ? viewCountItem(viewOf(cellCount)) : { label: "Edit", onSelect: () => edit(cellCount) },
			groupItems: groupItems(cellCount),
			onHistory,
			onSend: send && (() => send(cellCount)),
			onDelete: () => confirmDelete(cellCount, formDelete),
		});
	const foundMenu = (cellCount: CellCount) => foundCountItems(found(cellCount));
	const memberMenu = (cellCount: CellCount) => memberCountItems(found(cellCount), groupItems(cellCount));
	const recentMenu = (cellCount: CellCount) => recentCountItems(found(cellCount), cellCount.count, send && (() => send(cellCount)), copyText);

	return { menuFor, foundMenu, memberMenu, recentMenu, viewOf, send, edit };
}

export { useCountMenu };
