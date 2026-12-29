import type { ChoiceSpec } from "../../choicePreference";

// Your own setting, from the user panel. The scanner works in blocks, so the
// scan ends in steps against the black round it. On, the tiler rounds them off
// (see its ScanEdge.cs).
type SmoothEdges = "off" | "on";

const SMOOTH_EDGES: ChoiceSpec<SmoothEdges> = { key: "smoothEdges", choices: ["off", "on"], fallback: "off" };

export { SMOOTH_EDGES };
export type { SmoothEdges };
