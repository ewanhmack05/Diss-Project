import { describe, expect, it } from "vitest";
import { GroupPages } from "./groupPages";

const keys = (started: [string, unknown][]) => started.map(([key]) => key);

describe("GroupPages", () => {
	it("fetches a group once while it's shown, and again if it's hidden and shown", () => {
		const pages = new GroupPages();
		const [[, run]] = pages.show(new Set(["a"]));
		expect(keys(pages.show(new Set(["a", "b"])))).toEqual(["b"]);

		pages.show(new Set(["b"]));
		expect(run.cancelled).toBe(true);
		expect(pages.replaced("a", run)).toBe(false);
		expect(keys(pages.show(new Set(["a", "b"])))).toEqual(["a"]);
		expect(pages.replaced("a", run)).toBe(true);
	});

	// A rollback clears the counts with the group's eye still on.
	it("fetches them all again once they've gone", () => {
		const pages = new GroupPages();
		const shown = new Set(["a", "b"]);
		const runs = pages.show(shown).map(([, run]) => run);
		pages.forget();
		expect(runs.every((run) => run.cancelled)).toBe(true);
		expect(keys(pages.show(shown))).toEqual(["a", "b"]);
	});
});
