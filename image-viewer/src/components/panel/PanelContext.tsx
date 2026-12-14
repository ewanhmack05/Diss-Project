import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PanelLayout } from "./panelLayout";

interface PanelContextValue {
	layout: PanelLayout;
	// The panel header's action slot - PanelActions renders into it.
	actions: HTMLElement | null;
}

const PanelContext = createContext<PanelContextValue>({ layout: "tall-full", actions: null });

function usePanelLayout(): PanelLayout {
	return useContext(PanelContext).layout;
}

// Buttons for the panel's own header (search, new, filter, more), next to
// its title. Renders nothing until the header has mounted.
function PanelActions({ children }: { children: ReactNode }) {
	const { actions } = useContext(PanelContext);
	return actions ? createPortal(children, actions) : null;
}

export { PanelContext, PanelActions, usePanelLayout };
