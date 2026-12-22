import type { ChoiceSpec } from "../../choicePreference";

// Your own setting, from the user panel. The scanner works in blocks, so the
// scan ends in steps against the black round it. On, the tiler rounds them off
// (see its ScanEdge.cs).
type SmoothEdges = "off" | "on";

const SMOOTH_EDGES: ChoiceSpec<SmoothEdges> = { key: "smoothEdges", choices: ["off", "on"], fallback: "off" };

// Goes on the end of a tile's address. A different address each way, so the
// browser never shows one setting's kept tiles for the other.
function edgesQuery(smooth: boolean): string {
	return smooth ? "?smooth=true" : "";
}

export { SMOOTH_EDGES, edgesQuery };
export type { SmoothEdges };
