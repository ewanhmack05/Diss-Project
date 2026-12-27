import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import { useToastContext } from "../../../context/ToastContext";
import type { CellCountGroup } from "../../../interfaces/CellCountGroup";
import type { MenuItem } from "../../panel/menuItems";
import { groupMapItem } from "../countMenus";

const plural = (n: number) => `${n} ${n === 1 ? "count" : "counts"}`;

function useDeleteGroup() {
	const { deleteGroup } = useCellCountGroupContext();
	const { showDialog } = useDialogContext();
	return (group: CellCountGroup, then?: () => void) =>
		showDialog({
			title: `Delete ${group.name}?`,
			message: group.count > 0 ? `The ${plural(group.count)} in it stay - they just won't be in a group.` : "It's empty, so nothing else changes.",
			actions: [
				{
					label: "Delete group",
					variant: "danger",
					onClick: () =>
						deleteGroup(group.id)
							.then(then)
							.catch(() => {}),
				},
				{ label: "Cancel" },
			],
		});
}

function useMergeGroup() {
	const { mergeGroup } = useCellCountGroupContext();
	const { showDialog } = useDialogContext();
	return (group: CellCountGroup, into: CellCountGroup, then?: () => void) =>
		showDialog({
			title: `Merge ${group.name} into ${into.name}?`,
			message: `${group.count > 0 ? `Its ${plural(group.count)} move into ${into.name}, and ${group.name} goes.` : `${group.name} goes.`} Any notes are kept. You can put it back from History.`,
			actions: [
				{
					label: "Merge",
					variant: "accent",
					onClick: () =>
						mergeGroup(group.id, into.id)
							.then(then)
							.catch(() => {}),
				},
				{ label: "Cancel" },
			],
		});
}

// Drawing a whole group, for a menu. Says so, as there's no eye for it there
// and its dots could be anywhere on the slide. key is as in shownGroups.
function useGroupMapItem(): (key: string, name: string, empty: boolean) => MenuItem {
	const { shownGroups, toggleShownGroup } = useCellCountStoreContext();
	const { addToast } = useToastContext();
	return (key, name, empty) => {
		const shown = shownGroups.has(key);
		return groupMapItem(shown, empty, () => {
			toggleShownGroup(key);
			addToast(shown ? `${name} is off the map` : `${name} is on the map`, "success");
		});
	};
}

// Sending a whole group - null with messaging off.
function useSendGroup() {
	const { status, sendToSomeone } = useMessagingContext();
	if (status === "off") return null;
	return (group: CellCountGroup) => sendToSomeone({ label: `Group: ${group.name}`, pick: { kind: "cellCountGroup", id: group.id } });
}

export { plural, useDeleteGroup, useGroupMapItem, useMergeGroup, useSendGroup };
