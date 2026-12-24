import { UNDO_DELETE_MS, useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useToastContext } from "../../../context/ToastContext";
import { plural } from "../annotationMenus";

// Deletes them straight away, with a toast to undo it.
function useDeleteAnnotations() {
	const { deleteMany } = useAnnotationStoreContext();
	const { addToast } = useToastContext();
	return (ids: string[]) => {
		const undo = deleteMany(ids);
		if (!undo) return;
		addToast(`Deleted ${plural(ids.length)}`, "success", {
			actions: [{ label: "Undo", primary: true, onClick: undo }],
			duration: UNDO_DELETE_MS - 500,
		});
	};
}

export { plural, useDeleteAnnotations };
