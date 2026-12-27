import { describe, expect, it } from "vitest";
import { countFacts } from "./countFacts";

const BASE = { count: 15, withRoi: false, dotSize: 6, dots: null, colourCounts: [], placedByCounts: [] };

describe("countFacts", () => {
	it("says everything about a saved count, with your name and the colours' names", () => {
		const facts = countFacts(
			{
				...BASE,
				withRoi: true,
				colourCounts: [
					{ colour: "#f9e006", count: 12 },
					{ colour: "#3fa796", count: 3 },
				],
				placedByCounts: [
					{ userId: "a", name: "Ana Ruiz", count: 9 },
					{ userId: "b", name: "Ben Okafor", count: 6 },
				],
				slice: 3,
				notes: "Check this",
				created: "2026-09-30T14:05:00",
				createdById: "a",
				createdByName: "Ana Ruiz",
			},
			"Tumour margin",
		);
		expect(facts).toEqual([
			["Count", "15"],
			["Colours", "Yellow 12, #3FA796 3"],
			["Dot size", "6px"],
			["Region", "Region of interest box"],
			["Counted by", "Ana Ruiz 9, Ben Okafor 6"],
			["Counted on", "Slice 4"],
			["Group", "Tumour margin"],
			["Notes", "Check this"],
			["Saved by", "Ana Ruiz"],
			["Saved", expect.stringMatching(/^30 Sept?, 14:05$/)],
		]);
	});

	it("leaves out what a tally that isn't saved yet doesn't have", () => {
		expect(countFacts(BASE)).toEqual([
			["Count", "15"],
			["Colours", "Tally only, no dots"],
			["Region", "None"],
		]);
	});
});
