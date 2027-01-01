import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { deletedRowItems } from "../collectionMenus";
import { deletedRowText, type DeletedRow } from "./changes";
import { isItemEntity, type Item } from "./itemVersions";
import { censorText } from "../../../textFilter";

// One row a change deleted - a link to its timeline, or just its name if it's
// something that hasn't got one.
function DeletedRowButton({ row, onOpenItem, onBringBack }: { row: DeletedRow; onOpenItem: (item: Item) => void; onBringBack: ((item: Item) => void) | null }) {
	const copyText = useCopyText();
	const { entity, id, name } = row;
	const text = censorText(deletedRowText(row));
	const item = isItemEntity(entity) ? { entity, id, name } : null;
	const { onContextMenu, popup } = useRightClickMenu(
		`Options for ${text}`,
		deletedRowItems(row, item && onBringBack && (() => onBringBack(item)), copyText),
	);
	return (
		<>
			{item ? (
				<button type="button" className="history-deleted-row" onClick={() => onOpenItem(item)} onContextMenu={onContextMenu}>
					{text}
				</button>
			) : (
				<span className="history-deleted-row plain" onContextMenu={onContextMenu}>
					{text}
				</span>
			)}
			{popup}
		</>
	);
}

export default DeletedRowButton;
