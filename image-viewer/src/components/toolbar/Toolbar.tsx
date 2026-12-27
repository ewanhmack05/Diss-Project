import { useEffect, useState, type ReactNode } from "react";
import { TOOL_NAMES, useToolbarContext, type ToolId } from "../../context/ToolbarContext";
import { useAuthContext } from "../../context/AuthContext";
import adjustmentsIconSvg from "../../icons/adjustments.svg?raw";
import annotationsIconSvg from "../../icons/annotations.svg?raw";
import cellcountIconSvg from "../../icons/cellcount.svg?raw";
import fullscreenEnterIconSvg from "../../icons/fullscreen-enter.svg?raw";
import fullscreenExitIconSvg from "../../icons/fullscreen-exit.svg?raw";
import navigationIconSvg from "../../icons/navigation.svg?raw";
import depthIconSvg from "../../icons/depth.svg?raw";
import rulerIconSvg from "../../icons/ruler.svg?raw";
import realtimeIconSvg from "../../icons/realtime.svg?raw";
import collectionsIconSvg from "../../icons/collections.svg?raw";
import messagesIconSvg from "../../icons/messages.svg?raw";
import galleryIconSvg from "../../icons/gallery.svg?raw";
import userIconSvg from "../../icons/user.svg?raw";
import { useMessagingContext } from "../../context/MessagingContext";
import { isTypingTarget } from "../../typing";
import { useSliceContext } from "../../context/SliceContext";
import { useMapTally } from "../collections/map/useMapTally";
import { offTheMap } from "../collections/map/layers";
import type { MenuItem } from "../panel/menuItems";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useShortcutWheelContext } from "../shortcut-wheel/ShortcutWheelContext";
import { toolMenuItems, type PanelDocking } from "./panelMenu";
import "./Toolbar.css";

function Icon({ svg }: { svg: string }) {
	return <span className="toolbar-icon" dangerouslySetInnerHTML={{ __html: svg }} />;
}

type ToolName =
	| "fullscreen"
	| "annotations"
	| "cellcount"
	| "rotate"
	| "depth"
	| "ruler"
	| "adjustments"
	| "realtime"
	| "collections"
	| "messages"
	| "gallery";

const DEFAULT_TOOLS: ToolName[] = [
	"fullscreen",
	"gallery",
	"annotations",
	"cellcount",
	"rotate",
	"depth",
	"ruler",
	"adjustments",
	"realtime",
	"collections",
	"messages",
];

interface ToolButtonProps {
	tool: ToolId;
	open: boolean;
	onToggle: () => void;
	menu: MenuItem[];
	title: string;
	description?: string;
	svg: string;
	className?: string;
	children?: ReactNode;
}

