import { describe, expect, it } from "vitest";
import { countMeta, currentPicks, mainColour, savedGroups } from "./savedGroups";

const groups = [
	{ id: "a", name: "Hotspot" },
	{ id: "b", name: "Edge" },
	{ id: "c", name: "Tumour" },
];

describe("savedGroups", () => {
	// In whatever order the store gives them.
	const counts = [
		{ groupId: null, count: 900 },
		{ groupId: "c", count: 2 },
		{ groupId: "a", count: 132 },
	];

	it("lists every group in order with its count, Ungrouped last, when nothing's filtered", () => {
		expect(savedGroups(counts, groups, false).map((g) => [g.name, g.count])).toEqual([
			["Hotspot", 132],
			["Edge", 0],
			["Tumour", 2],
			["Ungrouped", 900],
		]);
	});

	it("only lists groups with a match when filtered", () => {
		expect(savedGroups([{ groupId: "c", count: 1 }], groups, true)).toEqual([{ id: "c", name: "Tumour", count: 1 }]);
		expect(savedGroups([], groups, true)).toEqual([]);
	});

	it("leaves Ungrouped out with nothing in it", () => {
		expect(savedGroups([], groups, false).some((g) => g.id === null)).toBe(false);
	});

	it("still lists a group whose name hasn't loaded", () => {
		expect(savedGroups([{ groupId: "new", count: 4 }], [], false)).toEqual([{ id: "new", name: "Unnamed group", count: 4 }]);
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
