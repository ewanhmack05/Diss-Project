import { describe, expect, it } from "vitest";
import { messageBoxHeight } from "./messageBox";

describe("messageBoxHeight", () => {
	it("is one line high when empty", () => {
		expect(messageBoxHeight(0, 18, 10)).toBe(28);
	});

	it("grows with what's typed", () => {
		expect(messageBoxHeight(3 * 18, 18, 10)).toBe(64);
	});

	it("stops at six lines, then scrolls", () => {
		expect(messageBoxHeight(40 * 18, 18, 10)).toBe(6 * 18 + 10);
	});

	it("takes another cap", () => {
		expect(messageBoxHeight(40 * 18, 18, 10, 3)).toBe(3 * 18 + 10);
	});
});