function ToolButton({ tool, open, onToggle, menu, title, description, svg, className, children }: ToolButtonProps) {
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${TOOL_NAMES[tool]}`, menu);
	return (
		<>
			<button
				type="button"
				className={["toolbar-button", className, open && "toolbar-button--active"].filter(Boolean).join(" ")}
				title={title}
				aria-description={description}
				onClick={onToggle}
				onContextMenu={onContextMenu}
			>
				<Icon svg={svg} />
				{children}
			</button>
			{popup}
		</>
	);
}

interface ToolbarProps {
	tools?: ToolName[];
	docking: PanelDocking;
}

function Toolbar({ tools: wanted = DEFAULT_TOOLS, docking }: ToolbarProps) {
	const { activeTools, toggleTool, closeTool, raiseTool } = useToolbarContext();
	const { slots, setSlot } = useShortcutWheelContext();
	const { volume } = useSliceContext();
	const { user } = useAuthContext();
	const { unread } = useMessagingContext();
	const offNote = offTheMap(useMapTally());
	// A guest has no collections of their own - only the session they came in on,
	// which is on one slide - and isn't a named person anyone can message.
	const tools = user.guest ? wanted.filter((tool) => tool !== "collections" && tool !== "messages" && tool !== "gallery") : wanted;
	const [isFullscreen, setIsFullscreen] = useState(false);

	// Depth is only for a volume. Moving to a flat slide closes it.
	const depthOpen = activeTools.includes("depth");
	useEffect(() => {
		if (!volume && depthOpen) closeTool("depth");
	}, [volume, depthOpen, closeTool]);

	const toggleFullscreen = () => {
		if (document.fullscreenElement) {
			document.exitFullscreen().catch(() => {});
		} else {
			document.documentElement.requestFullscreen().catch(() => {});
		}
	};

	useEffect(() => {
		const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
		document.addEventListener("fullscreenchange", onFullscreenChange);
		return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
	}, []);

	useEffect(() => {
		if (!tools.includes("fullscreen")) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "f" && e.key !== "F") return;
			if (isTypingTarget(e.target)) return;
			toggleFullscreen();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [tools]);

	const toolProps = (tool: ToolId) => {
		const open = activeTools.includes(tool);
		return {
			tool,
			open,
			onToggle: () => toggleTool(tool),
			menu: toolMenuItems({ tool, open, docking, slots, onRaise: () => raiseTool(tool), onSetSlot: setSlot }),
		};
	};

	return (
		<div className="toolbar" data-testid="toolbar">
			{tools.includes("fullscreen") && (
				<button type="button" className="toolbar-button" title="Toggle fullscreen (F)" onClick={toggleFullscreen}>
					<Icon svg={isFullscreen ? fullscreenExitIconSvg : fullscreenEnterIconSvg} />
				</button>
			)}
			{tools.includes("gallery") && <ToolButton {...toolProps("gallery")} title="Gallery" svg={galleryIconSvg} />}
			{tools.includes("annotations") && <ToolButton {...toolProps("annotations")} title="Annotations" svg={annotationsIconSvg} />}
			{tools.includes("cellcount") && <ToolButton {...toolProps("cellcount")} title="Cell Count" svg={cellcountIconSvg} />}
			{tools.includes("rotate") && <ToolButton {...toolProps("rotate")} title="Navigation" svg={navigationIconSvg} />}
			{tools.includes("depth") && volume && <ToolButton {...toolProps("depth")} title="Depth - move through the slices" svg={depthIconSvg} />}
			{tools.includes("ruler") && <ToolButton {...toolProps("ruler")} title="Measure distance" svg={rulerIconSvg} />}
			{tools.includes("adjustments") && <ToolButton {...toolProps("adjustments")} title="Adjustments" svg={adjustmentsIconSvg} />}
			{tools.includes("realtime") && <ToolButton {...toolProps("realtime")} title="Collaboration" svg={realtimeIconSvg} />}
			{tools.includes("collections") && (
				<ToolButton
					{...toolProps("collections")}
					// The title stays "Collections" - it's how the button's found. How many
					// are off the map goes on the dot, and to screen readers as a description.
					title="Collections"
					description={offNote && !activeTools.includes("collections") ? offNote : undefined}
					svg={collectionsIconSvg}
					className="toolbar-button--badged"
				>
					{/* Something's off the map and the tab that says why is closed. */}
					{offNote && !activeTools.includes("collections") && <span className="toolbar-dot" title={offNote} aria-hidden="true" />}
				</ToolButton>
			)}
			{tools.includes("messages") && (
				<ToolButton
					{...toolProps("messages")}
					title={unread > 0 ? `Messages (${unread} unread)` : "Messages"}
					svg={messagesIconSvg}
					className="toolbar-button--badged"
				>
					{unread > 0 && <span className="toolbar-badge">{unread > 99 ? "99+" : unread}</span>}
				</ToolButton>
			)}
			{/* Your own things, apart from the tools - kept at the far right. Always
			    there, whatever tools the viewer was given, since signing out is in it. */}
			<ToolButton {...toolProps("user")} title="User" svg={userIconSvg} className="toolbar-button--end" />
		</div>
	);
}

export default Toolbar;
export { DEFAULT_TOOLS };
export type { ToolName };
