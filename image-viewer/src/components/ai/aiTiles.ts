import { centroid, type Outline } from "./aiRuns";

// A run's cells bucketed into square tiles by centre, so the map only hands
// the GPU the cells near the view. OpenLayers' WebGL layer rebuilds its
// buffers for every feature it holds each time the view stops moving, so a
// whole slide of outlines made each pan cost the whole slide.

// Slide pixels a side: a full-screen view near the outline zoom is a few
// dozen tiles, a whole slide a few tens of thousands.
const TILE = 1024;

// Map units per screen pixel past which outlines give way to dots. At 2 a
// nucleus is still ~7 px across; zoomed out further the outlines are specks
// and there are too many of them.
const OUTLINE_MAX_RESOLUTION = 2;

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

// Paints a dot per cell centre into RGBA pixels covering extent (map space,
// y up) at resolution map units per pixel. Classes go in the order given, so
// put the rare ones last and they land on top.
function paintCentres(
	pixels: Uint8ClampedArray,
	width: number,
	height: number,
	tiles: Tile[],
	extent: readonly number[],
	resolution: number,
	order: { index: number; colour: [number, number, number] }[],
	dot: number,
	alpha = 255,
): void {
	const [minX, , , maxY] = extent;
	const half = Math.floor(dot / 2);
	for (const { index, colour } of order) {
		const [r, g, b] = colour;
		for (const tile of tiles) {
			const centres = tile.centres[index];
			if (!centres) continue;
			for (let i = 0; i < centres.length; i += 2) {
				const px = Math.floor((centres[i] - minX) / resolution) - half;
				const py = Math.floor((maxY - centres[i + 1]) / resolution) - half;
				for (let y = Math.max(0, py); y < Math.min(height, py + dot); y++) {
					for (let x = Math.max(0, px); x < Math.min(width, px + dot); x++) {
						const p = (y * width + x) * 4;
						pixels[p] = r;
						pixels[p + 1] = g;
						pixels[p + 2] = b;
						pixels[p + 3] = alpha;
					}
				}
			}
		}
	}
}

export { addCells, paintCentres, rgb, runTiles, tileKey, tilesIn, OUTLINE_MAX_RESOLUTION, TILE };
export type { RunTiles, Tile };
