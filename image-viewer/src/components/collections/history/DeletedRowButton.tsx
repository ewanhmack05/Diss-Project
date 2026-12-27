import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { deletedRowItems } from "../collectionMenus";
import { deletedRowText, type DeletedRow } from "./changes";
import { isItemEntity, type Item } from "./itemVersions";

// One row a change deleted - a link to its timeline, or just its name if it's
// something that hasn't got one.
function DeletedRowButton({ row, onOpenItem, onBringBack }: { row: DeletedRow; onOpenItem: (item: Item) => void; onBringBack: ((item: Item) => void) | null }) {
	const copyText = useCopyText();
	const { entity, id, name } = row;
	const item = isItemEntity(entity) ? { entity, id, name } : null;
	const { onContextMenu, popup } = useRightClickMenu(
		`Options for ${deletedRowText(row)}`,
		deletedRowItems(row, item && onBringBack && (() => onBringBack(item)), copyText),
	);
	return (
		<>
			{item ? (
				<button type="button" className="history-deleted-row" onClick={() => onOpenItem(item)} onContextMenu={onContextMenu}>
					{deletedRowText(row)}
				</button>
			) : (
				<span className="history-deleted-row plain" onContextMenu={onContextMenu}>
					{deletedRowText(row)}
				</span>
			)}
			{popup}
		</>
	);
}

export default DeletedRowButton;
