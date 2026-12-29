import { seenQuery } from "./seen";

// Putting a whole collection back to how it was just after a change, as
// annotation-store's History/CollectionRollback.cs does it, and the wording.

interface RollbackCounts {
	back: number;
	changed: number;
	gone: number;
}

// What GET and POST /changesets/{id}/rollback answer.
interface RollbackView {
	annotations: RollbackCounts;
	groups: RollbackCounts;
	cellCounts: RollbackCounts;
	// The collection's newest entry, to send back with the rollback.
	latest: number | null;
	// What was there when it was worked out, to send back as well.
	seen: string;
	entriesWalked: number;
	fromSnapshot: boolean;
}

const number = (n: number) => n.toLocaleString("en-GB");

function plural(n: number, one: string, many: string): string {
	return `${number(n)} ${n === 1 ? one : many}`;
}

function previewPath(changeSetId: string): string {
	return `/changesets/${encodeURIComponent(changeSetId)}/rollback`;
}

// From the preview you were looking at - if anything's changed since the store
// says so, rather than undoing something you haven't seen.
function rollbackPath(changeSetId: string, preview: Pick<RollbackView, "latest" | "seen">): string {
	return `${previewPath(changeSetId)}?${seenQuery(preview)}`;
}

// A deleted collection is never the one you're in. Who can is the same as for
// putting a change back - see canRestore.
function canRollBack({ what }: { what: string }, canEdit: boolean): boolean {
	return canEdit && what !== "delete collection";
}

// One line for each kind of row and thing that'd happen to it.
function rollbackLines({ annotations, groups, cellCounts }: Pick<RollbackView, "annotations" | "groups" | "cellCounts">): string[] {
	const kinds: [RollbackCounts, string, string][] = [
		[annotations, "annotation", "annotations"],
		[groups, "group", "groups"],
		[cellCounts, "cell count", "cell counts"],
	];
	return kinds.flatMap(([counts, one, many]) => [
		...(counts.back > 0 ? [`${plural(counts.back, one, many)} ${counts.back === 1 ? "comes" : "come"} back`] : []),
		...(counts.changed > 0
			? [`${plural(counts.changed, one, many)} ${counts.changed === 1 ? "goes" : "go"} back how ${counts.changed === 1 ? "it was" : "they were"}`]
			: []),
		...(counts.gone > 0 ? [`${plural(counts.gone, one, many)} added since ${counts.gone === 1 ? "is" : "are"} taken out`] : []),
	]);
}

function nothingToDo(view: Pick<RollbackView, "annotations" | "groups" | "cellCounts">): boolean {
	return rollbackLines(view).length === 0;
}

// Said above the button, so it's clear what happens before it does.
const ROLLBACK_NOTE = "Undoes every change since, for everyone. Can be undone. Adjustments, the name, people and links stay.";

export { canRollBack, nothingToDo, previewPath, rollbackLines, rollbackPath, ROLLBACK_NOTE };
export type { RollbackCounts, RollbackView };
