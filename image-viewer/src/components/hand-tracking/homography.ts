// Camera pixels to screen pixels, from four point pairs. The camera sees the
// projected image as a skewed quadrilateral; a homography undoes that skew.
// H is 3x3, row major, with H[8] fixed at 1, so there are 8 unknowns and each
// point pair gives two equations.

type Point = { x: number; y: number };
type Homography = number[];

// Points closer than this to a line (as a share of the set's size) count as on it.
const COLLINEAR_TOLERANCE = 1e-3;

function areaTwice(a: Point, b: Point, c: Point): number {
	return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function checkSpread(points: Point[], name: string) {
	if (points.length !== 4) throw new Error(`Need exactly 4 ${name} points, got ${points.length}`);
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
	if (!Number.isFinite(size) || size === 0) throw new Error(`The ${name} points are all in one place`);
	for (let skip = 0; skip < 4; skip++) {
		const [a, b, c] = points.filter((_, i) => i !== skip);
		if (Math.abs(areaTwice(a, b, c)) <= COLLINEAR_TOLERANCE * size * size) {
			throw new Error(`Three of the ${name} points are in a line - can't work out the mapping`);
		}
	}
}

// Gaussian elimination with partial pivoting. A is n x n, b is length n.
function solve(A: number[][], b: number[]): number[] {
	const n = b.length;
	const m = A.map((row, i) => [...row, b[i]]);
	for (let col = 0; col < n; col++) {
		let pivot = col;
		for (let row = col + 1; row < n; row++) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
		if (Math.abs(m[pivot][col]) < 1e-12) throw new Error("The points don't give a usable mapping");
		[m[col], m[pivot]] = [m[pivot], m[col]];
		for (let row = col + 1; row < n; row++) {
			const f = m[row][col] / m[col][col];
			for (let k = col; k <= n; k++) m[row][k] -= f * m[col][k];
		}
	}
	const x = new Array<number>(n).fill(0);
	for (let row = n - 1; row >= 0; row--) {
		let sum = m[row][n];
		for (let k = row + 1; k < n; k++) sum -= m[row][k] * x[k];
		x[row] = sum / m[row][row];
	}
	return x;
}

// from[i] maps to to[i]. Throws on a set that can't define a mapping.
function solveHomography(from: Point[], to: Point[]): Homography {
	checkSpread(from, "camera");
	checkSpread(to, "screen");
	const A: number[][] = [];
	const b: number[] = [];
	for (let i = 0; i < 4; i++) {
		const { x, y } = from[i];
		const { x: u, y: v } = to[i];
		A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
		b.push(u);
		A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
		b.push(v);
	}
	return [...solve(A, b), 1];
}

function applyHomography(H: Homography, p: Point): Point {
	const w = H[6] * p.x + H[7] * p.y + H[8];
	return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

function isHomography(value: unknown): value is Homography {
	return Array.isArray(value) && value.length === 9 && value.every((n) => typeof n === "number" && Number.isFinite(n));
}

export { solveHomography, applyHomography, isHomography };
export type { Point, Homography };
