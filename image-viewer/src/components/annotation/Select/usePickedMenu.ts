import { useAnnotationSelectContext } from "../../../context/AnnotationSelectContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import type { MenuItem } from "../../panel/menuItems";
import { pickedMenuItems } from "../annotationMenus";
import { plural, useDeleteAnnotations } from "./useDeleteAnnotations";

// The menu for everything picked. clears is whether it has Clear picks.
function usePickedMenu(clears: boolean): MenuItem[] {
	const { selectedIds, clear } = useAnnotationSelectContext();
	const { annotations, updateMany } = useAnnotationStoreContext();
	const { showDialog } = useDialogContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const deleteAnnotations = useDeleteAnnotations();
	const ids = [...selectedIds];

	const confirmDelete = () =>
		showDialog({
			title: `Delete ${plural(ids.length)}?`,
			message: "They'll be gone for everyone in this collection. You'll have a few seconds to undo it.",
			actions: [
				{
					label: "Delete",
					variant: "danger",
					onClick: () => deleteAnnotations(ids),
				},
				{ label: "Cancel" },
			],
		});

	return pickedMenuItems({
		count: ids.length,
		inAGroup: annotations.filter((a) => a.groupId && selectedIds.has(a.id)).length,
		onSend: messaging === "off" ? null : () => sendToSomeone({ label: plural(ids.length), pick: { kind: "annotations", ids } }),
		onUngroup: () => updateMany(ids, { groupId: null }),
		onClear: clears ? clear : null,
		onDelete: confirmDelete,
	});
}

export { usePickedMenu };
