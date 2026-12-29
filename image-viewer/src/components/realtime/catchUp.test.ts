import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatchUp, GAP_MS, isMissedOp, missedOp, OpOrder, SPREAD_MS, UNSURE_FOR_MS, WAIT_MS } from "./catchUp";
import { isRollbackOp, rollbackOp, type AnnotationOp } from "./realtime";

const recolour = (id: string): AnnotationOp => ({ kind: "update", entity: "annotation", id, data: { colour: "#f00" } });

describe("OpOrder", () => {
	const missed = vi.fn();
	let order: OpOrder;

	beforeEach(() => {
		vi.useFakeTimers();
		missed.mockClear();
		order = new OpOrder(missed);
		order.start(10);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("shows changes as they come, and misses nothing when none are missing", () => {
		expect([11, 12, 13].map((seq) => order.heard(seq, recolour("a")))).toEqual([true, true, true]);
		vi.runAllTimers();
		expect(missed).not.toHaveBeenCalled();
	});

	it("gives a late one time to come, then loads again if it hasn't", () => {
		order.heard(12, recolour("a"));
		vi.advanceTimersByTime(GAP_MS - 1);
		order.heard(11, recolour("b"));
		vi.runAllTimers();
		expect(missed).not.toHaveBeenCalled();

		order.heard(15, recolour("a"));
		vi.runAllTimers();
		expect(missed).toHaveBeenCalledTimes(1);
		// From where it is now, not over and over for the same one.
		order.heard(16, recolour("a"));
		vi.runAllTimers();
		expect(missed).toHaveBeenCalledTimes(1);
	});

	it("counts your own, which only come back as an answer", () => {
		const sent = order.sending(recolour("a"));
		order.heard(12, recolour("b"));
		sent(11);
		vi.runAllTimers();
		expect(missed).not.toHaveBeenCalled();
	});

	it("doesn't put an older change over a newer one to the same thing", () => {
		expect(order.heard(12, recolour("a"))).toBe(true);
		expect(order.heard(11, recolour("a"))).toBe(false);
		expect(missed).toHaveBeenCalledTimes(1);
	});

	it("loads again when theirs went over yours here but yours went over theirs", () => {
		const sent = order.sending(recolour("a"));
		expect(order.heard(11, recolour("a"))).toBe(true);
		sent(12);
		expect(missed).toHaveBeenCalledTimes(1);
	});

	it("forgets it all on joining again", () => {
		order.heard(14, recolour("a"));
		order.start(3);
		expect(order.heard(4, recolour("a"))).toBe(true);
		vi.runAllTimers();
		expect(missed).not.toHaveBeenCalled();
	});
});

describe("CatchUp", () => {
	const run = vi.fn();
	let catchUp: CatchUp;

	beforeEach(() => {
		vi.useFakeTimers();
		run.mockClear();
		catchUp = new CatchUp(run);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("loads again when someone goes just after a change", () => {
		catchUp.heard("a");
		vi.advanceTimersByTime(1000);
		catchUp.left("a");
		vi.advanceTimersByTime(WAIT_MS - 1);
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(SPREAD_MS + 1);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("doesn't when they changed nothing, or not for a while", () => {
		catchUp.heard("a");
		catchUp.left("b");
		vi.advanceTimersByTime(UNSURE_FOR_MS);
		catchUp.left("a");
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
	});

	it("goes by their last change, not their first", () => {
		catchUp.heard("a");
		vi.advanceTimersByTime(UNSURE_FOR_MS);
		catchUp.heard("a");
		catchUp.left("a");
		vi.runAllTimers();
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("loads once for several at a time, and gives the last one its wait", () => {
		catchUp.soon();
		vi.advanceTimersByTime(WAIT_MS - 1);
		catchUp.soon();
		vi.advanceTimersByTime(WAIT_MS - 1);
		expect(run).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("doesn't once you've left the session", () => {
		catchUp.soon();
		catchUp.stop();
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
	});
});

describe("missedOp", () => {
	it("isn't taken for a rollback, or the other way round", () => {
		expect(isMissedOp(missedOp("c1"))).toBe(true);
		expect(isRollbackOp(missedOp("c1"))).toBe(false);
		expect(isMissedOp(rollbackOp("c1"))).toBe(false);
		expect(isMissedOp({ kind: "update", entity: "collection", id: "c1" })).toBe(false);
	});
});
