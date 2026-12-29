// Moving the 3D view's camera about the slice it shows, and working out how
// much of that slice is on screen. Only the sums - VolumeView moves the camera.
//
// Everything goes by the slice's face: the flat side of it towards the camera.
// Places on it are the map's coordinates (slide pixels, y going up from the top
// edge), so the minimap and viewed areas work the same as they do in 2D.

import { boundsOfRing, tiersOf, tilesAt, type PreviewTile, type SlideInfo } from "../messages/previewTiles";
import type { Look, Uncovered } from "../viewed-areas/viewedMask";
import { add, cross, length, scale, sub, unit, type Pose, type SlideShape } from "./cameras";
import { layerZ, type Vec3 } from "./volume";

type Coord = [number, number];

// The camera's screen: its height in degrees, and its size in pixels.
interface Lens {
	fov: number;
	width: number;
	height: number;
}

// Where the face is in the scene, and the slide that's on it.
interface Face {
	z: number;
	size: Vec3;
	slide: SlideShape;
}

// Furthest back the panel goes, against a block 1 wide.
const FURTHEST = 8;
// Straight up or down there's no telling which way is up.
const MOST_TILT = 89;

// How wide a screen pixel is in the scene, one unit from the camera.
function pixelAngle({ fov, height }: Pick<Lens, "fov" | "height">): number {
	return (2 * Math.tan((fov * Math.PI) / 360)) / height;
}

// A layer's side towards the camera. Spaced out, a layer is only the middle of
// its share of the depth - see slabAt in volume.ts.
function faceZ(layer: number, layers: number, depth: number, spacing: number, inFront: boolean): number {
	const half = (0.5 * depth) / layers / (1 + Math.max(0, spacing));
	return layerZ(layer, layers, depth) + (inFront ? half : -half);
}

// How much of what's behind a layer it hides, 0-1, looked at straight on. The
// shader's sum for solid tissue - voxel is its uVoxel.
function layerSolidity(depth: number, layers: number, spacing: number, voxel: number, opacity: number): number {
	const thickness = depth / layers / (1 + Math.max(0, spacing));
	return 1 - Math.pow(1 - Math.min(0.999, opacity), thickness / voxel);
}

function toWorld([x, y]: Coord, { z, size, slide }: Face): Vec3 {
	return [(x / slide.width - 0.5) * size[0], (0.5 + y / slide.height) * size[1], z];
}

// Which way the camera's facing, with its right and up on screen. Looking
// straight up or down its right is the scene's x, as in frustumLines.
function axes({ position, target }: Pose): { forward: Vec3; right: Vec3; up: Vec3 } {
	const forward = unit(sub(target, position));
	const across = cross(forward, [0, 1, 0]);
	const right: Vec3 = length(across) < 1e-6 ? [1, 0, 0] : unit(across);
	return { forward, right, up: unit(cross(right, forward)) };
}

// The same view, with the point it turns and zooms about moved to where it
// meets the face. Left alone if it doesn't, so looking past the edge is fine.
function focused(pose: Pose, { z, size }: Face): Pose {
	const { position, target } = pose;
	const direction = sub(target, position);
	const t = (z - position[2]) / direction[2];
	if (!Number.isFinite(t) || t <= 0) return pose;
	const at = add(position, scale(direction, t));
	if (Math.abs(at[0]) > size[0] / 2 || Math.abs(at[1]) > size[1] / 2) return pose;
	return { position, target: [at[0], at[1], z] };
}

function distanceOf({ position, target }: Pose): number {
	return length(sub(position, target));
}

// Slide pixels to a screen pixel at this distance, like the map's resolution,
// and the other way round.
function resolutionAt(distance: number, lens: Lens, { size, slide }: Face): number {
	return (distance * pixelAngle(lens) * slide.width) / size[0];
}

function distanceFor(resolution: number, lens: Lens, { size, slide }: Face): number {
	return (resolution * size[0]) / (pixelAngle(lens) * slide.width);
}

function atDistance({ position, target }: Pose, distance: number): Pose {
	return { position: add(target, scale(unit(sub(position, target)), distance)), target };
}

// The same view of somewhere else.
function movedTo({ position, target }: Pose, to: Vec3): Pose {
	return { position: add(position, sub(to, target)), target: to };
}

