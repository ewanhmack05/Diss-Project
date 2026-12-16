import { describe, expect, it } from "vitest";
import Feature from "ol/Feature";
import { BucketCount, buildOrder, Chunks, ChunkSize, type ChunkState, drawLevel, levelsToFree, viewUniforms } from "./AnnotationLayer";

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

describe("Chunks", () => {
	const some = (n: number, groupId: string | null) => Array.from({ length: n }, () => new Feature({ groupId }));
	const load = (...features: Feature[]) => {
		const chunks = new Chunks();
		for (const feature of features) chunks.add(feature);
		return chunks;
	};
	// As if every one had been drawn.
	const settle = (chunks: Chunks) => {
		for (const chunk of chunks.list) chunk.dirty = false;
	};
	const dirty = (chunks: Chunks) => chunks.list.filter((c) => c.dirty);

	it("hides a group without touching another's chunks, however mixed up they loaded", () => {
		const [a, b] = [some(1200, "a"), some(1200, null)];
		const chunks = load(...a.flatMap((feature, i) => [feature, b[i]]));
		settle(chunks);
		for (const feature of a) chunks.remove(feature);
		expect(chunks.takeEmpty()).toHaveLength(Math.ceil(1200 / ChunkSize));
		expect(dirty(chunks)).toEqual([]);

		for (const feature of a) chunks.add(feature);
		expect(dirty(chunks).flatMap((c) => [...c.features]).every((f) => f.get("groupId") === "a")).toBe(true);
	});

	it("puts a group that's shown again back where it was in the order", () => {
		const [a, b] = [some(3, "a"), some(3, "b")];
		const chunks = load(...a, ...b);
		for (const feature of a) chunks.remove(feature);
		chunks.takeEmpty();
		for (const feature of a) chunks.add(feature);
		expect(chunks.list.map((c) => [...c.features][0].get("groupId"))).toEqual(["a", "b"]);
	});

	it("fills gaps before making more, so filtering over and over doesn't add chunks", () => {
		const features = some(5 * ChunkSize, null);
		const chunks = load(...features);
		for (let turn = 2; turn < 8; turn++) {
			const out = features.filter((_, i) => i % turn === 0);
			for (const feature of out) chunks.remove(feature);
			chunks.takeEmpty();
			for (const feature of out) chunks.add(feature);
			expect(chunks.list).toHaveLength(5);
		}
		expect(chunks.list.reduce((sum, c) => sum + c.features.size, 0)).toBe(features.length);
	});

	it("doesn't give thousands of tiny groups a chunk each", () => {
		const chunks = load(...Array.from({ length: 3000 }, (_, i) => new Feature({ groupId: `g${i}` })));
		expect(chunks.list.length).toBeLessThanOrEqual(BucketCount);
	});

	it("only marks an edited one's chunk", () => {
		const features = some(3 * ChunkSize, null);
		const chunks = load(...features);
		settle(chunks);
		chunks.touch(features[ChunkSize + 1]);
		expect(dirty(chunks)).toEqual([chunks.list[1]]);
	});
});
