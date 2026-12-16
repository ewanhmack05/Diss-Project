import { describe, expect, it } from "vitest";
import type { Annotation } from "../../../interfaces/Annotation";
import { NO_FILTERS } from "../../saved/filters";
import { newestFirst, placeOf, savedSections } from "./sections";

const groups = [
	{ id: "old", name: "Old group" },
	{ id: "empty", name: "Empty group" },
];

// n annotations a minute apart, the first the newest.
function some(n: number, prefix: string, groupId: string | null, minutesAgo = 0): Annotation[] {
	return Array.from({ length: n }, (_, i) => ({
		id: `${prefix}${i}`,
		label: `${prefix} ${i}`,
		notes: "",
		colour: "#ff0000",
		shape: "line",
		lineStyle: "solid",
		lineThickness: 2,
		geoJson: "",
		groupId,
		created: new Date(Date.UTC(2026, 11, 1) - (minutesAgo + i) * 60_000).toISOString(),
	}));
}

describe("newestFirst", () => {
	it("sorts by date, then the higher id, and leaves the original alone", () => {
		const [a, b, c] = some(3, "x", null);
		const tied = { ...a, id: "z" };
		const given = [c, a, tied, b];
		expect(newestFirst(given).map((x) => x.id)).toEqual(["z", "x0", "x1", "x2"]);
		expect(given[0]).toBe(c);
	});
});

describe("savedSections", () => {
	// Everything in the group is older than hundreds of loose ones.
	const sorted = newestFirst([...some(132, "grouped", "old", 1000), ...some(300, "loose", null)]);

	it("has all of a group's annotations, however far back they are", () => {
		const sections = savedSections(sorted, "", NO_FILTERS, groups);
		expect(sections.map((s) => [s.name, s.items.length])).toEqual([
			["Old group", 132],
			["Empty group", 0],
			["Ungrouped", 300],
		]);
	});

	it("only has groups with a match once it's searched or filtered", () => {
		expect(savedSections(sorted, "GROUPED 13", NO_FILTERS, groups).map((s) => [s.name, s.items.length])).toEqual([["Old group", 3]]);
		expect(savedSections(sorted, "", { ...NO_FILTERS, shapes: ["circle"] }, groups)).toEqual([]);
	});

	// Timed, so only when asked for - VITE_TIMING=1 npx vitest run sections
	it.runIf(import.meta.env.VITE_TIMING)("is quick with 20,000 in one group", () => {
		const many = some(20_000, "m", null);
		const start = performance.now();
		savedSections(newestFirst(many), "", NO_FILTERS, groups);
		expect(performance.now() - start).toBeLessThan(250);
	});
});

describe("placeOf", () => {
	const sections = savedSections(newestFirst([...some(132, "grouped", "old", 1000), ...some(300, "loose", null)]), "", NO_FILTERS, groups);

	it("finds the group, and the page within that group", () => {
		expect(placeOf(sections, "grouped49", 50)).toEqual({ groupId: "old", page: 0 });
		expect(placeOf(sections, "grouped50", 50)).toEqual({ groupId: "old", page: 1 });
		expect(placeOf(sections, "loose299", 50)).toEqual({ groupId: null, page: 5 });
	});

	it("is null for one that isn't listed", () => {
		expect(placeOf(sections, "gone", 50)).toBeNull();
	});
});
