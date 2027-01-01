import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { emptyMask, reveal } from "../viewed-areas/viewedMask";
import { blockLook, distanceFor, footprint, toWorld, turnedTo, type Coord, type Face, type Lens } from "./blockView";
import type { Pose } from "./cameras";

// The sums in blockView against three.js's own camera, which is what draws the
// block, from all round it. Same numbers each run.

const SLIDE = { width: 32384, height: 31872 };
const LENS: Lens = { fov: 40, width: 1440, height: 820 };
const VIEWS = 150;
const POINTS = 400;
const FURTHEST = 4;

function random(seed: number): () => number {
	let state = seed;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

function view(next: () => number): { pose: Pose; face: Face; camera: PerspectiveCamera } {
	const face: Face = { z: (next() - 0.5) * 0.3, size: [1, SLIDE.height / SLIDE.width, 0.3], slide: SLIDE };
	const target = toWorld([next() * SLIDE.width, -next() * SLIDE.height], face);
	const distance = distanceFor(0.5 * 2 ** (next() * 7), LENS, face);
	const pose = turnedTo({ position: [target[0], target[1], target[2] + distance], target }, next() * 360, (next() - 0.5) * 170);
	const camera = new PerspectiveCamera(LENS.fov, LENS.width / LENS.height, 0.0001, 50);
	camera.position.set(...pose.position);
	camera.lookAt(new Vector3(...pose.target));
	camera.updateMatrixWorld();
	return { pose, face, camera };
}

// Where three.js draws it, in screen pixels. Null off screen.
function drawnAt(camera: PerspectiveCamera, face: Face, at: Coord): [number, number] | null {
	const point = new Vector3(...toWorld(at, face));
	if (point.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) return null;
	const { x, y } = point.project(camera);
	return Math.abs(x) > 1 || Math.abs(y) > 1 ? null : [((x + 1) / 2) * LENS.width, ((1 - y) / 2) * LENS.height];
}

function inside(ring: readonly Coord[], [x, y]: Coord): boolean {
	return ring.reduce((odd, [x1, y1], i) => {
		const [x2, y2] = ring[(i + 1) % ring.length];
		return y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1) ? !odd : odd;
	}, false);
}

describe("the minimap's box", () => {
	it("is what three.js has on screen, from anywhere", () => {
		const next = random(1);
		let agree = 0;
		let onScreen = 0;
		for (let i = 0; i < VIEWS; i++) {
			const { pose, face, camera } = view(next);
			const ring = footprint(pose, LENS, face);
			for (let j = 0; j < POINTS; j++) {
				// Half of them near where it's looking, or up close none would be on screen.
				const spread = j % 2 ? 1 : 0.02;
				const middle: Coord = [(pose.target[0] + 0.5) * SLIDE.width, (pose.target[1] / face.size[1] - 0.5) * SLIDE.height];
				const at: Coord = [middle[0] + (next() - 0.5) * spread * SLIDE.width, middle[1] + (next() - 0.5) * spread * SLIDE.height];
				if (at[0] < 0 || at[0] > SLIDE.width || at[1] > 0 || at[1] < -SLIDE.height) {
					agree++;
					continue;
				}
				const drawn = drawnAt(camera, face, at) !== null;
				if (drawn) onScreen++;
				if (inside(ring, at) === drawn) agree++;
			}
		}
		expect(onScreen).toBeGreaterThan(1000);
		// A point right on the edge can round either way.
		expect(agree / (VIEWS * POINTS)).toBeGreaterThan(0.9999);
	});
});

describe("viewed areas on the block", () => {
	it("only marks what three.js draws on screen, big enough and not under a panel", () => {
		const next = random(2);
		const panel = LENS.width / 3;
		let marked = 0;
		let hidden = 0;
		let tooSmall = 0;
		for (let i = 0; i < VIEWS; i++) {
			const { pose, face, camera } = view(next);
			const mask = emptyMask(SLIDE.width, SLIDE.height);
			const look = blockLook({ pose, lens: LENS, face, furthest: FURTHEST, fromFront: pose.position[2] >= face.z, shows: () => true, uncovered: () => (x) => x > panel });
			if (look) reveal(mask, [look]);
			mask.seen.forEach((seen, cell) => {
				if (!seen) return;
				marked++;
				const at: Coord = [((cell % mask.columns) + 0.5) * mask.cell, -(Math.floor(cell / mask.columns) + 0.5) * mask.cell];
				const spot = drawnAt(camera, face, at);
				if (!spot || spot[0] < panel - 1e-6) hidden++;
				// How big a slide pixel is there. The rule goes by its narrow way,
				// so by area it's never smaller than the rule allows.
				const right = drawnAt(camera, face, [at[0] + 1, at[1]]);
				const down = drawnAt(camera, face, [at[0], at[1] - 1]);
				if (!spot || !right || !down) return;
				const area = Math.abs((right[0] - spot[0]) * (down[1] - spot[1]) - (right[1] - spot[1]) * (down[0] - spot[0]));
				if (1 / Math.sqrt(area) > FURTHEST * 1.02) tooSmall++;
			});
		}
		expect(marked).toBeGreaterThan(1000);
		expect({ hidden, tooSmall }).toEqual({ hidden: 0, tooSmall: 0 });
	}, 30000);
});
