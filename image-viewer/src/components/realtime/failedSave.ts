import type { AnnotationOp } from "./realtime";

// Saves show straight away and go out to everyone before annotation-store has
// answered. When it turns one down, this is the op that puts things back as
// the store has them - applied here with applyOp and sent to everyone else,
// so nobody's left looking at something that isn't saved.
//
// before is the item as the store has it: the whole thing for a delete, at
// least the changed fields for an update. Null when there's nothing safe to
// put back - a delete of something we never had, or an update we can't undo.
function undoOp(op: AnnotationOp, before?: object | null): AnnotationOp | null {
	switch (op.kind) {
		case "create":
			return { kind: "delete", entity: op.entity, id: op.id };
		case "delete":
			return before ? { kind: "create", entity: op.entity, id: op.id, data: before } : null;
		case "update": {
			if (!before || !op.data || typeof op.data !== "object") return null;
			const was = before as Record<string, unknown>;
			const back = Object.fromEntries(Object.keys(op.data).filter((key) => key in was).map((key) => [key, was[key]]));
			return Object.keys(back).length > 0 ? { kind: "update", entity: op.entity, id: op.id, data: back } : null;
		}
	}
}

// A delete turned down with 404 is already gone - someone else got there
// first - so there's nothing to put back.
function deleteStillThere(status: number | null): boolean {
	return status !== 404;
}

// The status a failed save threw with (see the stores' `throw new Error(status)`),
// or null for a network error.
function failedStatus(error: unknown): number | null {
	const status = error instanceof Error ? Number(error.message) : NaN;
	return Number.isInteger(status) && status > 0 ? status : null;
}

export { undoOp, deleteStillThere, failedStatus };
