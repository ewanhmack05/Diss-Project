import { describe, expect, it } from "vitest";
import { oneEuro, oneEuroPoint } from "./oneEuro";

// Repeatable noise, so the test never flakes.
function noise(seed: number) {
	let s = seed;
	return () => {
		s = (s * 1664525 + 1013904223) % 2 ** 32;
		return s / 2 ** 32 - 0.5;
	};
}

const FPS = 30;

describe("oneEuro", () => {
	it("holds a still point steady under noise", () => {
		const f = oneEuro();
		const rand = noise(7);
		const raw: number[] = [];
		const out: number[] = [];
		for (let i = 0; i < 90; i++) {
			const x = 500 + rand() * 8;
			raw.push(x);
			out.push(f.filter(x, i / FPS));
		}
		const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
		// After the first second has settled, the filtered point moves far less than the raw one.
		expect(spread(out.slice(30))).toBeLessThan(spread(raw.slice(30)) / 2.5);
		expect(Math.abs(out.at(-1)! - 500)).toBeLessThan(2);
	});

	it("follows a step within a quarter of a second", () => {
		const f = oneEuro();
		for (let i = 0; i < 30; i++) f.filter(100, i / FPS);
		let reachedAt: number | null = null;
		for (let i = 30; i < 90; i++) {
			const y = f.filter(900, i / FPS);
			if (reachedAt === null && Math.abs(y - 900) < 40) reachedAt = (i - 30) / FPS;
		}
		expect(reachedAt).not.toBeNull();
		expect(reachedAt!).toBeLessThanOrEqual(0.25);
	});

	it("starts again after reset, and on a repeated time", () => {
		const f = oneEuro();
		f.filter(0, 0);
		f.filter(10, 1 / FPS);
		f.reset();
		expect(f.filter(300, 2 / FPS)).toBe(300);
		expect(f.filter(50, 2 / FPS)).toBe(50);
	});
});

describe("oneEuroPoint", () => {
	it("filters x and y on their own", () => {
		const f = oneEuroPoint();
		f.filter({ x: 0, y: 0 }, 0);
		const p = f.filter({ x: 100, y: 0 }, 1 / FPS);
		expect(p.x).toBeGreaterThan(0);
		expect(p.x).toBeLessThan(100);
		expect(p.y).toBe(0);
	});
});
