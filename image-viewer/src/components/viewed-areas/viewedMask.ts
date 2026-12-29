import { viewportRing, type Viewport } from "../realtime/realtime";

// Which parts of a slide have been on screen, close enough and for long
// enough, as a small picture of the slide - see docs/viewed-areas.md.
interface ViewedMask {
	columns: number;
	rows: number;
	// Slide pixels across one cell.
	cell: number;
	// 1 once it's been viewed, row by row from the top.
	seen: Uint8Array;
}

// One look at the screen, in the map's coordinates (slide pixels, y going up).
interface Look {
	// Round everything that could be on screen.
	ring: readonly (readonly [number, number])[];
	sees: (x: number, y: number) => boolean;
}

// Whether the slide shows at a screen pixel, or a panel is over it.
type Uncovered = (x: number, y: number) => boolean;

// Along the slide's longer side. On the biggest test slide (003) a cell is 215
// slide pixels, so a screen at full zoom still covers several.
const CELLS_LONG_SIDE = 1024;

// How many cells across share one pixel of the picture that's drawn with the
// overview zoomed out. Averaging them is what makes the edges soft.
const SHADE_BLOCK = 8;

// Placeholders until a pathologist says otherwise. An area has to be in every
// one of the last LOOKS looks, which takes (LOOKS - 1) * LOOK_EVERY_MS, so it
// counts on a slow pan as well, but not when it only flies past.
const VIEWED_MAGNIFICATION = 8;
const LOOK_EVERY_MS = 125;
const LOOKS = 3;

// What a saved record was made under. A change to any of these starts a new
// one, as the two couldn't be compared.
const VIEWED_RULE = `x${VIEWED_MAGNIFICATION} for ${(LOOKS - 1) * LOOK_EVERY_MS}ms, ${CELLS_LONG_SIDE} cells`;

function emptyMask(width: number, height: number): ViewedMask {
	const cell = Math.max(width, height) / CELLS_LONG_SIDE;
	const columns = Math.max(1, Math.ceil(width / cell));
	const rows = Math.max(1, Math.ceil(height / cell));
	return { columns, rows, cell, seen: new Uint8Array(columns * rows) };
}

// The most slide pixels to a screen pixel that still counts. A slide that
// doesn't give its magnification goes by its pixel size (x10 is about 1 µm a
// pixel), or is taken as x40. One scanned below VIEWED_MAGNIFICATION
// counts at full zoom.
function viewedResolution(objectivePower: number | null, mppX: number | null): number {
	const native = objectivePower ?? (mppX ? 10 / mppX : 40);
	return Math.max(1, native / VIEWED_MAGNIFICATION);
}

function onScreen(viewport: Viewport, uncovered: Uncovered, x: number, y: number): boolean {
	const { center, resolution, rotation, extent } = viewport;
	const dx = x - center[0];
	const dy = y - center[1];
	const cos = Math.cos(rotation);
	const sin = Math.sin(rotation);
	const across = center[0] + dx * cos + dy * sin;
	const up = center[1] - dx * sin + dy * cos;
	if (across < extent[0] || across > extent[2] || up < extent[1] || up > extent[3]) return false;
	return uncovered((across - extent[0]) / resolution, (extent[3] - up) / resolution);
}

// A look at the 2D map. The 3D view's are blockLook, in depth/blockView.ts.
function mapLook(viewport: Viewport, uncovered: Uncovered): Look {
	return { ring: viewportRing(viewport), sees: (x, y) => onScreen(viewport, uncovered, x, y) };
}

// Marks every cell whose middle is in all of the looks. True if any were new.
function reveal(mask: ViewedMask, looks: readonly Look[]): boolean {
	if (looks.length === 0) return false;
	const { columns, rows, cell, seen } = mask;
	const { ring } = looks[looks.length - 1];
	if (ring.length === 0) return false;
	const xs = ring.map(([x]) => x);
	const ys = ring.map(([, y]) => -y);
	const left = Math.max(0, Math.floor(Math.min(...xs) / cell));
	const right = Math.min(columns - 1, Math.floor(Math.max(...xs) / cell));
	const top = Math.max(0, Math.floor(Math.min(...ys) / cell));
	const bottom = Math.min(rows - 1, Math.floor(Math.max(...ys) / cell));
	let changed = false;
	for (let row = top; row <= bottom; row++) {
		for (let column = left; column <= right; column++) {
			const at = row * columns + column;
			if (seen[at]) continue;
			const x = (column + 0.5) * cell;
			const y = -(row + 0.5) * cell;
			if (!looks.every((look) => look.sees(x, y))) continue;
			seen[at] = 1;
			changed = true;
		}
	}
	return changed;
}

// Cells viewed that aren't in without, as start, length, start, length...
function runsOf(cells: Uint8Array, without: Uint8Array): number[] {
	const runs: number[] = [];
	for (let i = 0; i < cells.length; i++) {
		if (!cells[i] || without[i]) continue;
		const start = i;
		while (i < cells.length && cells[i] && !without[i]) i++;
		runs.push(start, i - start);
	}
	return runs;
}

function applyRuns(cells: Uint8Array, runs: readonly number[]): void {
	for (let i = 0; i < runs.length; i += 2) cells.fill(1, runs[i], runs[i] + runs[i + 1]);
}

// Cells to a pixel of the picture, for an overview at this resolution. Zoomed
// in, a whole block would be a big blur, so it's every cell.
function shadeBlock({ cell }: ViewedMask, resolution: number): number {
	return cell / resolution >= 0.5 ? 1 : SHADE_BLOCK;
}

// How covered each block of cells still is, 0 (all viewed) to 1 (none of it).
function shade({ columns, rows, seen }: ViewedMask, block = SHADE_BLOCK): { width: number; height: number; cover: Float32Array } {
	const width = Math.ceil(columns / block);
	const height = Math.ceil(rows / block);
	const cover = new Float32Array(width * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const right = Math.min(columns, (x + 1) * block);
			const bottom = Math.min(rows, (y + 1) * block);
			let cells = 0;
			let viewed = 0;
			for (let row = y * block; row < bottom; row++) {
				for (let column = x * block; column < right; column++) {
					cells++;
					viewed += seen[row * columns + column];
				}
			}
			cover[y * width + x] = 1 - viewed / cells;
		}
	}
	return { width, height, cover };
}

export { CELLS_LONG_SIDE, SHADE_BLOCK, LOOK_EVERY_MS, LOOKS, VIEWED_MAGNIFICATION, VIEWED_RULE, emptyMask, runsOf, applyRuns, viewedResolution, mapLook, reveal, shade, shadeBlock };
export type { ViewedMask, Look, Uncovered };
