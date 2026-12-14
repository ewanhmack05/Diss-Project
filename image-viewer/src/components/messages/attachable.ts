// What the attach menu offers and what each thing in it is called - the
// menu itself is SendMenu.tsx. Everything that can be sent is here, as well
// as by Send where it's saved.

import type { Annotation } from "../../interfaces/Annotation";
import type { CellCount } from "../../interfaces/CellCount";
import type { Staged } from "./messages";

// A list to pick one thing from, opened from the top of the menu.
type SendList = "annotations" | "annotationGroups" | "cellCounts" | "cellCountGroups" | "tags";

interface SendMenuState {
	// The collection you're working in - nothing in it to send without one.
	hasCollection: boolean;
	// Hosting a session that's still going, in a direct chat - asking people
	// already in it, in its own chat, would be pointless.
	canInvite: boolean;
	annotationGroups: number;
	cellCountGroups: number;
}

interface SendMenuItem {
	// What it does: stage it straight away, or open a list to pick from.
	id: "area" | "invite" | "collection" | SendList;
	label: string;
	// Why it can't be picked, when it can't.
	off: string | null;
}

const LIST_TITLES: Record<SendList, string> = {
	annotations: "An annotation",
	annotationGroups: "A group of annotations",
	cellCounts: "A cell count",
	cellCountGroups: "A group of cell counts",
	tags: "Slides with a tag",
};

// Top to bottom: where you are, then what's in your collection from the
// smallest thing to all of it, then slides and the session.
function sendMenuItems(state: SendMenuState): SendMenuItem[] {
	const noCollection = state.hasCollection ? null : "Nothing's open to send from yet";
	const items: SendMenuItem[] = [
		{ id: "area", label: "The area you're looking at", off: null },
		{ id: "annotations", label: `${LIST_TITLES.annotations}…`, off: noCollection },
		{
			id: "annotationGroups",
			label: `${LIST_TITLES.annotationGroups}…`,
			off: noCollection ?? (state.annotationGroups === 0 ? "No annotation groups here yet" : null),
		},
		{ id: "cellCounts", label: `${LIST_TITLES.cellCounts}…`, off: noCollection },
		{
			id: "cellCountGroups",
			label: `${LIST_TITLES.cellCountGroups}…`,
			off: noCollection ?? (state.cellCountGroups === 0 ? "No cell count groups here yet" : null),
		},
		{ id: "collection", label: "Everything in this collection", off: noCollection },
		{ id: "tags", label: `${LIST_TITLES.tags}…`, off: null },
	];
	if (state.canInvite) items.push({ id: "invite", label: "An invite to your session", off: null });
	return items;
}

// An annotation in a list - its label, or what it is and who drew it.
function annotationText(annotation: Pick<Annotation, "label" | "shape" | "createdByName">): string {
	if (annotation.label.trim()) return annotation.label.trim();
	const shape = annotation.shape.charAt(0).toUpperCase() + annotation.shape.slice(1);
	return annotation.createdByName ? `${shape} by ${annotation.createdByName}` : shape;
}

function cellCountText(cellCount: Pick<CellCount, "label" | "count" | "createdByName">): string {
	const label = cellCount.label.trim() || (cellCount.createdByName ? `Count by ${cellCount.createdByName}` : "Cell count");
	return `${label} - ${cellCount.count.toLocaleString("en-GB")} cell${cellCount.count === 1 ? "" : "s"}`;
}

// What goes on the message for each - the same as Send where it's saved.
const staged = {
	annotation: (annotation: Pick<Annotation, "id" | "label">): Staged => ({
		label: annotation.label.trim() || "this annotation",
		pick: { kind: "annotations", ids: [annotation.id] },
	}),
	annotationGroup: (group: { id: string; name: string }): Staged => ({ label: `Group: ${group.name}`, pick: { kind: "group", id: group.id } }),
	cellCount: (cellCount: Pick<CellCount, "id" | "label">): Staged => ({
		label: cellCount.label.trim() || "this cell count",
		pick: { kind: "cellCount", id: cellCount.id },
	}),
	cellCountGroup: (group: { id: string; name: string }): Staged => ({
		label: `Group: ${group.name}`,
		pick: { kind: "cellCountGroup", id: group.id },
	}),
	collection: (name: string | null): Staged => ({ label: name ? `All of ${name}` : "Everything in this collection", pick: { kind: "collection" } }),
	tag: (tag: { tag: string; slideIds: string[] }): Staged => ({ label: `Tag: ${tag.tag}`, slideTag: { tag: tag.tag, slideIds: tag.slideIds } }),
};

// The groups and tags whose name has every word typed, in any case.
function matching<T>(items: T[], search: string, name: (item: T) => string): T[] {
	const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return items.filter((item) => words.every((word) => name(item).toLowerCase().includes(word)));
}

export { LIST_TITLES, annotationText, cellCountText, matching, sendMenuItems, staged };
export type { SendList, SendMenuItem, SendMenuState };
