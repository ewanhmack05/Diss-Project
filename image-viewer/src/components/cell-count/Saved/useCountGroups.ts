import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import type { CellCountGroup } from "../../../interfaces/CellCountGroup";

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

// Sending a whole group - null with messaging off.
function useSendGroup() {
	const { status, sendToSomeone } = useMessagingContext();
	if (status === "off") return null;
	return (group: CellCountGroup) => sendToSomeone({ label: `Group: ${group.name}`, pick: { kind: "cellCountGroup", id: group.id } });
}

export { plural, useDeleteGroup, useSendGroup };
