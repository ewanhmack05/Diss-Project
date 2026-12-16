import { describe, expect, it } from "vitest";
import { countsToDraw, countsWantingDots, groupKey, limitTo, mapChanges } from "./shownCounts";
import { NO_GROUP } from "../saved/filters";

const count = (id: string, extra: { groupId?: string | null; dots?: string | null; slice?: number | null; dotSize?: number } = {}) => ({
	id,
	groupId: "a",
	dots: "[]",
	slice: null,
	dotSize: 4,
	regionOfInterest: null,
	...extra,
});

describe("groupKey", () => {
	it("is the group, or NO_GROUP for none or a count from before groups", () => {
		expect(groupKey({ groupId: "a" })).toBe("a");
		expect(groupKey({ groupId: null })).toBe(NO_GROUP);
		expect(groupKey({})).toBe(NO_GROUP);
	});
});

describe("countsToDraw", () => {
	const ids = (counts: { id: string }[]) => counts.map((c) => c.id);

	it("draws only counts in shown groups", () => {
		const counts = [count("1"), count("2", { groupId: "b" })];
		expect(ids(countsToDraw(counts, new Set(["a"]), null, 0, false))).toEqual(["1"]);
		expect(countsToDraw(counts, new Set(), null, 0, false)).toEqual([]);
	});

	it("draws ungrouped counts under NO_GROUP", () => {
		const counts = [count("1", { groupId: null }), count("2", { groupId: undefined }), count("3")];
		expect(ids(countsToDraw(counts, new Set([NO_GROUP]), null, 0, false))).toEqual(["1", "2"]);
	});

	it("skips the viewed count and ones without their dots", () => {
		const counts = [count("1"), count("2", { dots: null }), count("3")];
		expect(ids(countsToDraw(counts, new Set(["a"]), "3", 0, false))).toEqual(["1"]);
	});

	it("draws only the current slice's counts on a volume", () => {
		const counts = [count("1", { slice: 2 }), count("2", { slice: 3 }), count("3")];
		expect(ids(countsToDraw(counts, new Set(["a"]), null, 2, true))).toEqual(["1", "3"]);
		expect(ids(countsToDraw(counts, new Set(["a"]), null, 2, false))).toEqual(["1", "2", "3"]);
	});
});

describe("countsWantingDots", () => {
	it("wants dot-less counts in shown groups that haven't failed", () => {
		const counts = [count("1", { dots: null }), count("2", { dots: null }), count("3"), count("4", { dots: null, groupId: "b" })];
		expect(countsWantingDots(counts, new Set(["a"]), new Set(["2"])).map((c) => c.id)).toEqual(["1"]);
		expect(countsWantingDots(counts, new Set(), new Set())).toEqual([]);
	});
});

describe("mapChanges", () => {
	it("adds new counts and takes off ones no longer drawn", () => {
		const a = count("1");
		const drawn = new Map([["1", a], ["2", count("2")]]);
		const { gone, added } = mapChanges(drawn, [a, count("3")]);
		expect(gone).toEqual(["2"]);
		expect(added.map((c) => c.id)).toEqual(["3"]);
	});

	it("leaves a count alone when only its label changed", () => {
		const a = count("1");
		expect(mapChanges(new Map([["1", a]]), [{ ...a, label: "renamed" }])).toEqual({ gone: [], added: [] });
	});

	it("redraws a count whose dots, dot size or box changed", () => {
		const a = count("1");
		const roi = { id: "r", geoJson: "{}", created: "" };
		for (const changed of [{ ...a, dots: "[{}]" }, { ...a, dotSize: 9 }, { ...a, regionOfInterest: roi }]) {
			const { gone, added } = mapChanges(new Map([["1", a]]), [changed]);
			expect(gone).toEqual(["1"]);
			expect(added).toEqual([changed]);
		}
	});
});

describe("limitTo", () => {
	it("runs no more than the limit at once, and the rest as they finish", async () => {
		const run = limitTo(2);
		let running = 0;
		let most = 0;
		const finished: number[] = [];
		const releases: (() => void)[] = [];
		for (let i = 0; i < 5; i++) {
			run(async () => {
				running++;
				most = Math.max(most, running);
				await new Promise<void>((resolve) => releases.push(resolve));
				running--;
				finished.push(i);
			});
		}
		expect(releases).toHaveLength(2);
		while (finished.length < 5) {
			releases.shift()?.();
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
		expect(most).toBe(2);
		expect(finished).toEqual([0, 1, 2, 3, 4]);
	});

	it("keeps going after a task fails", async () => {
		const run = limitTo(1);
		let ran = false;
		run(() => Promise.reject(new Error("no")));
		run(async () => {
			ran = true;
		});
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(ran).toBe(true);
	});
});