// Moves a number of screens across and up, along the face so it stays the
// same distance away. That's further than a screen's width when the block's
// turned, as the face is foreshortened. Seen nearly edge on there's no going
// along it, so it's across the screen instead.
function panned(pose: Pose, [across, up]: readonly [number, number], [width, height]: readonly number[], lens: Lens): Pose {
	const view = axes(pose);
	const alongFace = (way: Vec3): Vec3 => {
		const shows = Math.hypot(way[0], way[1]);
		return shows < 0.2 ? way : [way[0] / shows ** 2, way[1] / shows ** 2, 0];
	};
	const pixel = distanceOf(pose) * pixelAngle(lens);
	const by = add(scale(alongFace(view.right), across * width * pixel), scale(alongFace(view.up), up * height * pixel));
	return movedTo(pose, add(pose.target, by));
}

// How far the camera's gone round the block, and above it, in degrees. 0 and 0
// is facing the front.
function anglesOf({ position, target }: Pose): { degrees: number; tilt: number } {
	const [x, y, z] = sub(position, target);
	return { degrees: (Math.atan2(x, z) * 180) / Math.PI, tilt: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI };
}

function turnedTo(pose: Pose, degrees: number, tilt: number): Pose {
	const round = (degrees * Math.PI) / 180;
	const above = (Math.min(MOST_TILT, Math.max(-MOST_TILT, tilt)) * Math.PI) / 180;
	const way: Vec3 = [Math.sin(round) * Math.cos(above), Math.sin(above), Math.cos(round) * Math.cos(above)];
	return { position: add(pose.target, scale(way, distanceOf(pose))), target: pose.target };
}

// Turned right round up close, the camera would end up inside the block, looking
// at the back of the face it was on. This goes on to the face on its own side.
// front and back are where the block's own two faces are.
function onItsSide(pose: Pose, front: number, back: number): Pose {
	const { position, target } = pose;
	const [own, other] = position[2] >= target[2] ? [front, back] : [back, front];
	const gap = Math.abs(front - back);
	if (Math.abs(target[2] - other) >= gap / 2 || distanceOf(pose) >= 2 * gap) return pose;
	return movedTo(pose, [target[0], target[1], own]);
}

// A point as the camera sees it: right and up against how far in front it is.
function seenFrom(pose: Pose): (point: Vec3) => Vec3 {
	const { forward, right, up } = axes(pose);
	const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	return (point) => {
		const from = sub(point, pose.position);
		return [dot(from, right), dot(from, up), dot(from, forward)];
	};
}

// The part of the face that's on screen, in the map's coordinates. Empty when
// none of it is. The slide's corners, cut down by each side of the screen in
// turn, as a turned camera can see past where the face ends. Can stop at how
// far off things are too.
function footprint(pose: Pose, lens: Lens, face: Face, furthestOff = Infinity): Coord[] {
	const see = seenFrom(pose);
	const tall = Math.tan((lens.fov * Math.PI) / 360);
	const wide = (tall * lens.width) / lens.height;
	// Each is 0 or more on the side that shows.
	const sides: ((p: Vec3) => number)[] = [
		([, , depth]) => depth - 1e-6,
		([, , depth]) => furthestOff - depth,
		([x, , depth]) => depth * wide - x,
		([x, , depth]) => depth * wide + x,
		([, y, depth]) => depth * tall - y,
		([, y, depth]) => depth * tall + y,
	];
	const { width, height } = face.slide;
	const corners: Coord[] = [[0, 0], [width, 0], [width, -height], [0, -height]];
	let ring = corners.map((at) => ({ at, seen: see(toWorld(at, face)) }));
	for (const side of sides) {
		ring = ring.flatMap((to, i) => {
			const from = ring[(i + ring.length - 1) % ring.length];
			const a = side(from.seen);
			const b = side(to.seen);
			if (a < 0 === b < 0) return b < 0 ? [] : [to];
			const t = a / (a - b);
			const at: Coord = [from.at[0] + (to.at[0] - from.at[0]) * t, from.at[1] + (to.at[1] - from.at[1]) * t];
			const crossing = { at, seen: add(from.seen, scale(sub(to.seen, from.seen), t)) };
			return b < 0 ? [crossing] : [crossing, to];
		});
	}
	return ring.map(({ at }) => at);
}

interface BlockLook {
	pose: Pose;
	lens: Lens;
	face: Face;
	// The most slide pixels to a screen pixel that count - see viewedResolution.
	furthest: number;
	// Which side of the slice shows. Seen from the other, the block's in the way.
	fromFront: boolean;
	// Whether the picture there is as sharp as that, and hasn't been cut away.
	shows: (x: number, y: number) => boolean;
	// Only asked for if there's anything near enough to count.
	uncovered: () => Uncovered;
}

