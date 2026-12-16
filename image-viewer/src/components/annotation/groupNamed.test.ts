import { describe, expect, it, vi } from "vitest";
import { findGroup, groupNamed } from "./groupNamed";

const groups = [
	{ id: "a", name: "Margins" },
	{ id: "b", name: "measurements " },
];

describe("findGroup", () => {
	it("finds it however it's typed", () => {
		expect(findGroup(groups, " Measurements")).toBe(groups[1]);
	});

	it("doesn't take one that only mentions it", () => {
		expect(findGroup([{ name: "Old measurements" }], "Measurements")).toBeUndefined();
	});
});

describe("groupNamed", () => {
	it("uses the one that's there", async () => {
		const make = vi.fn();
		expect(await groupNamed("margins", groups, new Map(), make)).toBe("a");
		expect(make).not.toHaveBeenCalled();
	});

	it("is no group for an empty name", async () => {
		const make = vi.fn();
		expect(await groupNamed("  ", groups, new Map(), make)).toBeNull();
		expect(make).not.toHaveBeenCalled();
	});

	it("makes one group for shapes drawn before it's back", async () => {
		const making = new Map();
		const make = vi.fn((name: string) => Promise.resolve({ id: "new", name }));
		const ids = await Promise.all(["Stroma", "stroma ", "Stroma"].map((name) => groupNamed(name, groups, making, make)));
		expect(ids).toEqual(["new", "new", "new"]);
		expect(make).toHaveBeenCalledExactlyOnceWith("Stroma");
		expect(making.size).toBe(0);
	});

	it("is no group if it couldn't be made, and tries again next time", async () => {
		const making = new Map();
		const make = vi.fn().mockRejectedValueOnce(new Error("500")).mockResolvedValueOnce({ id: "new", name: "Stroma" });
		expect(await groupNamed("Stroma", groups, making, make)).toBeNull();
		expect(await groupNamed("Stroma", groups, making, make)).toBe("new");
	});
});
