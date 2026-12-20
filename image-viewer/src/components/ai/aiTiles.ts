import { centroid, type Outline } from "./aiRuns";

// A run's cells bucketed into square tiles by centre, so the map only hands
// the GPU the cells near the view. OpenLayers' WebGL layer rebuilds its
// buffers for every feature it holds each time the view stops moving, so a
// whole slide of outlines made each pan cost the whole slide.

// Slide pixels a side: a full-screen view near the outline zoom is a few
// dozen tiles, a whole slide a few tens of thousands.
const TILE = 1024;

// Runs up to this many cells have every outline drawn at every zoom, which
// costs nothing you'd notice (measured in docs/live-detection.md). The rest of
// the limits here are for bigger ones.
const ALL_OUTLINES_MAX = 50_000;

// Map units per screen pixel past which outlines give way to solid discs. At 2
// a nucleus is ~13 px across; zoomed out further the outlines are hard to see
// and there are too many of them.
const OUTLINE_MAX_RESOLUTION = 2;
// Past this the discs would be bigger than the nuclei and cover each other, so
// whichever was drawn last would win. It's the type map from here, unless the
// cells showing are few enough (see SPARSE) to see on their own.
const NUCLEI_MAX_RESOLUTION = 14;
// Cells per square of the type map.
const SPARSE = 0.5;

interface Tile {
	key: string;
	// Per class, like AiRun.cells. The outlines are the run's own arrays.
	cells: Outline[][];
	// Per class, flat [x0, y0, x1, y1, ...] of the cells' centres.
	centres: number[][];
	size: number;
}

interface RunTiles {
	// Cells of each class already bucketed, so a live batch only adds its own.
	counts: number[];
	tiles: Map<string, Tile>;
}

function runTiles(classes: number): RunTiles {
	return { counts: new Array(classes).fill(0), tiles: new Map() };
}

function allOutlines(index: RunTiles): boolean {
	return index.counts.reduce((a, b) => a + b, 0) <= ALL_OUTLINES_MAX;
}

function tileKey(col: number, row: number): string {
	return `${col},${row}`;
}

// Buckets the cells added since last time. Returns the keys of tiles that grew.
function addCells(index: RunTiles, cells: Outline[][]): Set<string> {
	const grown = new Set<string>();
	cells.forEach((list, c) => {
		for (let i = index.counts[c] ?? 0; i < list.length; i++) {
			const [x, y] = centroid(list[i]);
			const key = tileKey(Math.floor(x / TILE), Math.floor(y / TILE));
			let tile = index.tiles.get(key);
			if (!tile) {
				tile = { key, cells: cells.map(() => []), centres: cells.map(() => []), size: 0 };
				index.tiles.set(key, tile);
			}
			tile.cells[c].push(list[i]);
			tile.centres[c].push(x, y);
			tile.size++;
			grown.add(key);
		}
		index.counts[c] = list.length;
	});
	return grown;
}

// Tiles touching extent, padded by pad tiles each side - a cell bucketed in
// a neighbour can poke in, and the padding is what's drawn while dragging.
function tilesIn(index: RunTiles, extent: readonly number[], pad = 1): Tile[] {
	const [minX, minY, maxX, maxY] = extent;
	const out: Tile[] = [];
	const c0 = Math.floor(minX / TILE) - pad;
	const c1 = Math.floor(maxX / TILE) + pad;
	const r0 = Math.floor(minY / TILE) - pad;
	const r1 = Math.floor(maxY / TILE) + pad;
	// Zoomed far out the box can hold more tile slots than there are tiles.
	if ((c1 - c0 + 1) * (r1 - r0 + 1) > index.tiles.size) {
		for (const tile of index.tiles.values()) {
			const [col, row] = tile.key.split(",").map(Number);
			if (col >= c0 && col <= c1 && row >= r0 && row <= r1) out.push(tile);
		}
		return out;
	}
	for (let col = c0; col <= c1; col++) {
		for (let row = r0; row <= r1; row++) {
			const tile = index.tiles.get(tileKey(col, row));
			if (tile) out.push(tile);
		}
	}
	return out;
}

