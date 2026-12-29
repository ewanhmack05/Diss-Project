import { applyRuns } from "./viewedMask";

// What the people in a session have viewed, for its host - see
// GET /collections/{id}/viewedareas in annotation-store's README.
interface MemberArea {
	userId: string;
	// Which slice of a z-stack, 0 on a flat slide.
	slice: number;
	columns: number;
	rows: number;
	runs: number[];
	started: string;
	updated: string;
}

// Picked instead of a person: what they've viewed between them, so what's
// left dim is what nobody has.
const EVERYONE = "everyone";

// Cells the picked person has viewed, on a grid this size. None if they've
// viewed nothing.
function seenBy(areas: readonly MemberArea[], picked: string, columns: number, rows: number): Uint8Array {
	const seen = new Uint8Array(columns * rows);
	for (const area of areas) {
		if (picked !== EVERYONE && area.userId !== picked) continue;
		if (area.columns === columns && area.rows === rows) applyRuns(seen, area.runs);
	}
	return seen;
}

export { EVERYONE, seenBy };
export type { MemberArea };
