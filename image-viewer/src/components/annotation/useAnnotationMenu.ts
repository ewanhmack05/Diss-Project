import { useAnnotationGroupContext } from "../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useCellCountDrawContext } from "../../context/CellCountDrawContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useDrawContext } from "../../context/DrawContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import type { Annotation } from "../../interfaces/Annotation";
import { groupMenuItems, type MenuItem } from "../panel/menuItems";
import { annotationMenuItems, drawLike, foundMenuItems, memberMenuItems } from "./annotationMenus";
import { useDeleteAnnotations } from "./Select/useDeleteAnnotations";

interface MenuPlace {
	onHistory: () => void;
	// The edit form's own delete, when it's in there.
	formDelete?: () => void;
}

// One annotation's menus, wherever it's listed.
function useAnnotationMenu() {
	const { viewedAnnotationId, setViewedAnnotationId, setSelectedAnnotationId, goToSaved, updateMany } = useAnnotationStoreContext();
	const { groups, createGroup } = useAnnotationGroupContext();
	const { canEdit } = useCollectionContext();
	const { counting } = useCellCountDrawContext();
	const { setActiveTool, setColour, setLineThickness, setLineStyle } = useDrawContext();
	const { setPanelTab } = useToolbarContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const deleteAnnotations = useDeleteAnnotations();

	const openDraw = () => {
		setSelectedAnnotationId(null);
		setViewedAnnotationId(null);
		setPanelTab("annotations", "free-form");
	};
	const send =
		messaging === "off"
			? null
			: ({ id, label }: Annotation) => sendToSomeone({ label: label || "this annotation", pick: { kind: "annotations", ids: [id] } });
	const groupItems = ({ id, groupId }: Annotation) =>
		groupMenuItems({
			groups,
			groupId,
			onMove: (next) => updateMany([id], { groupId: next }),
			onNew: (name) => void createGroup(name, [id]).catch(() => {}),
		});

	const menuFor = (annotation: Annotation, { onHistory, formDelete }: MenuPlace): MenuItem[] =>
		annotationMenuItems({
			canEdit,
			inForm: !!formDelete,
			counting,
			groupItems: groupItems(annotation),
			onEdit: () => setSelectedAnnotationId(annotation.id),
			onRecolour: (colour) => updateMany([annotation.id], { colour }),
			onDraw: () => drawLike(annotation, { setActiveTool, setColour, setLineThickness, setLineStyle, openDraw }),
			onHistory,
			onSend: send && (() => send(annotation)),
			onDelete: formDelete ?? (() => deleteAnnotations([annotation.id])),
		});

	// From the Groups tab. Editing one goes to its row too, so Back lands on it.
	const openInSaved = (id: string, editing: boolean) => {
		setSelectedAnnotationId(editing ? id : null);
		goToSaved(id);
		setPanelTab("annotations", "saved");
	};
	const found = (id: string) => {
		const viewing = viewedAnnotationId === id;
		return { viewing, onView: () => setViewedAnnotationId(viewing ? null : id), onShow: () => openInSaved(id, false) };
	};
	const foundMenu = (id: string) => foundMenuItems(found(id));
	const memberMenu = (annotation: Annotation) =>
		memberMenuItems({
			...found(annotation.id),
			onEdit: () => openInSaved(annotation.id, true),
			groupItems: groupItems(annotation),
			onDelete: () => deleteAnnotations([annotation.id]),
		});

	return { menuFor, foundMenu, memberMenu, send };
}

export { useAnnotationMenu };
