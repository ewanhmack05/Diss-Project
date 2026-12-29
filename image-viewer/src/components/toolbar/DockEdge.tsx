import type { CSSProperties } from "react";
import type { DockSide } from "./dock";
import "./DockEdge.css";

interface DockEdgeProps {
	side: DockSide;
	zIndex: number;
	// Width at the sides, height along the top and bottom - see dock.ts's
	// edgeSizeEm.
	sizeEm: number;
}

// The strip behind whatever's docked along one screen edge - its shadow, and
// what navigation.ts measures. The panels aren't inside it: they place
// themselves over it (see DraggablePanel.css), so docking one doesn't move it
// to a new parent and start it again.
function DockEdge({ side, zIndex, sizeEm }: DockEdgeProps) {
	const depth = `${sizeEm}em`;
	const style: CSSProperties = side === "left" || side === "right" ? { zIndex, width: depth } : { zIndex, height: depth };
	return <div className={`dock-edge dock-edge--${side}`} style={style} />;
}

export default DockEdge;