function rgb(hex: string): [number, number, number] {
	const n = Number.parseInt(hex.replace("#", "").slice(0, 6), 16);
	return Number.isNaN(n) ? [255, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface PaintedClass {
	index: number;
	colour: [number, number, number];
}

// How big this run's nuclei are, in slide pixels: the middle one of a sample.
function nucleusRadius(cells: Outline[][]): number {
	const radii = cells
		.flatMap((list) => list.slice(0, 200))
		.map((outline) => {
			let twice = 0;
			for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) twice += outline[j] * outline[i + 1] - outline[i] * outline[j + 1];
			return Math.sqrt(Math.abs(twice) / 2 / Math.PI);
		})
		.sort((a, b) => a - b);
	return radii[radii.length >> 1] ?? 0;
}

// Paints a solid disc per cell into RGBA pixels covering extent (map space,
// y up) at resolution map units per pixel. radius, and the rim inside it, are in
// pixels. Later classes go over earlier ones, so give the most common first.
function paintNuclei(
	pixels: Uint8ClampedArray,
	width: number,
	height: number,
	tiles: Tile[],
	extent: readonly number[],
	resolution: number,
	order: PaintedClass[],
	radius: number,
	rim: number,
): void {
	const [minX, , , maxY] = extent;
	const reach = Math.ceil(radius);
	const stamp: { dx: number; dy: number; edge: boolean }[] = [];
	for (let dy = -reach; dy <= reach; dy++) {
		for (let dx = -reach; dx <= reach; dx++) {
			const from = Math.hypot(dx, dy);
			if (from <= radius) stamp.push({ dx, dy, edge: from > radius - rim });
		}
	}
	for (const { index, colour } of order) {
		const [r, g, b] = colour;
		// Purple and blue are lost on H&E without a white edge, the rest want a dark one.
		const dark = 0.3 * r + 0.59 * g + 0.11 * b < 100;
		const edgeColour = dark ? [255, 255, 255] : [r / 3, g / 3, b / 3];
		for (const tile of tiles) {
			const centres = tile.centres[index];
			for (let i = 0; i < centres.length; i += 2) {
				const cx = Math.floor((centres[i] - minX) / resolution);
				const cy = Math.floor((maxY - centres[i + 1]) / resolution);
				for (const { dx, dy, edge } of stamp) {
					const x = cx + dx;
					const y = cy + dy;
					if (x < 0 || y < 0 || x >= width || y >= height) continue;
					const p = (y * width + x) * 4;
					pixels.set(edge ? edgeColour : colour, p);
					pixels[p + 3] = edge ? 255 : 230;
				}
			}
		}
	}
}

// Cells of these classes there are in each side x side square (map units) on
// average, over the part of the slide the run has cells in.
function crowding(index: RunTiles, order: PaintedClass[], side: number): number {
	const cells = order.reduce((n, { index: c }) => n + index.counts[c], 0);
	return (cells * side * side) / (index.tiles.size * TILE * TILE);
}

interface TypeMap {
	pixels: Uint8ClampedArray<ArrayBuffer>;
	cols: number;
	rows: number;
	// Its top left corner in map space.
	left: number;
	top: number;
}

// Strongest the type map gets, so the tissue still shows through.
const TYPE_MAP_ALPHA = 160;
// Squares past the edge of the view, for the blur to take from.
const TYPE_MAP_PAD = 4;

// Colours each bin x bin square (map units) by the most common class around
// it, stronger where there are more cells. The squares stay put on the slide,
// so panning doesn't make the colours flicker. Strength is against how many of
// these classes' cells the run has on average, so a rare one shows on its own.
function typeMap(index: RunTiles, extent: readonly number[], bin: number, order: PaintedClass[]): TypeMap {
	const pad = TYPE_MAP_PAD * bin;
	const [minX, minY, maxX, maxY] = [extent[0] - pad, extent[1] - pad, extent[2] + pad, extent[3] + pad];
	const col0 = Math.floor(minX / bin);
	const row0 = Math.floor(-maxY / bin);
	const cols = Math.ceil(maxX / bin) - col0;
	const rows = Math.ceil(-minY / bin) - row0;
	const tiles = tilesIn(index, [minX, minY, maxX, maxY], 0);
	const most = new Float32Array(cols * rows);
	const all = new Float32Array(cols * rows);
	const pixels = new Uint8ClampedArray(cols * rows * 4);
	// A third over the average is as strong as it gets.
	const full = 1.33 * crowding(index, order, bin);
	for (const { index: c, colour } of order) {
		const grid = new Float32Array(cols * rows);
		for (const tile of tiles) {
			const centres = tile.centres[c];
			for (let i = 0; i < centres.length; i += 2) {
				const col = Math.floor(centres[i] / bin) - col0;
				const row = Math.floor(-centres[i + 1] / bin) - row0;
				if (col >= 0 && col < cols && row >= 0 && row < rows) grid[row * cols + col]++;
			}
		}
		const smooth = blur(blur(grid, cols, rows), cols, rows);
		for (let i = 0; i < smooth.length; i++) {
			all[i] += smooth[i];
			if (smooth[i] <= most[i]) continue;
			most[i] = smooth[i];
			pixels.set(colour, i * 4);
		}
	}
	for (let i = 0; i < all.length; i++) pixels[i * 4 + 3] = Math.min(1, all[i] / full) * TYPE_MAP_ALPHA;
	return { pixels, cols, rows, left: col0 * bin, top: -row0 * bin };
}

// 1 4 6 4 1 across then down. Off the edge counts as empty.
function blur(grid: Float32Array, cols: number, rows: number): Float32Array {
	const pass = (from: Float32Array, step: number, along: (i: number) => number, length: number) => {
		const to = new Float32Array(from.length);
		for (let i = 0; i < from.length; i++) {
			const at = along(i);
			let sum = 6 * from[i];
			if (at > 0) sum += 4 * from[i - step];
			if (at > 1) sum += from[i - 2 * step];
			if (at < length - 1) sum += 4 * from[i + step];
			if (at < length - 2) sum += from[i + 2 * step];
			to[i] = sum / 16;
		}
		return to;
	};
	return pass(pass(grid, 1, (i) => i % cols, cols), cols, (i) => Math.floor(i / cols), rows);
}

export { addCells, allOutlines, crowding, nucleusRadius, paintNuclei, rgb, runTiles, tileKey, tilesIn, typeMap, ALL_OUTLINES_MAX, NUCLEI_MAX_RESOLUTION, OUTLINE_MAX_RESOLUTION, SPARSE, TILE };
export type { RunTiles, Tile, TypeMap };
