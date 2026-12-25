import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { arrowItems, magnificationItems, rotationItems, zoomLabelItems } from "./navigationMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const pick = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!.onSelect!();

const magnification = (scannedAt: number | null, over: { presenting?: boolean; furthest?: number } = {}) => {
	const onGo = vi.fn();
	return { onGo, items: magnificationItems({ scannedAt, furthest: 256, presenting: false, onGo, ...over }) };
};

describe("magnificationItems", () => {
	it("goes up to what the slide was scanned at", () => {
		expect(labels(magnification(40).items)).toEqual(["Go to x5", "Go to x10", "Go to x20", "Go to x40"]);
		expect(labels(magnification(20).items)).toEqual(["Go to x5", "Go to x10", "Go to x20"]);
	});

	it("goes to full detail when the slide doesn't say, or was scanned below x5", () => {
		for (const scannedAt of [null, 4]) {
			const { items, onGo } = magnification(scannedAt);
			expect(labels(items)).toEqual(["Go to full detail"]);
			pick(items, "Go to full detail");
			expect(onGo).toHaveBeenCalledWith(1);
		}
	});

	it("leaves out what's further out than a small slide goes", () => {
		expect(labels(magnification(40, { furthest: 4 }).items)).toEqual(["Go to x10", "Go to x20", "Go to x40"]);
	});

	it.each([
		[40, "Go to x5", 8],
		[40, "Go to x40", 1],
		[20, "Go to x5", 4],
	])("scanned at x%s, %s is resolution %s", (scannedAt, label, resolution) => {
		const { items, onGo } = magnification(scannedAt);
		pick(items, label);
		expect(onGo).toHaveBeenCalledWith(resolution);
	});

	it("is greyed out while the host presents", () => {
		expect(labels(magnification(20, { presenting: true }).items)).toEqual(["(Go to x5)", "(Go to x10)", "(Go to x20)"]);
		expect(labels(magnification(null, { presenting: true }).items)).toEqual(["(Go to full detail)"]);
	});
});

describe("zoomLabelItems", () => {
	const menu = (scannedAt: number | null, presenting = false) => {
		const runs = { onGo: vi.fn(), onWhole: vi.fn(), onCopy: vi.fn() };
		return { runs, items: zoomLabelItems({ scannedAt, furthest: 256, presenting, ...runs }) };
	};

	it("has the whole slide, the same jumps, and copying", () => {
		expect(labels(menu(20).items)).toEqual(["Zoom out to the whole slide", "Go to x5", "Go to x10", "Go to x20", "Copy magnification"]);
		expect(labels(menu(null).items)).toEqual(["Zoom out to the whole slide", "Go to full detail", "Copy magnification"]);
	});

	it("runs each of them", () => {
		const { items, runs } = menu(40);
		pick(items, "Zoom out to the whole slide");
		pick(items, "Go to x10");
		pick(items, "Copy magnification");
		expect(runs.onWhole).toHaveBeenCalledOnce();
		expect(runs.onGo).toHaveBeenCalledWith(4);
		expect(runs.onCopy).toHaveBeenCalledOnce();
	});

	it("only copies while the host presents", () => {
		expect(labels(menu(20, true).items)).toEqual(["(Zoom out to the whole slide)", "(Go to x5)", "(Go to x10)", "(Go to x20)", "Copy magnification"]);
	});
});

describe("rotationItems", () => {
	it("turns to an exact angle", () => {
		const onTurn = vi.fn();
		const items = rotationItems(false, onTurn);
		expect(labels(items)).toEqual(["Turn to 90°", "Turn to 180°", "Turn to 270°"]);
		pick(items, "Turn to 270°");
		expect(onTurn).toHaveBeenCalledWith(270);
	});

	it("is greyed out while the host presents", () => {
		expect(labels(rotationItems(true, vi.fn()))).toEqual(["(Turn to 90°)", "(Turn to 180°)", "(Turn to 270°)"]);
	});
});

describe("arrowItems", () => {
	it.each([
		[[0, 1], [0, 0.5]],
		[[-1, 0], [-0.5, 0]],
		[[1, 0], [0.5, 0]],
		[[0, -1], [0, -0.5]],
	] as const)("goes half of %s", (step, half) => {
		const onPan = vi.fn();
		pick(arrowItems(step, false, onPan), "Half a screen this way");
		expect(onPan).toHaveBeenCalledWith(half);
	});

	it("is greyed out while the host presents", () => {
		expect(labels(arrowItems([1, 0], true, vi.fn()))).toEqual(["(Half a screen this way)"]);
	});
});
