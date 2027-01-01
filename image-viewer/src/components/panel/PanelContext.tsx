import { createContext, useContext, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PanelLayout } from "./panelLayout";

interface PanelContextValue {
	layout: PanelLayout;
	// Along an edge rather than floating.
	docked: boolean;
	// The panel header's action slot - PanelActions renders into it.
	actions: HTMLElement | null;
	// A slot next to the title, inside the drag handle - PanelLead renders into it.
	lead: HTMLElement | null;
	// What makes the header drag and open its menu.
	handle: HTMLAttributes<HTMLElement>;
}

const PanelContext = createContext<PanelContextValue>({ layout: "tall-full", docked: false, actions: null, lead: null, handle: {} });

function usePanelLayout(): PanelLayout {
	return useContext(PanelContext).layout;
}

function usePanelDocked(): boolean {
	return useContext(PanelContext).docked;
}

// Buttons for the panel's own header (search, new, filter, more), next to
// its title. Renders nothing until the header has mounted.
function PanelActions({ children }: { children: ReactNode }) {
	const { actions } = useContext(PanelContext);
	return actions ? createPortal(children, actions) : null;
}

// Controls right after the title (the gallery's arrows). The header still
// drags from around them - a press on a button doesn't start a drag. Events
// in a portal go to whoever rendered it, not to the header it's in, so they're
// handed to the header here.
function PanelLead({ children }: { children: ReactNode }) {
	const { lead, handle } = useContext(PanelContext);
	return lead
		? createPortal(
				<div className="draggable-panel-lead-items" {...handle}>
					{children}
				</div>,
				lead,
			)
		: null;
}

export { PanelContext, PanelActions, PanelLead, usePanelDocked, usePanelLayout };
