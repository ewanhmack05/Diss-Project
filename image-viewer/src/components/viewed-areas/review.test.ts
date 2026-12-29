import { describe, expect, it } from "vitest";
import { EVERYONE, seenBy, type MemberArea } from "./review";

const area = (userId: string, runs: number[], columns = 4): MemberArea => ({ userId, slice: 0, columns, rows: 2, runs, started: "", updated: "" });

describe("seenBy", () => {
	const areas = [area("ann", [0, 2]), area("ben", [1, 1, 6, 2])];

	it("is only the person picked", () => {
		expect([...seenBy(areas, "ben", 4, 2)]).toEqual([0, 1, 0, 0, 0, 0, 1, 1]);
	});

	it("adds everyone's together", () => {
		expect([...seenBy(areas, EVERYONE, 4, 2)]).toEqual([1, 1, 0, 0, 0, 0, 1, 1]);
	});

	it("is nothing for someone who's viewed nothing", () => {
		expect([...seenBy(areas, "cat", 4, 2)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
	});

	it("leaves out a grid that isn't the slide's", () => {
		expect([...seenBy([area("ann", [0, 2], 5)], EVERYONE, 4, 2)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
	});
});
