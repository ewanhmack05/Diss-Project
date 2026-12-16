import { describe, expect, it } from "vitest";
import { groupItems, lookupMatches, mostUsedColour } from "./grouping";

const groups = [
	{ id: "g1", name: "Tumour margin" },
	{ id: "g2", name: "Necrosis" },
	{ id: "g3", name: "Empty" },
];

describe("groupItems", () => {
	const items = [
		{ id: "a", groupId: "g2" },
		{ id: "b", groupId: null },
		{ id: "c", groupId: "g1" },
		{ id: "d", groupId: "g2" },
		{ id: "e", groupId: "gone" },
	];
	const grouped = groupItems(items, (item) => item.groupId, groups);

	it("keeps the groups' own order and leaves out empty ones", () => {
		expect(grouped.map((group) => group.id)).toEqual(["g1", "g2", null]);
	});

	it("keeps each group's items in the order they came", () => {
		expect(grouped[1].items.map((item) => item.id)).toEqual(["a", "d"]);
	});

	it("puts items in no group, or a deleted one, under Ungrouped last", () => {
		expect(grouped[2]).toMatchObject({ id: null, name: "Ungrouped" });
		expect(grouped[2].items.map((item) => item.id)).toEqual(["b", "e"]);
	});

	it("is empty for no items", () => {
		expect(groupItems([], () => null, groups)).toEqual([]);
	});
});

describe("mostUsedColour", () => {
	it("picks the colour most items use", () => {
		expect(mostUsedColour(["#f00", "#00f", "#00f"], (c) => c)).toBe("#00f");
	});

	it("gives ties to the first seen", () => {
		expect(mostUsedColour(["#f00", "#00f"], (c) => c)).toBe("#f00");
	});

	it("is null with no colours", () => {
		expect(mostUsedColour([null, undefined], (c) => c)).toBeNull();
	});
});

describe("lookupMatches", () => {
	const items = [
		{ label: "Mitosis 1", g: "a" },
		{ label: "mitosis 2", g: null },
		{ label: "Necrosis", g: null },
		{ label: "Mitosis 3", g: null },
	];
	const inA = (item: { g: string | null }) => item.g === "a";

	it("finds labels with the search in them, any case, leaving out the group's own", () => {
		expect(lookupMatches(items, "MITO", inA, 10).map((i) => i.label)).toEqual(["mitosis 2", "Mitosis 3"]);
	});

	it("stops at the limit", () => {
		expect(lookupMatches(items, "o", inA, 2)).toHaveLength(2);
	});

	it("offers nothing until something's typed", () => {
		expect(lookupMatches(items, "  ", inA, 10)).toEqual([]);
	});
});
