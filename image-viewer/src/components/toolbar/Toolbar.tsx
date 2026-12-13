import { useEffect, useState } from "react";
import { useToolbarContext } from "../../context/ToolbarContext";
import { useAuthContext } from "../../context/AuthContext";
import adjustmentsIconSvg from "../../icons/adjustments.svg?raw";
import annotationsIconSvg from "../../icons/annotations.svg?raw";
import cellcountIconSvg from "../../icons/cellcount.svg?raw";
import fullscreenEnterIconSvg from "../../icons/fullscreen-enter.svg?raw";
import fullscreenExitIconSvg from "../../icons/fullscreen-exit.svg?raw";
import rotateIconSvg from "../../icons/rotate.svg?raw";
import depthIconSvg from "../../icons/depth.svg?raw";
import rulerIconSvg from "../../icons/ruler.svg?raw";
import realtimeIconSvg from "../../icons/realtime.svg?raw";
import collectionsIconSvg from "../../icons/collections.svg?raw";
import messagesIconSvg from "../../icons/messages.svg?raw";
import galleryIconSvg from "../../icons/gallery.svg?raw";
import handIconSvg from "../../icons/hand.svg?raw";
import { useMessagingContext } from "../../context/MessagingContext";
import { isTypingTarget } from "../../typing";
import { useSliceContext } from "../../context/SliceContext";
import { useMapTally } from "../collections/map/useMapTally";
import { offTheMap } from "../collections/map/layers";
import { setHandTracking, useHandTracking } from "../hand-tracking/handTrackingSwitch";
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
	| "gallery"
	| "hand";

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
	"hand",
];

interface ToolbarProps {
	tools?: ToolName[];
}

function Toolbar({ tools: wanted = DEFAULT_TOOLS }: ToolbarProps) {
	const { activeTools, toggleTool, closeTool } = useToolbarContext();
	const { volume } = useSliceContext();
	const { user } = useAuthContext();
	const { unread } = useMessagingContext();
	const offNote = offTheMap(useMapTally());
	// A guest has no collections of their own - only the session they came in on,
	// which is on one slide - and isn't a named person anyone can message.
	const tools = user.guest ? wanted.filter((tool) => tool !== "collections" && tool !== "messages" && tool !== "gallery") : wanted;
	const [isFullscreen, setIsFullscreen] = useState(false);
	const handTracking = useHandTracking();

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

	return (
		<div className="toolbar" data-testid="toolbar">
			{tools.includes("fullscreen") && (
				<button type="button" className="toolbar-button" title="Toggle fullscreen (F)" onClick={toggleFullscreen}>
					<Icon svg={isFullscreen ? fullscreenExitIconSvg : fullscreenEnterIconSvg} />
				</button>
			)}
			{tools.includes("gallery") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("gallery") ? " toolbar-button--active" : ""}`}
					title="Gallery"
					onClick={() => toggleTool("gallery")}
				>
					<Icon svg={galleryIconSvg} />
				</button>
			)}
			{tools.includes("annotations") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("annotations") ? " toolbar-button--active" : ""}`}
					title="Annotations"
					onClick={() => toggleTool("annotations")}
				>
					<Icon svg={annotationsIconSvg} />
				</button>
			)}
			{tools.includes("cellcount") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("cellcount") ? " toolbar-button--active" : ""}`}
					title="Cell Count"
					onClick={() => toggleTool("cellcount")}
				>
					<Icon svg={cellcountIconSvg} />
				</button>
			)}
			{tools.includes("rotate") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("rotate") ? " toolbar-button--active" : ""}`}
					title="Rotate image"
					onClick={() => toggleTool("rotate")}
				>
					<Icon svg={rotateIconSvg} />
				</button>
			)}
			{tools.includes("depth") && volume && (
				<button
					type="button"
					className={`toolbar-button${depthOpen ? " toolbar-button--active" : ""}`}
					title="Depth - move through the slices"
					onClick={() => toggleTool("depth")}
				>
					<Icon svg={depthIconSvg} />
				</button>
			)}
			{tools.includes("ruler") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("ruler") ? " toolbar-button--active" : ""}`}
					title="Measure distance"
					onClick={() => toggleTool("ruler")}
				>
					<Icon svg={rulerIconSvg} />
				</button>
			)}
			{tools.includes("adjustments") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("adjustments") ? " toolbar-button--active" : ""}`}
					title="Adjustments"
					onClick={() => toggleTool("adjustments")}
				>
					<Icon svg={adjustmentsIconSvg} />
				</button>
			)}
			{tools.includes("realtime") && (
				<button
					type="button"
					className={`toolbar-button${activeTools.includes("realtime") ? " toolbar-button--active" : ""}`}
					title="Collaboration"
					onClick={() => toggleTool("realtime")}
				>
					<Icon svg={realtimeIconSvg} />
				</button>
			)}
			{tools.includes("collections") && (
				<button
					type="button"
					className={`toolbar-button toolbar-button--badged${activeTools.includes("collections") ? " toolbar-button--active" : ""}`}
					// The title stays "Collections" - it's how the button's found. How many
					// are off the map goes on the dot, and to screen readers as a description.
					title="Collections"
					aria-description={offNote && !activeTools.includes("collections") ? offNote : undefined}
					onClick={() => toggleTool("collections")}
				>
					<Icon svg={collectionsIconSvg} />
					{/* Something's off the map and the tab that says why is closed. */}
					{offNote && !activeTools.includes("collections") && <span className="toolbar-dot" title={offNote} aria-hidden="true" />}
				</button>
			)}
			{tools.includes("messages") && (
				<button
					type="button"
					className={`toolbar-button toolbar-button--badged${activeTools.includes("messages") ? " toolbar-button--active" : ""}`}
					title={unread > 0 ? `Messages (${unread} unread)` : "Messages"}
					onClick={() => toggleTool("messages")}
				>
					<Icon svg={messagesIconSvg} />
					{unread > 0 && <span className="toolbar-badge">{unread > 99 ? "99+" : unread}</span>}
				</button>
			)}
			{tools.includes("hand") && (
				<button
					type="button"
					className={`toolbar-button${handTracking ? " toolbar-button--active" : ""}`}
					title={handTracking ? "Hand tracking on - turn the camera off" : "Hand tracking - draw with a pinch, using the camera"}
					aria-pressed={handTracking}
					onClick={() => setHandTracking(!handTracking)}
				>
					<Icon svg={handIconSvg} />
				</button>
			)}
		</div>
	);
}

export default Toolbar;
export type { ToolName };
