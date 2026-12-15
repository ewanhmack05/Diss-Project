import { describe, expect, it } from "vitest";
import { countMeta, currentPicks, mainColour, savedGroups } from "./savedGroups";

const groups = [
	{ id: "a", name: "Hotspot", count: 5 },
	{ id: "b", name: "Edge", count: 0 },
	{ id: "c", name: "Tumour", count: 2 },
];
const counts = [
	{ id: "1", groupId: "c" },
	{ id: "2", groupId: null },
	{ id: "3", groupId: "a" },
	{ id: "4", groupId: "gone" },
];
const groupOf = (c: { groupId: string | null }) => c.groupId;

describe("savedGroups", () => {
	it("lists every group in order, Ungrouped last, when nothing's filtered", () => {
		const listed = savedGroups(counts, groupOf, groups, 9, false);
		expect(listed.map((g) => g.id)).toEqual(["a", "b", "c", null]);
		expect(listed.map((g) => g.items.map((c) => c.id))).toEqual([["3"], [], ["1"], ["2", "4"]]);
	});

	it("keeps each group's own count, not the page's", () => {
		const listed = savedGroups(counts, groupOf, groups, 9, false);
		expect(listed.map((g) => g.count)).toEqual([5, 0, 2, 9]);
	});

	it("only lists groups with a match when filtered", () => {
		const listed = savedGroups([counts[0]], groupOf, groups, 9, true);
		expect(listed.map((g) => g.id)).toEqual(["c"]);
	});

	it("never says Ungrouped has fewer than it's showing", () => {
		const listed = savedGroups(counts, groupOf, groups, 0, false);
		expect(listed.at(-1)).toMatchObject({ id: null, count: 2 });
	});

	it("leaves Ungrouped out with nothing in it", () => {
		expect(savedGroups([counts[0]], groupOf, groups, 4, false).some((g) => g.id === null)).toBe(false);
	});
});

describe("countMeta", () => {
	const base = { count: 23, withRoi: false, people: 0, tallyOnly: false, slice: null, by: null, date: "12 Dec" };

	it("is just the count and date for a plain count", () => {
		expect(countMeta(base)).toBe("23 · 12 Dec");
	});

	it("adds what the count has", () => {
		expect(countMeta({ ...base, withRoi: true, people: 3, slice: "Slice 4", by: "J. Okafor" })).toBe("23 · ROI · 3 people · Slice 4 · J. Okafor · 12 Dec");
	});

	it("says one person, and tally only", () => {
		expect(countMeta({ ...base, people: 1, tallyOnly: true })).toBe("23 · 1 person · Tally only · 12 Dec");
	});

	it("keeps a count of 0", () => {
		expect(countMeta({ ...base, count: 0 })).toBe("0 · 12 Dec");
	});
});

describe("mainColour", () => {
	it("is the colour with the most dots, the first on a tie", () => {
		expect(mainColour([{ colour: "#f00", count: 2 }, { colour: "#00f", count: 7 }, { colour: "#0f0", count: 7 }])).toBe("#00f");
	});

	it("is null for a tally with no dots", () => {
		expect(mainColour([])).toBeNull();
	});
});

describe("currentPicks", () => {
	const picked = [
		{ id: "a", groupId: "g1" },
		{ id: "b", groupId: null },
		{ id: "c", groupId: null },
	];

	it("uses the live copy, so a move made since picking shows", () => {
		const live = [{ id: "b", groupId: "g2" }];
		expect(currentPicks(picked, live, () => false).map((c) => c.groupId)).toEqual(["g1", "g2", null]);
	});

	it("drops deleted counts", () => {
		expect(currentPicks(picked, [], (id) => id === "a").map((c) => c.id)).toEqual(["b", "c"]);
	});
});
