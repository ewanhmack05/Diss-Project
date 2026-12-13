import { describe, expect, it } from "vitest";
import { applyHomography, isHomography, solveHomography, type Point } from "./homography";

// A camera off to one side sees the screen as a skewed quadrilateral.
const camera: Point[] = [
	{ x: 112, y: 80 },
	{ x: 530, y: 104 },
	{ x: 560, y: 410 },
	{ x: 90, y: 372 },
];
const screen: Point[] = [
	{ x: 0, y: 0 },
	{ x: 1920, y: 0 },
	{ x: 1920, y: 1080 },
	{ x: 0, y: 1080 },
];

describe("solveHomography", () => {
	it("maps the four point pairs exactly", () => {
		const H = solveHomography(camera, screen);
		camera.forEach((p, i) => {
			const q = applyHomography(H, p);
			expect(q.x).toBeCloseTo(screen[i].x, 6);
			expect(q.y).toBeCloseTo(screen[i].y, 6);
		});
	});

	it("is the identity for the same points", () => {
		const H = solveHomography(screen, screen);
		[1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(H[i]).toBeCloseTo(v, 9));
	});

	it("puts points in between where they should be", () => {
		// A pure scale and shift: midpoints and every grid point follow exactly.
		const from = [
			{ x: 10, y: 20 },
			{ x: 110, y: 20 },
			{ x: 110, y: 70 },
			{ x: 10, y: 70 },
		];
		const H = solveHomography(from, screen);
		const mid = applyHomography(H, { x: 60, y: 45 });
		expect(mid.x).toBeCloseTo(960, 6);
		expect(mid.y).toBeCloseTo(540, 6);
		const q = applyHomography(H, { x: 35, y: 32.5 });
		expect(q.x).toBeCloseTo(480, 6);
		expect(q.y).toBeCloseTo(270, 6);
	});

	it("keeps straight lines straight under perspective", () => {
		// The diagonals of the camera quad cross at the image of the screen's centre.
		const H = solveHomography(camera, screen);
		const [a, b, c, d] = camera;
		// Where a-c meets b-d.
		const t = ((d.x - b.x) * (b.y - a.y) - (d.y - b.y) * (b.x - a.x)) / ((d.x - b.x) * (c.y - a.y) - (d.y - b.y) * (c.x - a.x));
		const cross = { x: a.x + t * (c.x - a.x), y: a.y + t * (c.y - a.y) };
		const q = applyHomography(H, cross);
		expect(q.x).toBeCloseTo(960, 6);
		expect(q.y).toBeCloseTo(540, 6);
	});

	it("refuses three camera points in a line", () => {
		const line = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 200 }, { x: 0, y: 300 }];
		expect(() => solveHomography(line, screen)).toThrow(/three of the camera points are in a line/i);
	});

	it("refuses three screen points in a line", () => {
		const line = [{ x: 0, y: 0 }, { x: 960, y: 0 }, { x: 1920, y: 0 }, { x: 0, y: 1080 }];
		expect(() => solveHomography(camera, line)).toThrow(/screen points are in a line/i);
	});

	it("refuses all points in one place and the wrong count", () => {
		const same = [0, 1, 2, 3].map(() => ({ x: 5, y: 5 }));
		expect(() => solveHomography(same, screen)).toThrow(/one place/);
		expect(() => solveHomography(camera.slice(0, 3), screen)).toThrow(/exactly 4/);
	});
});

describe("isHomography", () => {
	it("accepts nine finite numbers and nothing else", () => {
		expect(isHomography(solveHomography(camera, screen))).toBe(true);
		expect(isHomography([1, 2, 3])).toBe(false);
		expect(isHomography([1, 0, 0, 0, 1, 0, 0, 0, NaN])).toBe(false);
		expect(isHomography("nope")).toBe(false);
	});
});
