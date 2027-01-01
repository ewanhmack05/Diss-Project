import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useMemo, useState, type CSSProperties, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import type { DockSide } from "./dock";
import { PanelContext } from "../panel/PanelContext";
import Icon from "../../icons/Icon";
import closeSvg from "../../icons/close.svg?raw";
import type { MenuItem } from "../panel/menuItems";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { panelLayout } from "../panel/panelLayout";
import "../panel/panel.css";
import "./DraggablePanel.css";

// Its place on an edge. Two or more open panels sharing one lay themselves out
// compact (see panelLayout.ts).
interface DockSlot {
	side: DockSide;
	index: number;
	count: number;
	// How deep the edge is - see dock.ts's edgeSizeEm.
	sizeEm: number;
}

interface DraggablePanelProps {
	id: string;
	title: string;
	x: number;
	y: number;
	// null while floating.
	dock: DockSlot | null;
	// Docked, it's the whole edge's (see App.tsx).
	zIndex: number;
	// Lets the caller measure the panel's real on-screen position directly
	// (see App.tsx's handleDragStart) rather than trusting dnd-kit's own
	// cached rect for it, which doesn't get remeasured just because our own
	// CSS repositioned the node (e.g. by docking it).
	panelRef?: RefObject<HTMLDivElement | null>;
	// Fires on pointerdown anywhere on the panel (header, body, its
	// controls) - like an OS window, pressing down on it at all is enough to
	// bring it to front, not just grabbing the title bar.
	onActivate?: () => void;
	// Keeps this panel fully mounted (its own state, dnd-kit's tracking on
	// it) but invisible. Used while dragging a panel that started out docked
	// (a ghost stands in for it - see App.tsx's DragOverlay/activeDragId), and
	// for the one frame a newly opened panel is measured before it's placed.
	hidden?: boolean;
	onClose: () => void;
	// For a right-click on its title bar.
	menu: MenuItem[];
	children: ReactNode;
}

function DraggablePanel({
	id,
	title,
	x,
	y,
	dock,
	zIndex,
	panelRef,
	onActivate,
	hidden = false,
	onClose,
	menu,
	children,
}: DraggablePanelProps) {
	const { attributes, listeners, setNodeRef, transform } = useDraggable({ id });
	const [actions, setActions] = useState<HTMLDivElement | null>(null);
	const [lead, setLead] = useState<HTMLDivElement | null>(null);
	// The handle can hold buttons (PanelLead) - pressing one mustn't pick the panel up.
	const handleListeners = useMemo(
		() =>
			Object.fromEntries(
				Object.entries(listeners ?? {}).map(([name, listener]) => [
					name,
					(event: SyntheticEvent) => {
						if (!(event.target as Element).closest?.("button")) listener(event);
					},
				]),
			),
		[listeners],
	);
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${title}`, menu);
	const layout = panelLayout(dock?.side ?? null, dock?.count ?? 1);

	const setRefs = (node: HTMLDivElement | null) => {
		setNodeRef(node);
		if (panelRef) panelRef.current = node;
	};

	// Docked position/size comes from DraggablePanel.css, not x/y - but the
	// drag transform still applies on top of it, so grabbing the header and
	// pulling away from the dock tracks the cursor immediately rather than
	// waiting for the drop to take effect.
	const place = dock ? { "--dock-index": dock.index, "--dock-count": dock.count, "--dock-size": `${dock.sizeEm}em` } : { left: x, top: y };
	const style: CSSProperties = {
		...place,
		zIndex,
		visibility: hidden ? "hidden" : undefined,
		transform: transform ? CSS.Translate.toString(transform) : undefined,
	};

	const dockedClasses = dock ? ` draggable-panel--docked draggable-panel--docked-${dock.side}${dock.index > 0 ? " draggable-panel--divided" : ""}` : "";

	return (
		<div ref={setRefs} className={`draggable-panel${dockedClasses}`} style={style} onPointerDown={onActivate} data-layout={layout}>
			<div className="draggable-panel-header">
				<div className="draggable-panel-handle" {...handleListeners} {...attributes} onContextMenu={onContextMenu}>
					<span className="draggable-panel-title">{title}</span>
					<div ref={setLead} className="draggable-panel-lead" />
				</div>
				<div ref={setActions} className="draggable-panel-actions" />
				<button type="button" className="draggable-panel-close" onClick={onClose} aria-label={`Close ${title}`}>
					<Icon svg={closeSvg} size={16} />
				</button>
			</div>
			{popup}
			<div className="draggable-panel-body themed-scroll">
				<PanelContext.Provider value={{ layout, docked: dock !== null, actions, lead, handle: { ...handleListeners, onContextMenu } }}>{children}</PanelContext.Provider>
			</div>
		</div>
	);
}

export default DraggablePanel;
