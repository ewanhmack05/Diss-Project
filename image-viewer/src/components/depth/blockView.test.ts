import { describe, expect, it } from "vitest";
import type { Pose } from "./cameras";
import {
	anglesOf,
	atDistance,
	blockLook,
	bySquares,
	CLOSE_UP_TILES,
	closeUpFor,
	distanceFor,
	distanceOf,
	faceZ,
	focused,
	footprint,
	layerSolidity,
	movedTo,
	panned,
	resolutionAt,
	toWorld,
	turnedTo,
	onItsSide,
	type Coord,
	type Face,
	type Lens,
} from "./blockView";
import { layerZ, type Vec3 } from "./volume";

const SLIDE = { width: 32000, height: 24000 };
const FACE: Face = { z: 0.1, size: [1, 0.75, 0.2], slide: SLIDE };
const LENS: Lens = { fov: 40, width: 1600, height: 900 };

// Facing the front at this many slide pixels to a screen pixel.
function facing(resolution: number, at: Coord = [16000, -12000]): Pose {
	const target = toWorld(at, FACE);
	return { position: [target[0], target[1], target[2] + distanceFor(resolution, LENS, FACE)], target };
}

function box(ring: readonly (readonly [number, number])[]): number[] {
	const xs = ring.map(([x]) => x);
	const ys = ring.map(([, y]) => y);
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function expectClose(got: readonly number[], want: readonly number[], digits = 3): void {
	expect(got).toHaveLength(want.length);
	got.forEach((value, i) => expect(value).toBeCloseTo(want[i], digits));
}

describe("faceZ", () => {
	it("is the block's own front and back when it's solid", () => {
		expect(faceZ(0, 10, 0.2, 0, true)).toBeCloseTo(0.1);
		expect(faceZ(9, 10, 0.2, 0, false)).toBeCloseTo(-0.1);
	});

	it("is closer to the middle of the layer spaced out", () => {
		const middle = layerZ(3, 10, 0.2);
		expect(faceZ(3, 10, 0.2, 1, true) - middle).toBeCloseTo(0.005);
		expect(faceZ(3, 10, 0.2, 1, false) - middle).toBeCloseTo(-0.005);
	});
});

describe("layerSolidity", () => {
	it("is the opacity for a layer one voxel thick, and less for a thinner one", () => {
		expect(layerSolidity(0.2, 10, 0, 0.02, 0.6)).toBeCloseTo(0.6);
		expect(layerSolidity(0.2, 10, 1, 0.02, 0.6)).toBeLessThan(0.6);
	});
});

describe("toWorld", () => {
	it("puts the slide's corners on the block's", () => {
		expectClose(toWorld([0, 0], FACE), [-0.5, 0.375, 0.1]);
		expectClose(toWorld([32000, -24000], FACE), [0.5, -0.375, 0.1]);
	});
});

describe("focused", () => {
	const pose: Pose = { position: [0.2, 0.1, 2], target: [0, 0, 0] };

	it("turns about the slice's face, with nothing moving on screen", () => {
		const { position, target } = focused(pose, FACE);
		expect(position).toEqual(pose.position);
		expect(target[2]).toBe(0.1);
		// Still along the same line.
		expectClose([target[0] / 0.2, target[1] / 0.1], [0.05, 0.05]);
	});

	it("leaves it alone when it's not looking at the face", () => {
		const past: Pose = { position: [3, 0, 2], target: [3, 0, 0] };
		expect(focused(past, FACE)).toBe(past);
		const away: Pose = { position: [0, 0, 2], target: [0, 0, 3] };
		expect(focused(away, FACE)).toBe(away);
		const alongside: Pose = { position: [0, 2, 0], target: [0, 0, 0] };
		expect(focused(alongside, FACE)).toBe(alongside);
	});
});

describe("zooming", () => {
	it("goes to the distance that shows that many slide pixels to a screen pixel", () => {
		for (const resolution of [1, 7.5, 60]) {
			const pose = atDistance(facing(20), distanceFor(resolution, LENS, FACE));
			expect(resolutionAt(distanceOf(pose), LENS, FACE)).toBeCloseTo(resolution);
			const [left, , right] = box(footprint(pose, LENS, FACE));
			if (resolution * LENS.width < SLIDE.width) expect((right - left) / LENS.width).toBeCloseTo(resolution);
		}
	});

	it("stays on the same spot from the same side", () => {
		const pose: Pose = { position: [1, 1, 2], target: [0.1, 0.2, 0.1] };
		const closer = atDistance(pose, 0.5);
		expect(closer.target).toEqual(pose.target);
		expectClose(Object.values(anglesOf(closer)), Object.values(anglesOf(pose)));
	});
});

describe("panned", () => {
	const SCREEN = [LENS.width, LENS.height];

	// As the 2D arrows do: the edge you leave is the edge you arrive at.
	it("puts the two screens edge to edge, facing the slice", () => {
		const [left, bottom, right, top] = box(footprint(facing(4), LENS, FACE));
		const [width, height] = [right - left, top - bottom];
		expectClose(box(footprint(panned(facing(4), [1, 0], SCREEN, LENS), LENS, FACE)), [right, bottom, right + width, top], 1);
		expectClose(box(footprint(panned(facing(4), [0, -1], SCREEN, LENS), LENS, FACE)), [left, bottom - height, right, bottom], 1);
	});

	it.each([
		[30, 20],
		[160, -35],
		[-70, 60],
	])("stays on the face at the same distance and angle, turned %s and tilted %s", (degrees, tilt) => {
		const from = turnedTo(facing(4), degrees, tilt);
		const to = panned(from, [1, 1], SCREEN, LENS);
		expect(to.target[2]).toBeCloseTo(from.target[2]);
		expect(distanceOf(to)).toBeCloseTo(distanceOf(from));
		expectClose(Object.values(anglesOf(to)), Object.values(anglesOf(from)));
	});

	it("goes the way the arrow says from behind as well", () => {
		// From behind, the slide's left is on the right.
		const behind = turnedTo(facing(4), 180, 0);
		expect(panned(behind, [1, 0], SCREEN, LENS).target[0]).toBeLessThan(behind.target[0]);
		expect(panned(behind, [0, 1], SCREEN, LENS).target[1]).toBeGreaterThan(behind.target[1]);
	});

	it("doesn't shoot off looking along the face", () => {
		const from = turnedTo(facing(4), 90, 0);
		const to = panned(from, [1, 0], SCREEN, LENS);
		expect(Math.hypot(...to.target.map((v, i) => v - from.target[i]))).toBeLessThan(2 * distanceOf(from));
	});
});

describe("turning", () => {
	it("goes to the angles it's given, about the same spot", () => {
		const from = facing(20);
		for (const [degrees, tilt] of [[0, 0], [90, 0], [-135, 40], [20, -70]]) {
			const to = turnedTo(from, degrees, tilt);
			expectClose([anglesOf(to).degrees, anglesOf(to).tilt], [degrees, tilt]);
			expect(distanceOf(to)).toBeCloseTo(distanceOf(from));
			expect(to.target).toEqual(from.target);
		}
	});

	it("stops short of straight up, where there's no telling which way is round", () => {
		const to = turnedTo(facing(20), 45, 120);
		expect(anglesOf(to).tilt).toBeCloseTo(89);
		expect(anglesOf(to).degrees).toBeCloseTo(45);
	});
});

describe("onItsSide", () => {
	const [front, back] = [0.1, -0.1];

	it("goes to the back of the block when it's turned right round up close", () => {
		const from = facing(4);
		const to = onItsSide(turnedTo(from, 180, 0), front, back);
		expect(to.position[2]).toBeLessThan(back);
		expect(to.target[2]).toBe(back);
		expect(distanceOf(to)).toBeCloseTo(distanceOf(from));
		// And round to the front again, where it was.
		expectClose(onItsSide(turnedTo(to, 0, 0), front, back).position, from.position);
	});

	it("leaves it alone on its own side, further off, or about the middle", () => {
		const near = turnedTo(facing(4), 80, 10);
		expect(onItsSide(near, front, back)).toBe(near);
		const far = turnedTo(facing(40), 180, 0);
		expect(onItsSide(far, front, back)).toBe(far);
		const middle: Pose = { position: [0, 0, -0.2], target: [0, 0, 0] };
		expect(onItsSide(middle, front, back)).toBe(middle);
	});
});

describe("footprint", () => {
	it("is what the screen covers, facing the slice", () => {
		expectClose(box(footprint(facing(4, [10000, -8000]), LENS, FACE)), [10000 - 3200, -8000 - 1800, 10000 + 3200, -8000 + 1800], 1);
	});

	it("is the whole slide from far enough back, and stops at its edges", () => {
		expectClose(box(footprint(facing(60), LENS, FACE)), [0, -24000, 32000, 0]);
		const [left, , , top] = box(footprint(facing(4, [0, 0]), LENS, FACE));
		expectClose([left, top], [0, 0]);
	});

	it("is wider further off, on a turned block", () => {
		const ring = footprint(turnedTo(facing(4), 50, 0), LENS, FACE);
		const heightAt = (x: number) => {
			const near = ring.filter((at) => Math.abs(at[0] - x) < 1).map(([, y]) => y);
			return Math.max(...near) - Math.min(...near);
		};
		const [left, , right] = box(ring);
		expect(heightAt(left)).toBeGreaterThan(1.3 * heightAt(right));
	});

	it("is empty looking away from it", () => {
		const { position } = facing(4);
		expect(footprint({ position, target: [position[0], position[1], position[2] + 1] }, LENS, FACE)).toEqual([]);
	});
});

describe("blockLook", () => {
	const everywhere = () => true;
	const lookFrom = (pose: Pose, over: Partial<Parameters<typeof blockLook>[0]> = {}) =>
		blockLook({ pose, lens: LENS, face: FACE, furthest: 5, fromFront: true, shows: everywhere, uncovered: () => everywhere, ...over }) ?? { ring: [], sees: () => false };
	const MIDDLE: Coord = [16000, -12000];

	it("counts what's on screen close enough, and nothing off it", () => {
		const { sees } = lookFrom(facing(4));
		expect(sees(...MIDDLE)).toBe(true);
		expect(sees(16000 + 3100, -12000)).toBe(true);
		expect(sees(16000 + 3300, -12000)).toBe(false);
		expect(sees(16000, -12000 - 1900)).toBe(false);
	});

	it("doesn't count from too far off", () => {
		expect(lookFrom(facing(5)).sees(...MIDDLE)).toBe(true);
		expect(lookFrom(facing(5.2)).sees(...MIDDLE)).toBe(false);
	});

	it("asks for nothing when it's all too far off", () => {
		let asked = 0;
		const uncovered = () => {
			asked++;
			return everywhere;
		};
		expect(lookFrom(facing(8), { uncovered }).ring).toEqual([]);
		expect(asked).toBe(0);
	});

	it("only goes through the part near enough, on a slide seen end on", () => {
		const { ring } = lookFrom(turnedTo(facing(2), 85, 0));
		const [left, , right] = box(ring);
		expect(right - left).toBeLessThan(SLIDE.width / 2);
	});

	it("goes by the narrow way at a slant, so it has to be closer", () => {
		expect(lookFrom(turnedTo(facing(4), 30, 0)).sees(...MIDDLE)).toBe(true);
		expect(lookFrom(turnedTo(facing(4), 60, 0)).sees(...MIDDLE)).toBe(false);
		expect(lookFrom(turnedTo(facing(2), 60, 0)).sees(...MIDDLE)).toBe(true);
	});

	it("doesn't count the back of it, from inside the block", () => {
		expect(lookFrom(turnedTo(facing(2), 180, 0)).sees(...MIDDLE)).toBe(false);
	});

	it("doesn't count what's behind the camera", () => {
		const { position } = facing(4);
		expect(lookFrom({ position, target: [position[0], position[1], position[2] + 1] }).sees(...MIDDLE)).toBe(false);
	});

	it("asks about the right place on the screen", () => {
		// A panel over the left half.
		const { sees } = lookFrom(facing(4), { uncovered: () => (x) => x > 800 });
		expect(sees(16000 - 1000, -12000)).toBe(false);
		expect(sees(16000 + 1000, -12000)).toBe(true);
		const below = lookFrom(facing(4), { uncovered: () => (_, y) => y > 450 });
		expect(below.sees(16000, -12000 - 500)).toBe(true);
		expect(below.sees(16000, -12000 + 500)).toBe(false);
	});

	it("leaves out what's cut away or still blurry", () => {
		const { sees } = lookFrom(facing(4), { shows: (x) => x < 16000 });
		expect(sees(15000, -12000)).toBe(true);
		expect(sees(17000, -12000)).toBe(false);
	});
});

describe("bySquares", () => {
	// A cut's edge just left of a square's middle used to count what was behind
	// the tissue on the left of it.
	it("leaves out a square with tissue in front of any of it", () => {
		const blocked = bySquares(64, (x) => x < 465);
		expect(blocked(460, 100)).toBe(true);
		expect(blocked(500, 100)).toBe(true);
		expect(blocked(520, 100)).toBe(false);
		const fromTheRight = bySquares(64, (x) => x > 500);
		expect(fromTheRight(460, 100)).toBe(true);
		expect(fromTheRight(440, 100)).toBe(false);
	});

	it("checks each corner once", () => {
		let checks = 0;
		const blocked = bySquares(64, () => {
			checks++;
			return false;
		});
		for (let x = 0; x < 128; x++) blocked(x, 10);
		expect(checks).toBe(6);
	});
});

describe("closeUpFor", () => {
	const slide = { ...SLIDE, tileSize: 256 };
	const ringAt = (resolution: number) => footprint(facing(resolution), LENS, FACE);

	it("is as sharp as the screen can show, over all of what's on it", () => {
		for (const resolution of [1, 2.5, 4]) {
			const part = closeUpFor(slide, ringAt(resolution), resolution, 8, 8192)!;
			expect(part.downsample).toBeLessThanOrEqual(resolution);
			expect(part.downsample).toBeGreaterThan(resolution / 2);
			const [left, bottom, right, top] = box(ringAt(resolution));
			expect(part.left).toBeLessThanOrEqual(left);
			expect(part.top).toBeLessThanOrEqual(-top);
			expect(part.left + part.width * part.downsample).toBeGreaterThanOrEqual(right);
			expect(part.top + part.height * part.downsample).toBeGreaterThanOrEqual(-bottom);
			expect(part.tiles.length).toBeLessThanOrEqual(CLOSE_UP_TILES);
		}
	});

	it("isn't loaded when the sharp slice is already as good", () => {
		expect(closeUpFor(slide, ringAt(8), 8, 8, 8192)).toBeNull();
		expect(closeUpFor(slide, ringAt(30), 30, 8, 8192)).toBeNull();
	});

	it("drops to a tier that fits when there's too much of it", () => {
		// All of the slide at full detail is 11,750 tiles.
		const all: Coord[] = [[0, 0], [32000, 0], [32000, -24000], [0, -24000]];
		expect(closeUpFor(slide, all, 1, 8, 8192)).toBeNull();
		const part = closeUpFor(slide, all, 1, 64, 8192)!;
		expect(part.tiles.length).toBeLessThanOrEqual(CLOSE_UP_TILES);
		expect(part.downsample).toBeGreaterThan(1);
	});

	it("keeps to the biggest picture the graphics card takes", () => {
		const part = closeUpFor(slide, ringAt(2), 2, 8, 1024);
		expect(part === null || Math.max(part.width, part.height) <= 1024).toBe(true);
	});

	it("is nothing when none of the slice is on screen", () => {
		expect(closeUpFor(slide, [], 1, 8, 8192)).toBeNull();
	});
});

describe("movedTo", () => {
	it("keeps the view's direction and distance", () => {
		const to: Vec3 = [0.3, -0.2, 0.1];
		const pose = turnedTo(facing(4), 40, 10);
		const moved = movedTo(pose, to);
		expect(moved.target).toEqual(to);
		expect(distanceOf(moved)).toBeCloseTo(distanceOf(pose));
	});
});
