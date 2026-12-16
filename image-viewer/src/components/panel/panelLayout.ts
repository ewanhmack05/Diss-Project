import type { DockSide } from "../toolbar/dock";

// How a panel lays itself out. Tall: floating, or docked left/right. Wide:
// docked top/bottom. Compact: sharing its edge with another panel.
type PanelLayout = "tall-full" | "tall-compact" | "wide-full" | "wide-compact";

function panelLayout(side: DockSide | null, panelsOnEdge: number): PanelLayout {
	const wide = side === "top" || side === "bottom";
	const compact = side !== null && panelsOnEdge > 1;
	return `${wide ? "wide" : "tall"}-${compact ? "compact" : "full"}`;
}

export { panelLayout };
export type { PanelLayout };
