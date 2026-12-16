import { createContext, useContext, type ReactNode } from "react";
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
}

const PanelContext = createContext<PanelContextValue>({ layout: "tall-full", docked: false, actions: null, lead: null });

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
// drags from around them - a press on a button doesn't start a drag.
function PanelLead({ children }: { children: ReactNode }) {
	const { lead } = useContext(PanelContext);
	return lead ? createPortal(children, lead) : null;
}

export { PanelContext, PanelActions, PanelLead, usePanelDocked, usePanelLayout };
