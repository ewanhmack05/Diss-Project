import { describe, expect, it } from "vitest";
import { handleOnTop, moveHandle, nearestHandle } from "./sliceRange";

const range = { firstSlice: 5, lastSlice: 20 };

describe("moveHandle", () => {
	it("moves either end", () => {
		expect(moveHandle(range, "first", 8, 47)).toEqual({ firstSlice: 8, lastSlice: 20 });
		expect(moveHandle(range, "last", 30, 47)).toEqual({ firstSlice: 5, lastSlice: 30 });
	});

	it("keeps both ends on the bar", () => {
		expect(moveHandle(range, "first", -3, 47).firstSlice).toBe(0);
		expect(moveHandle(range, "last", 99, 47).lastSlice).toBe(46);
	});

	it("never lets the ends cross", () => {
		expect(moveHandle(range, "first", 25, 47)).toEqual({ firstSlice: 20, lastSlice: 20 });
		expect(moveHandle(range, "last", 2, 47)).toEqual({ firstSlice: 5, lastSlice: 5 });
	});

	it("takes the arrow keys' one-slice steps and stops where they meet", () => {
		let r = { firstSlice: 9, lastSlice: 10 };
		r = moveHandle(r, "first", r.firstSlice + 1, 47);
		expect(r).toEqual({ firstSlice: 10, lastSlice: 10 });
		r = moveHandle(r, "first", r.firstSlice + 1, 47);
		expect(r).toEqual({ firstSlice: 10, lastSlice: 10 });
		r = moveHandle(r, "last", r.lastSlice - 1, 47);
		expect(r).toEqual({ firstSlice: 10, lastSlice: 10 });
		r = moveHandle(r, "last", r.lastSlice + 1, 47);
		expect(r).toEqual({ firstSlice: 10, lastSlice: 11 });
	});

	it("takes Home and End to the ends of the bar", () => {
		expect(moveHandle(range, "first", 0, 47).firstSlice).toBe(0);
		expect(moveHandle(range, "last", 46, 47).lastSlice).toBe(46);
	});

	it("rounds a value between slices", () => {
		expect(moveHandle(range, "first", 7.6, 47).firstSlice).toBe(8);
	});

	it("copes with a single slice", () => {
		expect(moveHandle({ firstSlice: 0, lastSlice: 0 }, "last", 4, 1)).toEqual({ firstSlice: 0, lastSlice: 0 });
	});
});

describe("nearestHandle", () => {
	it("picks the closer end", () => {
		expect(nearestHandle(range, 6)).toBe("first");
		expect(nearestHandle(range, 18)).toBe("last");
		expect(nearestHandle(range, 0)).toBe("first");
		expect(nearestHandle(range, 46)).toBe("last");
	});

	it("picks the one that can move that way when they're level", () => {
		const together = { firstSlice: 10, lastSlice: 10 };
		expect(nearestHandle(together, 4)).toBe("first");
		expect(nearestHandle(together, 15)).toBe("last");
	});
});

describe("handleOnTop", () => {
	it("is the last unless both sit together past the middle", () => {
		expect(handleOnTop(range, 47)).toBe("last");
		expect(handleOnTop({ firstSlice: 3, lastSlice: 3 }, 47)).toBe("last");
		expect(handleOnTop({ firstSlice: 46, lastSlice: 46 }, 47)).toBe("first");
	});
});
