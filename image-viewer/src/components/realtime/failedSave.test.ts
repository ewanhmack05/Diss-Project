import { describe, expect, it } from "vitest";
import { applyOp, type AnnotationOp } from "./realtime";
import { deleteStillThere, failedStatus, undoOp } from "./failedSave";

interface Row {
	id: string;
	colour: string;
	groupId: string | null;
	label: string;
}

const row = (id: string, colour = "#f00"): Row => ({ id, colour, groupId: null, label: id });

// What a failed save does to a list: the optimistic op, then its undo on top.
function failed(list: Row[], op: AnnotationOp, before?: object | null): Row[] {
	const back = undoOp(op, before);
	const shown = applyOp(list, op);
	return back ? applyOp(shown, back) : shown;
}

describe("undoOp", () => {
	it("takes a failed create back off", () => {
		const made = row("new");
		const op: AnnotationOp = { kind: "create", entity: "annotation", id: "new", data: made };
		expect(undoOp(op)).toEqual({ kind: "delete", entity: "annotation", id: "new" });
		expect(failed([row("a")], op)).toEqual([row("a")]);
	});

	it("puts a failed delete back as it was", () => {
		const a = row("a", "#0f0");
		const op: AnnotationOp = { kind: "delete", entity: "cellCount", id: "a" };
		expect(undoOp(op, a)).toEqual({ kind: "create", entity: "cellCount", id: "a", data: a });
		expect(failed([a, row("b")], op, a)).toEqual([row("b"), a]);
	});

	it("can't put back a delete of something it never had", () => {
		expect(undoOp({ kind: "delete", entity: "annotation", id: "a" })).toBeNull();
		expect(undoOp({ kind: "delete", entity: "annotation", id: "a" }, null)).toBeNull();
	});

	it("puts back only the fields a failed update changed", () => {
		const stored = { colour: "#f00", groupId: "g1", sliceFrom: 2, sliceTo: 4 };
		const op: AnnotationOp = { kind: "update", entity: "annotation", id: "a", data: { colour: "#00f" } };
		expect(undoOp(op, stored)).toEqual({ kind: "update", entity: "annotation", id: "a", data: { colour: "#f00" } });
	});

	it("puts back a null the store had, like taking something out of its group", () => {
		const op: AnnotationOp = { kind: "update", entity: "annotation", id: "a", data: { groupId: "g2" } };
		expect(undoOp(op, { colour: "#f00", groupId: null })).toEqual({ kind: "update", entity: "annotation", id: "a", data: { groupId: null } });
		const a = { ...row("a"), groupId: null };
		expect(failed([a], op, { groupId: null })).toEqual([a]);
	});

	it("leaves an update alone when it doesn't know what the store had", () => {
		const op: AnnotationOp = { kind: "update", entity: "annotation", id: "a", data: { colour: "#00f" } };
		expect(undoOp(op)).toBeNull();
		expect(undoOp(op, { groupId: null })).toBeNull();
		expect(undoOp({ ...op, data: null }, { colour: "#f00" })).toBeNull();
	});

	it("keeps someone else's change to another field", () => {
		// Their regroup came in after our recolour went out - only the colour goes back.
		const op: AnnotationOp = { kind: "update", entity: "annotation", id: "a", data: { colour: "#00f" } };
		const theirs = { ...row("a"), groupId: "theirs" };
		expect(failed([theirs], op, { colour: "#f00", groupId: "theirs" })).toEqual([theirs]);
	});
});

describe("failedStatus", () => {
	it("reads the status a store threw with", () => {
		expect(failedStatus(new Error("404"))).toBe(404);
		expect(failedStatus(new Error("500"))).toBe(500);
	});

	it("is null for a network error or anything else", () => {
		expect(failedStatus(new TypeError("Failed to fetch"))).toBeNull();
		expect(failedStatus("404")).toBeNull();
		expect(failedStatus(undefined)).toBeNull();
	});
});

describe("deleteStillThere", () => {
	it("is gone on a 404, there on anything else", () => {
		expect(deleteStillThere(404)).toBe(false);
		expect(deleteStillThere(403)).toBe(true);
		expect(deleteStillThere(500)).toBe(true);
		expect(deleteStillThere(null)).toBe(true);
	});
});
