import { describe, expect, it } from "vitest";
import { buildOrder, type ChunkState, drawLevel, levelsToFree, viewUniforms } from "./AnnotationLayer";

const chunk = (levels: number[], shown: number | null, dirty = false): ChunkState => ({ levels: new Set(levels), shown, dirty });

describe("drawLevel", () => {
	it("draws the level the zoom wants once it's built", () => {
		expect(drawLevel(chunk([2, 4], 4), 2)).toBe(2);
	});

	it("keeps the last level drawn until the new one's built", () => {
		expect(drawLevel(chunk([4], 4), 2)).toBe(4);
	});

	it("keeps the old buffers on screen while an edit is rebuilt", () => {
		expect(drawLevel(chunk([2], 2, true), 2)).toBe(2);
	});

	it("draws nothing for a chunk never built", () => {
		expect(drawLevel(chunk([], null, true), 0)).toBeNull();
	});
});

describe("buildOrder", () => {
	const edited = chunk([3], 3, true);
	const fresh = chunk([], null, true);
	const behind = chunk([3], 3);
	const current = chunk([3, 1], 1);

	it("does edits first, then new chunks, then missing levels", () => {
		expect(buildOrder([behind, fresh, current, edited], 1, true)).toEqual([3, 1, 0]);
	});

	it("leaves missing levels until the view stops", () => {
		expect(buildOrder([behind, fresh, current, edited], 1, false)).toEqual([3, 1]);
	});

	it("has nothing to do when every chunk is up to date", () => {
		expect(buildOrder([current, current], 1, true)).toEqual([]);
	});
});

describe("levelsToFree", () => {
	it("keeps the level being drawn and the one before", () => {
		expect(levelsToFree([4, 2, 0], 0, 2)).toEqual([4]);
	});

	it("keeps both when there are only two", () => {
		expect(levelsToFree([4, 2], 2, 4)).toEqual([]);
	});

	it("frees everything else for a chunk never drawn before", () => {
		expect(levelsToFree([3], 3, null)).toEqual([]);
		expect(levelsToFree([3, 1], 1, null)).toEqual([3]);
	});

	it("never holds more than two whatever the zooming", () => {
		const built = new Set<number>();
		let shown: number | null = null;
		for (const level of [4, 3, 2, 1, 0, 1, 2, 3, 4, 0, 4]) {
			built.add(level);
			for (const old of levelsToFree(built, level, shown)) built.delete(old);
			shown = level;
			expect(built.size).toBeLessThanOrEqual(2);
			expect(built.has(level)).toBe(true);
		}
	});
});

describe("viewUniforms", () => {
	// OpenLayers' transform: x' = a x + c y + e, y' = b x + d y + f.
	const apply = (t: number[], [x, y]: number[]) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
	const fromUniforms = (u: ReturnType<typeof viewUniforms>, [x, y]: number[]) => [
		u.linear[0] * x + u.linear[2] * y + u.offset[0],
		u.linear[1] * x + u.linear[3] * y + u.offset[1],
	];

	it("puts a point where OpenLayers would, relative to the chunk's origin", () => {
		// 4 slide pixels a screen pixel, y flipped, as the viewer's view is.
		const transform = [0.25, 0, 0, -0.25, -24_000, -51_000];
		const origin: [number, number] = [100_000, -210_000];
		const u = viewUniforms(transform, origin);
		const world = [100_123.5, -209_876.25];
		const local = [world[0] - origin[0], world[1] - origin[1]];
		const [x, y] = fromUniforms(u, local);
		const [ex, ey] = apply(transform, world);
		expect(x).toBeCloseTo(ex, 9);
		expect(y).toBeCloseTo(ey, 9);
		expect(u.scale).toBeCloseTo(0.25, 12);
	});

	it("keeps the scale through a rotated view", () => {
		const angle = 0.7;
		const s = 0.5;
		const transform = [s * Math.cos(angle), s * Math.sin(angle), s * Math.sin(angle), -s * Math.cos(angle), 10, 20];
		expect(viewUniforms(transform, [0, 0]).scale).toBeCloseTo(0.5, 12);
	});
});
