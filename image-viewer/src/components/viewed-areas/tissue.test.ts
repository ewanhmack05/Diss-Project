import { describe, expect, it } from "vitest";
import { isTissue, tissueCells, viewedTissuePercent } from "./tissue";
import { emptyMask } from "./viewedMask";

describe("isTissue", () => {
	it("is stained tissue, pale or dark", () => {
		expect(isTissue(120, 60, 140)).toBe(true);
		expect(isTissue(230, 150, 200)).toBe(true);
		// Pale enough that the 3D view's test calls it glass.
		expect(isTissue(250, 235, 245)).toBe(true);
	});

	it("isn't glass, or glass that's a little off white", () => {
		expect(isTissue(255, 255, 255)).toBe(false);
		expect(isTissue(240, 238, 236)).toBe(false);
	});

	it("is anything dark, with no colour in it", () => {
		expect(isTissue(90, 90, 90)).toBe(true);
		expect(isTissue(0, 0, 0)).toBe(true);
	});
});

describe("tissueCells", () => {
	it("is one for each pixel", () => {
		expect([...tissueCells(new Uint8ClampedArray([255, 255, 255, 255, 120, 60, 140, 255]))]).toEqual([0, 1]);
	});
});

describe("viewedTissuePercent", () => {
	function text(tissue: number, viewedTissue: number, viewedGlass = 0): string | null {
		const mask = emptyMask(1000, 1000);
		const cells = new Uint8Array(mask.seen.length);
		cells.fill(1, 0, tissue);
		mask.seen.fill(1, 0, viewedTissue);
		mask.seen.fill(1, tissue, tissue + viewedGlass);
		return viewedTissuePercent(mask.seen, cells);
	}

	it("goes by the tissue, not the glass", () => {
		expect(text(200, 50)).toBe("25%");
		expect(text(200, 50, 5000)).toBe("25%");
	});

	it("only says 100% when all of it has been", () => {
		expect(text(100000, 99999)).toBe("99%");
		expect(text(100000, 100000)).toBe("100%");
	});

	it("tells hardly any from none", () => {
		expect(text(100000, 1)).toBe("<1%");
		expect(text(100000, 0)).toBe("0%");
	});

	it("says nothing on a slide with no tissue found", () => {
		expect(text(0, 0, 100)).toBeNull();
	});
});
