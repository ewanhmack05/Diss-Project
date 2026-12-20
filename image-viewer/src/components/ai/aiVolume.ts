import { countOf, type AiRun } from "./aiRuns";
import { addCells, crowding, rgb, runTiles, typeMap, SPARSE, type RunTiles, type TypeMap } from "./aiTiles";

// AI cells in the 3D view, as two grids the same shape as the block of tissue,
// so the cut, slices drawn and gaps work on them as they do on the tissue.
//
// Close up it's types: each voxel says which cell type is in it. A voxel is
// about as wide as a nucleus (11 um on the liver set), so that's a dot a cell.
// From further off those are under a pixel and all the types at once are just
// noise, so it's the same map of the most common type as the 2D view's. When
// the cells showing are few, a rare type say, they're bigger dots at any distance.

interface Grid {
	width: number;
	height: number;
	depth: number;
	layerSlice: readonly (number | null)[];
}

interface CellVolume {
	// A position in palette per voxel, 0 for no cell.
	types: Uint8Array;
	// RGBA for each type. 0 is empty.
	palette: Uint8Array;
	// The type map, RGBA premultiplied, MAP_VOXELS coarser across and down.
	// Null when the cells are sparse enough to always be dots.
	map: { rgba: Uint8Array; width: number; height: number } | null;
}

interface ShownRun {
	run: AiRun;
	// The classes to show, all of them if it's left out or empty.
	picked?: ReadonlySet<number>;
}

// What one byte a voxel can tell apart, with 0 taken.
const MAX_TYPES = 255;
const MAP_VOXELS = 4;
// How far a sparse cell's dot reaches, in voxels.
const SPARSE_REACH = 2;

interface RunSlice {
	tiles: RunTiles;
	// Its type map, and what that was made of.
	map: TypeMap | null;
	madeOf: string;
}

// Each run by slice, kept so a live batch only adds its own cells and only its
// own slice's map is made again: they're most of the work.
const indexed = new WeakMap<AiRun, RunSlice[]>();

function slicesOf(run: AiRun): RunSlice[] {
	let slices = indexed.get(run);
	if (!slices) indexed.set(run, (slices = (run.bySlice ?? []).map(() => ({ tiles: runTiles(run.classes.length), map: null, madeOf: "" }))));
	slices.forEach(({ tiles }, slice) => addCells(tiles, run.bySlice![slice]));
	return slices;
}

// Only runs on this volume's slices have a place in it.
function cellVolume(grid: Grid, slide: { width: number; height: number }, shown: ShownRun[]): CellVolume {
	const { width, height, depth, layerSlice } = grid;
	const types = new Uint8Array(width * height * depth);
	const palette = new Uint8Array((MAX_TYPES + 1) * 4);
	const runs = shown.filter(({ run }) => run.bySlice).map(({ run, picked }) => ({
		slices: slicesOf(run),
		// Most common first, so a rare one isn't hidden by a neighbour.
		order: run.classes
			.map((c, index) => ({ index, colour: rgb(c.colour), count: run.cells[index].length }))
			.filter(({ index, count }) => count > 0 && (!picked?.size || picked.has(index)))
			.sort((a, b) => b.count - a.count),
	}));

	const bin = (slide.width / width) * MAP_VOXELS;
	const sparse = runs.every(({ slices, order }) => slices.every(({ tiles }) => tiles.tiles.size === 0 || crowding(tiles, order, bin) < SPARSE));
	const reach = sparse ? SPARSE_REACH : 0;

	let type = 0;
	for (const { slices, order } of runs) {
		for (const { index, colour } of order) {
			if (++type > MAX_TYPES) break;
			palette.set([...colour, 255], type * 4);
			layerSlice.forEach((slice, layer) => {
				if (slice === null) return;
				for (const tile of slices[slice]?.tiles.tiles.values() ?? []) {
					const centres = tile.centres[index];
					for (let i = 0; i < centres.length; i += 2) {
						const col = Math.floor((centres[i] / slide.width) * width);
						const row = Math.floor((-centres[i + 1] / slide.height) * height);
						for (let r = Math.max(0, row - reach); r <= Math.min(height - 1, row + reach); r++)
							for (let c = Math.max(0, col - reach); c <= Math.min(width - 1, col + reach); c++)
								if (Math.hypot(r - row, c - col) <= reach + 0.3) types[(layer * height + r) * width + c] = type;
					}
				}
			});
		}
	}
	if (sparse) return { types, palette, map: null };

	const cols = Math.ceil(width / MAP_VOXELS);
	const rows = Math.ceil(height / MAP_VOXELS);
	const rgba = new Uint8Array(cols * rows * depth * 4);
	for (const { slices, order } of runs) {
		layerSlice.forEach((slice, layer) => {
			const on = slice === null ? undefined : slices[slice];
			if (!on?.tiles.tiles.size) return;
			const madeOf = [bin, cols, rows, ...order.map(({ index }) => `${index}:${on.tiles.counts[index]}`).sort()].join();
			if (on.madeOf !== madeOf) {
				on.map = typeMap(on.tiles, [0, -rows * bin, cols * bin, 0], bin, order);
				on.madeOf = madeOf;
			}
			const made = on.map!;
			// It has squares to spare round the edge.
			const left = Math.round(-made.left / bin);
			const top = Math.round(made.top / bin);
			for (let row = 0; row < rows; row++) {
				for (let col = 0; col < cols; col++) {
					const from = ((row + top) * made.cols + col + left) * 4;
					const to = ((layer * rows + row) * cols + col) * 4;
					const alpha = made.pixels[from + 3];
					// Of two runs, whichever has more there.
					if (alpha <= rgba[to + 3]) continue;
					for (let i = 0; i < 3; i++) rgba[to + i] = (made.pixels[from + i] * alpha) / 255;
					rgba[to + 3] = alpha;
				}
			}
		});
	}
	return { types, palette, map: { rgba, width: cols, height: rows } };
}

// Anything to put in the block at all, so a block without isn't given a grid.
function hasCells(runs: readonly AiRun[]): boolean {
	return runs.some((run) => run.bySlice && countOf(run.cells) > 0);
}

export { cellVolume, hasCells, MAP_VOXELS };
export type { CellVolume, Grid };
