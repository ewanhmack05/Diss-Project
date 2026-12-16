import { describe, expect, it } from "vitest";
import { changedSince, mergeLoad } from "./freshLoad";

const row = (id: string, colour = "red") => ({ id, colour });

describe("mergeLoad", () => {
	const a = row("a");
	const b = row("b");

	it("is just the load when nothing's changed since", () => {
		const loaded = [row("a"), row("b")];
		expect(mergeLoad(loaded, [a, b], [a, b])).toBe(loaded);
	});

	it("keeps one drawn while it was loading", () => {
		const drawn = row("new");
		expect(mergeLoad([a, b], [], [drawn])).toEqual([a, b, drawn]);
	});

	it("doesn't double one the load already has", () => {
		const drawn = row("new");
		expect(mergeLoad([a, row("new")], [], [drawn])).toEqual([a, drawn]);
	});

	it("keeps an edit over the older one in the load", () => {
		const edited = row("a", "blue");
		expect(mergeLoad([row("a"), row("b")], [a, b], [edited, b])).toEqual([row("b"), edited]);
	});

	it("doesn't bring back one deleted while it was loading", () => {
		expect(mergeLoad([row("a"), row("b")], [a, b], [b])).toEqual([row("b")]);
	});

	it("takes the load's word for one that went or changed elsewhere", () => {
		expect(mergeLoad([row("a", "green")], [a, b], [a, b])).toEqual([row("a", "green")]);
	});
});

describe("changedSince", () => {
	it("finds what was added, changed and deleted", () => {
		const a = row("a");
		expect(changedSince([a, row("b"), row("c")], [a, row("b", "blue"), row("d")])).toEqual(new Set(["b", "c", "d"]));
	});
});