// What a look at the block sees of the face, for viewed areas. The same rule
// as the map's, but each place has its own magnification: further off is
// smaller, and so is anything seen at a slant, which counts by its short side.
// Null when none of it's near enough.
function blockLook({ pose, lens, face, furthest, fromFront, shows, uncovered }: BlockLook): Look | null {
	if (pose.position[2] >= face.z !== fromFront) return null;
	const see = seenFrom(pose);
	const pixel = pixelAngle(lens);
	// A hair over, as the closest zoom is exactly full detail.
	const furthestOff = (furthest * 1.01 * face.size[0]) / (pixel * face.slide.width);
	const ring = footprint(pose, lens, face, furthestOff);
	if (ring.length === 0) return null;
	const isUncovered = uncovered();
	return {
		ring,
		sees: (x, y) => {
			const at = toWorld([x, y], face);
			const [right, up, depth] = see(at);
			if (depth <= 0) return false;
			const across = lens.width / 2 + right / (depth * pixel);
			const down = lens.height / 2 - up / (depth * pixel);
			if (across < 0 || across > lens.width || down < 0 || down > lens.height) return false;
			const from = sub(at, pose.position);
			const slant = Math.abs(from[2]) / length(from);
			return depth <= furthestOff * slant && shows(x, y) && isUncovered(across, down);
		},
	};
}

// Checks a screen pixel by the square of the screen it's in, each corner only
// once, as a check can be slow. Any corner speaks for the whole square, so the
// edge of what's in the way is left out rather than counted.
function bySquares(step: number, blockedAt: (x: number, y: number) => boolean): (x: number, y: number) => boolean {
	const known = new Map<string, boolean>();
	const corner = (column: number, row: number): boolean => {
		const key = `${column} ${row}`;
		const found = known.get(key) ?? blockedAt(column * step, row * step);
		known.set(key, found);
		return found;
	};
	return (x, y) => {
		const [column, row] = [Math.floor(x / step), Math.floor(y / step)];
		return corner(column, row) || corner(column + 1, row) || corner(column, row + 1) || corner(column + 1, row + 1);
	};
}

// The part of a slice being looked at closely, from finer tiles than the sharp
// slice has (see detailTier in volume.ts).
interface CloseUp {
	tiles: PreviewTile[];
	// Slide pixels to one of its pixels.
	downsample: number;
	// How big the picture is.
	width: number;
	height: number;
	// Where its top left goes, in slide pixels, y going down.
	left: number;
	top: number;
}

// About twice what fills a laptop's screen. 160 tiles of 256 is 42 MB.
const CLOSE_UP_TILES = 160;

// The tiles for what's on screen: as sharp as the screen can show, or the next
// tier down that fits. Null when that's no sharper than what's there already.
function closeUpFor(slide: SlideInfo, ring: readonly Coord[], resolution: number, already: number, maxSide: number): CloseUp | null {
	if (ring.length === 0) return null;
	const tiers = tiersOf(slide);
	const enough = tiers.findIndex((tier) => tier.downsample <= resolution);
	for (let i = enough < 0 ? tiers.length - 1 : enough; i >= 0 && tiers[i].downsample < already; i--) {
		const { downsample } = tiers[i];
		const tiles = tilesAt(tiers[i], slide.tileSize, boundsOfRing(ring));
		if (tiles.length === 0) return null;
		const [first, last] = [tiles[0], tiles[tiles.length - 1]];
		const width = (last.x - first.x + 1) * slide.tileSize;
		const height = (last.y - first.y + 1) * slide.tileSize;
		if (tiles.length > CLOSE_UP_TILES || width > maxSide || height > maxSide) continue;
		return { tiles, downsample, width, height, left: first.left, top: first.top };
	}
	return null;
}

export {
	FURTHEST,
	CLOSE_UP_TILES,
	pixelAngle,
	faceZ,
	layerSolidity,
	toWorld,
	focused,
	distanceOf,
	resolutionAt,
	distanceFor,
	atDistance,
	movedTo,
	panned,
	anglesOf,
	turnedTo,
	onItsSide,
	footprint,
	blockLook,
	bySquares,
	closeUpFor,
};
export type { Coord, Lens, Face, CloseUp };
