import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type ToolId = "annotations" | "cellcount" | "rotate" | "depth" | "ruler" | "adjustments" | "realtime" | "collections" | "messages" | "gallery" | "ai" | "user";

// A panel with groups another panel can ask to open one of.
type GroupTool = "annotations" | "cellcount";

// The tab each one lists its groups on.
const GROUPS_TAB: Record<GroupTool, string> = { annotations: "select", cellcount: "groups" };

// What each panel is called, for anything that has to name one.
const TOOL_NAMES: Record<ToolId, string> = {
	annotations: "Annotations",
	cellcount: "Cell Count",
	rotate: "Rotate",
	depth: "Depth",
	ruler: "Ruler",
	adjustments: "Adjustments",
	realtime: "Collaboration",
	collections: "Collections",
	messages: "Messages",
	gallery: "Gallery",
	ai: "AI",
	user: "User",
};

interface ToolbarContextValue {
	activeTools: ToolId[];
	toggleTool: (id: ToolId) => void;
	// Opens it if it isn't already - for things like a comparison invite
	// that need a panel showing.
	openTool: (id: ToolId) => void;
	closeTool: (id: ToolId) => void;
	// Opens it and puts it on top. The click that asked for it has just brought
	// its own panel forward, so without this it can land behind that.
	raiseTool: (id: ToolId) => void;
	// The last one raised. count goes up each time, for the shell to act on.
	raised: { id: ToolId; count: number } | null;
	// Which tab each panel is on, for panels that have them - kept here
	// rather than in the panel so Present can follow the host's.
	panelTabs: Partial<Record<ToolId, string>>;
	setPanelTab: (id: ToolId, tab: string) => void;
	// Brings the panel forward on its Groups tab, with that group open.
	openGroup: (tool: GroupTool, groupId: string) => void;
	// The group a panel's been asked to open, until it takes it.
	groupRequest: { tool: GroupTool; groupId: string } | null;
	takeGroupRequest: () => void;
}

const ToolbarContext = createContext<ToolbarContextValue | null>(null);

function ToolbarContextProvider({ children }: { children: ReactNode }) {
	const [activeTools, setActiveTools] = useState<ToolId[]>([]);
	const [panelTabs, setPanelTabs] = useState<Partial<Record<ToolId, string>>>({});
	const [raised, setRaised] = useState<{ id: ToolId; count: number } | null>(null);
	const [groupRequest, setGroupRequest] = useState<{ tool: GroupTool; groupId: string } | null>(null);

	// A panel opens on its first tab again after being closed.
	const forgetTab = useCallback((id: ToolId) => {
		setPanelTabs((current) => {
			if (!(id in current)) return current;
			const next = { ...current };
			delete next[id];
			return next;
		});
	}, []);

	const toggleTool = (id: ToolId) => {
		if (activeTools.includes(id)) forgetTab(id);
		setActiveTools((current) => (current.includes(id) ? current.filter((tool) => tool !== id) : [...current, id]));
	};

	const openTool = useCallback((id: ToolId) => {
		setActiveTools((current) => (current.includes(id) ? current : [...current, id]));
	}, []);

	const raiseTool = useCallback(
		(id: ToolId) => {
			openTool(id);
			setRaised((current) => ({ id, count: (current?.count ?? 0) + 1 }));
		},
		[openTool],
	);

	const closeTool = useCallback(
		(id: ToolId) => {
			forgetTab(id);
			setActiveTools((current) => (current.includes(id) ? current.filter((tool) => tool !== id) : current));
		},
		[forgetTab],
	);

	const setPanelTab = useCallback((id: ToolId, tab: string) => {
		setPanelTabs((current) => (current[id] === tab ? current : { ...current, [id]: tab }));
	}, []);

	const openGroup = useCallback(
		(tool: GroupTool, groupId: string) => {
			setPanelTab(tool, GROUPS_TAB[tool]);
			setGroupRequest({ tool, groupId });
			raiseTool(tool);
		},
		[setPanelTab, raiseTool],
	);
	const takeGroupRequest = useCallback(() => setGroupRequest(null), []);

	return (
		<ToolbarContext.Provider
			value={{ activeTools, toggleTool, openTool, closeTool, raiseTool, raised, panelTabs, setPanelTab, openGroup, groupRequest, takeGroupRequest }}
		>
			{children}
		</ToolbarContext.Provider>
	);
}

function useToolbarContext(): ToolbarContextValue {
	const context = useContext(ToolbarContext);
	if (!context) {
		throw new Error("useToolbarContext must be used within a ToolbarContextProvider");
	}
	return context;
}

// For a Groups tab: opens the group another panel asked for, once.
function useGroupRequest(tool: GroupTool, open: (groupId: string) => void) {
	const { groupRequest, takeGroupRequest } = useToolbarContext();
	useEffect(() => {
		if (groupRequest?.tool !== tool) return;
		open(groupRequest.groupId);
		takeGroupRequest();
	}, [groupRequest, tool, open, takeGroupRequest]);
}

export { ToolbarContextProvider, useToolbarContext, useGroupRequest, TOOL_NAMES };
export type { GroupTool, ToolId };
