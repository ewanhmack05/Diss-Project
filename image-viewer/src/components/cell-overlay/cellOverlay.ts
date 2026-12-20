import { classOf, colourOf, featuresOf, flipGeometry, needsFlip, validGeometry, type Geometry } from "../collections/collectionGeoJson";

type Ring = number[][];

interface OverlayClass {
	name: string;
	colour: string;
	// Each cell's rings, in map space.
	cells: Ring[][];
}

// Cell outlines laid over the slide from a file - looked at, never saved.
interface CellOverlay {
	fileName: string;
	classes: OverlayClass[];
	// Features that weren't outlines, and outlines with broken rings.
	skipped: number;
	// What the detector run was, if the file says (cellvit_to_app.py --run).
	run: { runId?: string; model?: string; classifier?: string; startedAt?: number; finishedAt?: number; area?: number[] };
}

// Only the fields that are the right type - it's a file anyone could have written.
function runDetails(json: unknown): CellOverlay["run"] {
	const run = json && typeof json === "object" ? (json as { run?: unknown }).run : null;
	if (!run || typeof run !== "object") return {};
	const out: CellOverlay["run"] = {};
	const r = run as Record<string, unknown>;
	for (const key of ["runId", "model", "classifier"] as const) if (typeof r[key] === "string" && r[key]) out[key] = (r[key] as string).slice(0, 128);
	for (const key of ["startedAt", "finishedAt"] as const) if (typeof r[key] === "number" && Number.isFinite(r[key])) out[key] = r[key] as number;
	if (Array.isArray(r.area) && r.area.length >= 6 && r.area.length % 2 === 0 && r.area.every(Number.isFinite)) out.area = r.area as number[];
	return out;
}

// Outlines from a GeoJSON file, such as CellViT++'s cells file once
// scripts/cellvit_to_app.py has moved it into slide pixels. Each Polygon, or
// each part of a MultiPolygon, is a cell, grouped by class. Throws if there
// are none.
function parseCellOverlay(fileText: string, fileName: string): CellOverlay {
	let json: unknown;
	try {
		json = JSON.parse(fileText);
	} catch {
		throw new Error("This file isn't valid JSON");
	}
	const features = featuresOf(json);
	if (!features) throw new Error("This file isn't GeoJSON");

	const read = features.map((feature) => {
		const { geometry, properties } = (feature ?? {}) as { geometry?: unknown; properties?: unknown };
		return {
			raw: geometry as { type?: unknown; coordinates?: unknown } | null | undefined,
			properties: (properties && typeof properties === "object" ? properties : {}) as Record<string, unknown>,
		};
	});
	// Checked a cell at a time - CellViT++ puts a whole class in one
	// MultiPolygon, and one bad ring shouldn't lose all of them.
	const cellsOf = (raw: (typeof read)[number]["raw"]): { cells: Geometry[]; bad: number } => {
		if (raw?.type === "Polygon") {
			const cell = validGeometry(raw);
			return cell ? { cells: [cell], bad: 0 } : { cells: [], bad: 1 };
		}
		if (raw?.type !== "MultiPolygon" || !Array.isArray(raw.coordinates)) return { cells: [], bad: 1 };
		const cells = raw.coordinates.flatMap((coordinates) => {
			const cell = validGeometry({ type: "Polygon", coordinates });
			return cell ? [cell] : [];
		});
		return { cells, bad: raw.coordinates.length - cells.length };
	};
	const parts = read.map(({ raw, properties }) => ({ properties, ...cellsOf(raw) }));
	const flip = needsFlip(parts.flatMap((p) => p.cells));

	const classes = new Map<string, OverlayClass>();
	let skipped = 0;
	for (const { properties, cells, bad } of parts) {
		skipped += bad;
		if (cells.length === 0) continue;
		const name = classOf(properties);
		const found = classes.get(name) ?? { name, colour: colourOf(properties), cells: [] };
		// A loop, not push(...cells) - a class can have hundreds of thousands.
		for (const cell of cells) found.cells.push((flip ? flipGeometry(cell) : cell).coordinates as Ring[]);
		classes.set(name, found);
	}
	if (classes.size === 0) throw new Error("There are no cell outlines in this file");
	return { fileName, classes: [...classes.values()], skipped, run: runDetails(json) };
}

export { parseCellOverlay };
export type { CellOverlay, OverlayClass };
