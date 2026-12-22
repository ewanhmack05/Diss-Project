import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatchUp, isMissedOp, missedOp, SPREAD_MS, UNSURE_FOR_MS, WAIT_MS } from "./catchUp";
import { isRollbackOp, rollbackOp } from "./realtime";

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
