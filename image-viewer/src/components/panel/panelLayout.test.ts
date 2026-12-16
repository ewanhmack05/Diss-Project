import { describe, expect, it } from "vitest";
import { panelLayout } from "./panelLayout";

describe("panelLayout", () => {
	it("is tall and full while floating, whatever the count", () => {
		expect(panelLayout(null, 0)).toBe("tall-full");
		expect(panelLayout(null, 3)).toBe("tall-full");
	});

	it("is tall on the sides, wide along the top and bottom", () => {
		expect(panelLayout("left", 1)).toBe("tall-full");
		expect(panelLayout("right", 1)).toBe("tall-full");
		expect(panelLayout("top", 1)).toBe("wide-full");
		expect(panelLayout("bottom", 1)).toBe("wide-full");
	});

	it("is compact once another panel shares the edge", () => {
		expect(panelLayout("right", 2)).toBe("tall-compact");
		expect(panelLayout("bottom", 3)).toBe("wide-compact");
	});
});
