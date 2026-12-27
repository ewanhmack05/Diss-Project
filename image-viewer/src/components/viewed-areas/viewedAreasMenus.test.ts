import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { EVERYONE } from "./review";
import { overviewItems, reviewItems } from "./viewedAreasMenus";

const labels = (items: MenuItem[]) => items.map((item) => item.label);
const MEMBERS = [
	{ userId: "me", displayName: "Holly Grant" },
	{ userId: "ana", displayName: "Ana Ruiz" },
	{ userId: "ben", displayName: "Ben Okafor" },
	{ userId: "no-name", displayName: "" },
];
const review = (picked: string | null, onPick = vi.fn()) => reviewItems({ members: MEMBERS, myId: "me", picked, onPick });

describe("reviewItems", () => {
	it("lists everyone in the session with nobody picked", () => {
		const [item] = review(null);
		expect(item.label).toBe("Show what someone viewed");
		expect(labels(item.items!)).toEqual(["Everyone", "You", "Ana Ruiz", "Ben Okafor", "no-name"]);
	});

	it("leaves out whoever's showing", () => {
		const [ben] = review("ben");
		expect(ben.label).toBe("Show someone else's");
		expect(labels(ben.items!)).toEqual(["Everyone", "You", "Ana Ruiz", "no-name"]);
		expect(labels(review(EVERYONE)[0].items!)).toEqual(["You", "Ana Ruiz", "Ben Okafor", "no-name"]);
	});

	it("picks them", () => {
		const onPick = vi.fn();
		const { items } = review(null, onPick)[0];
		items![0].onSelect!();
		items![2].onSelect!();
		expect(onPick.mock.calls).toEqual([[EVERYONE], ["ana"]]);
	});
});

describe("overviewItems", () => {
	it("switches between the whole slide and where you are", () => {
		const onWhole = vi.fn();
		const off = overviewItems({ whole: false, onWhole, review: [] });
		const on = overviewItems({ whole: true, onWhole, review: [] });
		expect([labels(off), labels(on)]).toEqual([["Show the whole slide"], ["Follow where I am"]]);
		off[0].onSelect!();
		on[0].onSelect!();
		expect(onWhole.mock.calls).toEqual([[true], [false]]);
	});

	it("has what people viewed too for the host", () => {
		expect(labels(overviewItems({ whole: false, onWhole: vi.fn(), review: review(null) }))).toEqual(["Show the whole slide", "Show what someone viewed"]);
	});

	it("has only that, or nothing, while viewed areas are showing", () => {
		expect(labels(overviewItems({ whole: null, onWhole: vi.fn(), review: review("ben") }))).toEqual(["Show someone else's"]);
		expect(overviewItems({ whole: null, onWhole: vi.fn(), review: [] })).toEqual([]);
	});
});
