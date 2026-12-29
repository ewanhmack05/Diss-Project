import { useAuthContext } from "../../../context/AuthContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useToastContext } from "../../../context/ToastContext";
import { useOpenCollection } from "../../realtime/useOpenCollection";
import { usePutText } from "../../realtime/usePutText";
import { textToPut } from "../../realtime/putText";
import { textAt } from "../../realtime/storedText";
import type { Seen } from "./seen";
import { restoredOps, type Restored } from "./history";
import { goBackPath, nameAfter, wentBackMessage, type Item } from "./itemVersions";

// name is what it's called once it's gone back.
type WentBack = { status: "done"; name: string | null } | { status: "changed" } | { status: "failed" };

// Puts one row back to a point on its timeline, for everyone: annotation-store
// does it, the row it answers with goes in the map and the Saved lists here,
// and everyone else gets an op. 'changed' means someone's changed it since you
// opened it, so nothing happened and the timeline wants loading again.
function useGoBackItem(): (item: Item, version: number, preview: Seen) => Promise<WentBack> {
	const { authFetch } = useAuthContext();
	const { collectionId } = useCollectionContext();
	const annotationStore = useAnnotationStoreContext();
	const cellCountStore = useCellCountStoreContext();
	// Moving to another collection while it's on its way mustn't put its row
	// in that one's lists.
	const { isOpen, sendOp } = useOpenCollection();
	const putText = usePutText();
	const { addToast } = useToastContext();

	return async (item, version, preview) => {
		let restored: Restored;
		let at: number | undefined;
		try {
			const response = await authFetch(`${annotationStore.baseUrl}${goBackPath(item, version, preview)}`, { method: "POST" });
			if (response.status === 409) {
				addToast("It's changed since you opened it - have another look", "info");
				return { status: "changed" };
			}
			if (!response.ok) throw new Error(String(response.status));
			restored = (await response.json()) as Restored;
			at = textAt(response);
		} catch {
			addToast("Couldn't put that back - try again", "error");
			return { status: "failed" };
		}

		if (isOpen(collectionId)) {
			const texts = [
				...textToPut("annotation", restored.changedAnnotations, restored.textWas),
				...textToPut("cellCount", restored.changedCellCounts ?? [], restored.textWas),
			];
			annotationStore.addRestored([...restored.annotations, ...restored.changedAnnotations], at);
			cellCountStore.addRestored([...restored.cellCounts, ...(restored.changedCellCounts ?? [])], at);
			// Forms first, so nobody's typing is saved on top of text their box
			// hasn't got yet.
			void Promise.allSettled(texts.map(putText)).then(() => restoredOps(restored, at).forEach(sendOp));
		}
		addToast(wentBackMessage(item.entity, item.name, restored), "success");
		return { status: "done", name: nameAfter(item.name, restored) };
	};
}

export default useGoBackItem;
