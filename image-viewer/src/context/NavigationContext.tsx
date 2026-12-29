import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRealtimeContext } from "./RealtimeContext";
import { useToolbarContext, TOOL_NAMES, type ToolId } from "./ToolbarContext";
import { useToastContext } from "./ToastContext";
import { useAdjustmentsContext } from "./AdjustmentsContext";
import { useDrawContext } from "./DrawContext";
import { useCellCountDrawContext } from "./CellCountDrawContext";
import { useAnnotationStoreContext } from "./AnnotationStoreContext";
import { useCellCountStoreContext } from "./CellCountStoreContext";
import { useSliceContext, type VolumeSettings } from "./SliceContext";
import {
	followedCut,
	hostDepth,
	lookIn3d,
	leaderOf,
	panelChanges,
	tabChanges,
	type NavigationMode,
	type Participant,
	type Screen,
	type Viewport,
	viewportsHidden,
} from "../components/realtime/realtime";
import { readViewport } from "../components/realtime/readPeople";
import type { ImageAdjustmentValues } from "../components/adjustments/adjustments";

interface NavigationContextValue {
	mode: NavigationMode;
	// Who to follow - null when you're the host, or they're not here.
	leader: Participant | null;
	// Whether your view is on the host's right now. In Follow you can move
	// away (see breakAway), in Present you can't.
	following: boolean;
	// The host's moving everyone, you included.
	presenting: boolean;
	// Nobody's viewport is drawn, on the map or in 3D - see viewportsHidden.
	viewportsHidden: boolean;
	// The host's screen while they present - null otherwise.
	hostScreen: Screen | null;
	// You moved the map yourself. Only does anything in Follow.
	breakAway: () => void;
	followAgain: () => void;
	// Where the host asked you to look, once you said yes, or someone you went
	// to. The map goes there once for each new one (see MapNode).
	lookAt: { viewport: Viewport; id: number } | null;
	// Takes you to where someone's looking: their slice, and into 3D to their
	// camera if they're in it, or back to 2D if they aren't.
	goTo: (viewport: Viewport) => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

// Follow me and Present (see RealTimePanel). The map does the moving (see
// MapNode) - this works out whether to, and in Present copies the rest of
// the host's screen: panels, the tab each is on, and image adjustments.
function NavigationContextProvider({ children }: { children: ReactNode }) {
	const { me, others, navigation: mode, sendScreen, onRequest } = useRealtimeContext();
	const { addToast } = useToastContext();
	const [lookAt, setLookAt] = useState<{ viewport: Viewport; id: number } | null>(null);
	const { activeTools, openTool, closeTool, panelTabs, setPanelTab } = useToolbarContext();
	const { values: adjustments, setValues: setAdjustments } = useAdjustmentsContext();
	const { pending: drawing } = useDrawContext();
	const { pending: counting } = useCellCountDrawContext();
	const { selectedAnnotationId, setSelectedAnnotationId, viewedAnnotationId, setViewedAnnotationId } = useAnnotationStoreContext();
	const { selectedCellCountId, viewedCellCountId, setSelectedCellCountId, setViewedCellCountId } = useCellCountStoreContext();
	const { volume, view, setView, settings, changeSettings, showSlice, showPulse, goToCamera } = useSliceContext();
	const [brokeAway, setBrokeAway] = useState(false);
	// A new mode starts everyone on the host again.
	const [modeBefore, setModeBefore] = useState(mode);
	if (mode !== modeBefore) {
		setModeBefore(mode);
		setBrokeAway(false);
	}

	const leader = me?.host ? null : leaderOf(others);
	const following = mode !== "free" && !!leader && (mode === "present" || !brokeAway);

	// Everyone says what's on their screen - it only goes when it changes.
	useEffect(() => {
		sendScreen({
			panels: activeTools,
			tabs: panelTabs,
			adjustments,
			viewedCellCountId,
			viewedAnnotationId,
			editingAnnotationId: selectedAnnotationId,
			editingCellCountId: selectedCellCountId,
			depth: volume ? { view, settings } : null,
		});
	}, [
		activeTools,
		panelTabs,
		adjustments,
		viewedCellCountId,
		viewedAnnotationId,
		selectedAnnotationId,
		selectedCellCountId,
		volume,
		view,
		settings,
		sendScreen,
	]);

	// In Present, open and close what the host does. Only changes are copied,
	// so you can still open something else yourself in between.
	// Present ending, or the host going, leaves everything as it is.
	const presenting = mode === "present" && !!leader;
	const hostScreen = presenting ? (leader?.screen ?? null) : null;
	const hostPanelsKey = (hostScreen?.panels ?? []).join(",");
	const lastHostPanelsRef = useRef<string[]>([]);
	useEffect(() => {
		if (!presenting) {
			lastHostPanelsRef.current = [];
			return;
		}
		const now = hostPanelsKey ? hostPanelsKey.split(",") : [];
		const { open, close } = panelChanges(lastHostPanelsRef.current, now);
		lastHostPanelsRef.current = now;
		open.forEach((panel) => openTool(panel as ToolId));
		close.forEach((panel) => closeTool(panel as ToolId));
	}, [presenting, hostPanelsKey, openTool, closeTool]);

	// Same for the tab inside each panel. Left alone while you're part way
	// through drawing or counting there, so that isn't thrown away - it
	// catches up once you're done. Leaving Saved drops what was open in it,
	// same as clicking the tab does.
	const hostTabsKey = JSON.stringify(hostScreen?.tabs ?? {});
	const lastHostTabsRef = useRef<Record<string, string>>({});
	useEffect(() => {
		if (!presenting) {
			lastHostTabsRef.current = {};
			return;
		}
		const now = JSON.parse(hostTabsKey) as Record<string, string>;
		const busy: Partial<Record<string, boolean>> = { annotations: !!drawing, cellcount: !!counting };
		const last = lastHostTabsRef.current;
		const changes = tabChanges(last, now).filter(([panel]) => !busy[panel]);
		changes.forEach(([panel, tab]) => {
			if (panel === "annotations" && tab !== "saved") {
				setSelectedAnnotationId(null);
				setViewedAnnotationId(null);
			}
			if (panel === "cellcount" && tab !== "saved") {
				setSelectedCellCountId(null);
				setViewedCellCountId(null);
			}
			setPanelTab(panel as ToolId, tab);
		});
		// Remember the host's tabs as they are now - one they've closed has gone
		// from the list - apart from any held back above, so those still count
		// as changes later.
		const next = { ...now };
		for (const panel of Object.keys(busy)) {
			if (!busy[panel]) continue;
			if (panel in last) next[panel] = last[panel];
			else delete next[panel];
		}
		lastHostTabsRef.current = next;
	}, [
		presenting,
		hostTabsKey,
		drawing,
		counting,
		setPanelTab,
		setSelectedAnnotationId,
		setViewedAnnotationId,
		setSelectedCellCountId,
		setViewedCellCountId,
	]);

	// A saved count the host shows on the map shows on yours. Only changes,
	// like the panels.
	const hostViewedCount = hostScreen?.viewedCellCountId ?? null;
	const lastHostViewedRef = useRef<string | null>(null);
	useEffect(() => {
		if (!presenting) {
			lastHostViewedRef.current = null;
			return;
		}
		if (hostViewedCount === lastHostViewedRef.current) return;
		lastHostViewedRef.current = hostViewedCount;
		setViewedCellCountId(hostViewedCount);
	}, [presenting, hostViewedCount, setViewedCellCountId]);

	// Same for an annotation the host picks out with View on map. A screen
	// from a viewer from before this has no viewedAnnotationId - that's none.
	const hostViewedAnnotation = hostScreen?.viewedAnnotationId ?? null;
	const lastHostViewedAnnotationRef = useRef<string | null>(null);
	useEffect(() => {
		if (!presenting) {
			lastHostViewedAnnotationRef.current = null;
			return;
		}
		if (hostViewedAnnotation === lastHostViewedAnnotationRef.current) return;
		lastHostViewedAnnotationRef.current = hostViewedAnnotation;
		setViewedAnnotationId(hostViewedAnnotation);
	}, [presenting, hostViewedAnnotation, setViewedAnnotationId]);

	// And the host's image adjustments, like their rotation. Yours come back
	// once Present ends.
	const hostAdjustmentsKey = hostScreen?.adjustments ? JSON.stringify(hostScreen.adjustments) : "";
	const ownAdjustmentsRef = useRef<ImageAdjustmentValues | null>(null);
	const adjustmentsRef = useRef(adjustments);
	useEffect(() => {
		adjustmentsRef.current = adjustments;
	});
	useEffect(() => {
		if (!hostAdjustmentsKey) return;
		if (!ownAdjustmentsRef.current) ownAdjustmentsRef.current = adjustmentsRef.current;
		setAdjustments(JSON.parse(hostAdjustmentsKey) as ImageAdjustmentValues);
	}, [hostAdjustmentsKey, setAdjustments]);
	useEffect(() => {
		if (presenting || !ownAdjustmentsRef.current) return;
		setAdjustments(ownAdjustmentsRef.current);
		ownAdjustmentsRef.current = null;
	}, [presenting, setAdjustments]);

	// On a volume, 2D or 3D goes with the host - only changes, like panels, so
	// Present starting puts you where they are. Present ending leaves you there.
	const presentedDepth = hostDepth(hostScreen, presenting, volume);
	const hostView = presentedDepth?.view ?? null;
	const lastHostViewRef = useRef<string | null>(null);
	useEffect(() => {
		if (!hostView) {
			lastHostViewRef.current = null;
			return;
		}
		if (hostView === lastHostViewRef.current) return;
		lastHostViewRef.current = hostView;
		setView(hostView);
	}, [hostView, setView]);

	// And how the block's drawn - cut, opacity, slices, depth, gap, guides -
	// like the adjustments: the host's while they present, yours back after.
	const hostSettingsKey = presentedDepth ? JSON.stringify(presentedDepth.settings) : "";
	const ownSettingsRef = useRef<VolumeSettings | null>(null);
	const settingsRef = useRef(settings);
	useEffect(() => {
		settingsRef.current = settings;
	});
	useEffect(() => {
		if (!hostSettingsKey) return;
		if (!ownSettingsRef.current) ownSettingsRef.current = settingsRef.current;
		changeSettings(JSON.parse(hostSettingsKey) as VolumeSettings);
	}, [hostSettingsKey, changeSettings]);
	useEffect(() => {
		if (hostSettingsKey || !ownSettingsRef.current) return;
		changeSettings(ownSettingsRef.current);
		ownSettingsRef.current = null;
	}, [hostSettingsKey, changeSettings]);

	// Under Follow, the host's cut too - it's part of where you're looking
	// into the block. Only changes, so cutting it yourself (which breaks Follow,
	// see useBlock) isn't fought.
	const cut = followedCut(leader?.screen, mode, following, volume);
	const cutKey = cut ? `${cut.cut} ${cut.cutPosition}` : "";
	useEffect(() => {
		if (!cutKey) return;
		const [axis, position] = cutKey.split(" ");
		changeSettings({ cut: axis as VolumeSettings["cut"], cutPosition: Number(position) });
	}, [cutKey, changeSettings]);

	// The host asking you to look somewhere or open a panel - a toast you can
	// say yes or no to. Nobody's asked to look while they're following, since
	// they're already there.
	const followingRef = useRef(following);
	// Read by the request handler, which isn't set up again for these.
	const volumeRef = useRef(volume);
	const viewRef = useRef(view);
	const othersRef = useRef(others);
	useEffect(() => {
		followingRef.current = following;
		volumeRef.current = volume;
		viewRef.current = view;
		othersRef.current = others;
	});
	const goTo = useCallback(
		(viewport: Viewport) => {
			const inBlock = lookIn3d(viewport, volumeRef.current);
			if (inBlock) {
				setView("3d");
				if (inBlock.slice !== null) showSlice(inBlock.slice);
				goToCamera(inBlock.camera);
				return;
			}
			if (viewRef.current === "3d") setView("2d");
			setLookAt((current) => ({ viewport, id: (current?.id ?? 0) + 1 }));
		},
		[setView, showSlice, goToCamera],
	);
	useEffect(
		() =>
			onRequest((request) => {
				if (request.kind === "look") {
					// From the 3D view: a pulse at the spot for anyone in 3D -
					// following or not - and Go takes you into 3D to their camera.
					const viewport = readViewport(request.data);
					if (!viewport) return;
					const inBlock = lookIn3d(request.data, volumeRef.current);
					const colour = othersRef.current.find((p) => p.connectionId === request.fromConnectionId)?.colour ?? "#fff";
					if (inBlock) showPulse(inBlock.point, colour);
					if (followingRef.current) return;
					const go = () => {
						goTo(viewport);
						if (inBlock) showPulse(inBlock.point, colour);
					};
					addToast(`${request.fromName} wants you to look at something${inBlock ? " in 3D" : ""}`, "info", {
						actions: [{ label: "Go", primary: true, onClick: go }, { label: "Not now" }],
					});
				} else if (request.kind === "openPanel") {
					const panel = request.data.panel as ToolId;
					const name = TOOL_NAMES[panel];
					if (!name) return;
					addToast(`${request.fromName} asks you to open ${name}`, "info", {
						actions: [{ label: "Open", primary: true, onClick: () => openTool(panel) }, { label: "Not now" }],
					});
				}
			}),
		[onRequest, addToast, openTool, showPulse, goTo],
	);

	const breakAway = useCallback(() => {
		if (mode === "follow") setBrokeAway(true);
	}, [mode]);

	const followAgain = useCallback(() => setBrokeAway(false), []);

	return (
		<NavigationContext.Provider value={{ mode, leader, following, viewportsHidden: viewportsHidden(mode, !!me?.host, following), presenting, hostScreen, breakAway, followAgain, lookAt, goTo }}>
			{children}
		</NavigationContext.Provider>
	);
}

function useNavigationContext(): NavigationContextValue {
	const context = useContext(NavigationContext);
	if (!context) {
		throw new Error("useNavigationContext must be used within a NavigationContextProvider");
	}
	return context;
}

export { NavigationContextProvider, useNavigationContext };
