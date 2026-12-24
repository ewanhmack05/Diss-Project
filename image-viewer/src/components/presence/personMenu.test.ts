import { describe, expect, it, vi } from "vitest";
import { personMenuItems } from "./personMenu";

const menu = (box: { on: boolean; hiddenForAll?: boolean } | null, onMessage: (() => void) | null = vi.fn()) =>
	personMenuItems({ onMessage, box: box && { hiddenForAll: false, onToggle: vi.fn(), ...box } }).map(({ label, disabled }) => (disabled ? `(${label})` : label));

describe("personMenuItems", () => {
	it("messages them, and hides or shows their box while they're here", () => {
		expect(menu({ on: true })).toEqual(["Message", "Hide where they're looking"]);
		expect(menu({ on: false })).toEqual(["Message", "Show where they're looking"]);
	});

	it("can't show a box while everyone's are hidden", () => {
		expect(menu({ on: true, hiddenForAll: true })).toEqual(["Message", "(Show where they're looking)"]);
		expect(menu({ on: false, hiddenForAll: true })).toEqual(["Message", "(Show where they're looking)"]);
	});

	it("only messages someone who's left", () => {
		expect(menu(null)).toEqual(["Message"]);
	});

	it("has no Message with messages off", () => {
		expect(menu({ on: true }, null)).toEqual(["Hide where they're looking"]);
		expect(menu(null, null)).toEqual([]);
	});
});
