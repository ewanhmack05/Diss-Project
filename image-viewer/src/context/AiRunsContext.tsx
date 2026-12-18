import { HubConnectionBuilder, LogLevel, type HubConnection } from "@microsoft/signalr";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	addBatch,
	fileRun,
	finishRun,
	liveRun,
	runFromSnapshot,
	type AiRun,
	type DetectedBatch,
	type RunEnd,
	type RunSnapshot,
	type RunStart,
} from "../components/ai/aiRuns";
import { parseCellOverlay } from "../components/cell-overlay/cellOverlay";
import { useAuthContext } from "./AuthContext";
import { useImageViewerContext } from "./ImageViewerContext";

type LiveStatus = "off" | "connecting" | "connected" | "offline";

interface AiRunsContextValue {
	// This slide's runs, oldest first - live ones from the hub and any loaded
	// from a file. Nothing here is saved; "Open in" puts a run in a collection.
	runs: AiRun[];
	// Goes up whenever a run gains cells or changes, since runs grow in place.
	version: number;
	shown: ReadonlySet<string>;
	live: LiveStatus;
	toggle: (runId: string) => void;
	// Throws with a message to show if the file can't be used.
	loadFile: (fileName: string, fileText: string) => void;
	remove: (runId: string) => void;
	// For the map, once it has drawn these batches.
	markShown: (drawn: { runId: string; index: number }[], at: number) => void;
}

const AiRunsContext = createContext<AiRunsContextValue | null>(null);

const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30000;

interface SlideRuns {
	slideId: string;
	runs: Map<string, AiRun>;
	shown: Set<string>;
}

// Detector runs on the slide you're looking at. Live ones come from the
// hub's /hubs/detections as each batch finishes (docs/live-detection.md).
function AiRunsContextProvider({ hubUrl, children }: { hubUrl?: string; children: ReactNode }) {
	const { getAccessToken } = useAuthContext();
	const { slideId } = useImageViewerContext().source;
	const [version, setVersion] = useState(0);
	const [live, setLive] = useState<LiveStatus>(hubUrl ? "connecting" : "off");
	const bump = useCallback(() => setVersion((v) => v + 1), []);

	// Runs belong to one slide's pixels, so another slide starts empty. Kept
	// in a ref because batches add to them in place.
	const slideRef = useRef<SlideRuns>({ slideId, runs: new Map(), shown: new Set() });
	if (slideRef.current.slideId !== slideId) slideRef.current = { slideId, runs: new Map(), shown: new Set() };
	const slideIdRef = useRef(slideId);
	const connectionRef = useRef<HubConnection | null>(null);

	// Only this slide's - the hub can still be sending the last one's for a moment.
	const forThisSlide = useCallback((id: string) => slideRef.current.runs.get(id), []);

	const watch = useCallback(
		async (connection: HubConnection, slide: string) => {
			const snapshots = await connection.invoke<RunSnapshot[]>("Watch", slide);
			const current = slideRef.current;
			if (current.slideId !== slide) return;
			for (const snapshot of snapshots ?? []) {
				// One loaded from its file already is the better copy.
				if (current.runs.get(snapshot.run.runId)?.source === "file") continue;
				const run = runFromSnapshot(snapshot);
				current.runs.set(run.id, run);
				// One still going is what you'd want to watch.
				if (run.status === "running") current.shown.add(run.id);
			}
			bump();
		},
		[bump],
	);

	useEffect(() => {
		if (!hubUrl) return;
		const connection = new HubConnectionBuilder()
			.withUrl(`${hubUrl}/hubs/detections`, { accessTokenFactory: getAccessToken })
			.withAutomaticReconnect()
			.configureLogging(LogLevel.None)
			.build();
		connectionRef.current = connection;

		connection.on("RunStarted", (start: RunStart) => {
			const current = slideRef.current;
			if (start.slideId !== current.slideId) return;
			current.runs.set(start.runId, liveRun(start));
			current.shown.add(start.runId);
			bump();
		});
		connection.on("BatchDetected", (batch: DetectedBatch) => {
			const run = forThisSlide(batch.runId);
			if (run?.source === "live" && addBatch(run, batch)) bump();
		});
		connection.on("RunFinished", (end: RunEnd) => {
			const run = forThisSlide(end.runId);
			if (run?.source !== "live") return;
			finishRun(run, end);
			bump();
		});
		// Anything missed while away comes back in the snapshot.
		connection.onreconnected(() => {
			setLive("connected");
			watch(connection, slideIdRef.current).catch(() => {});
		});
		connection.onreconnecting(() => setLive("connecting"));

		let stopped = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		let retryMs = RETRY_MIN_MS;
		const start = async () => {
			setLive("connecting");
			try {
				await connection.start();
				if (stopped) return;
				setLive("connected");
				retryMs = RETRY_MIN_MS;
				await watch(connection, slideIdRef.current);
			} catch {
				if (stopped) return;
				// Quietly - RealtimeContext already says when the hub can't be reached.
				setLive("offline");
				retryTimer = setTimeout(start, retryMs);
				retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
			}
		};
		connection.onclose(() => {
			if (stopped) return;
			setLive("offline");
			retryTimer = setTimeout(start, retryMs);
		});
		start();
		return () => {
			stopped = true;
			clearTimeout(retryTimer);
			connectionRef.current = null;
			connection.stop().catch(() => {});
		};
	}, [hubUrl, getAccessToken, bump, forThisSlide, watch]);

	// Moving slide swaps which slide's runs the hub sends.
	useEffect(() => {
		slideIdRef.current = slideId;
		const connection = connectionRef.current;
		if (connection?.state !== "Connected") return;
		watch(connection, slideId).catch(() => {});
		return () => {
			if (connection.state === "Connected") connection.invoke("Unwatch", slideId).catch(() => {});
		};
	}, [slideId, watch]);

	const toggle = useCallback(
		(runId: string) => {
			const { shown } = slideRef.current;
			if (!shown.delete(runId)) shown.add(runId);
			bump();
		},
		[bump],
	);

	const loadFile = useCallback(
		(fileName: string, fileText: string) => {
			const overlay = parseCellOverlay(fileText, fileName);
			const current = slideRef.current;
			// The final file of a run that was live takes its place: CellViT++
			// has removed the cells it counted twice by then.
			const run = fileRun(overlay, current.slideId, overlay.run, crypto.randomUUID());
			current.runs.delete(run.id);
			current.runs.set(run.id, run);
			current.shown.add(run.id);
			bump();
		},
		[bump],
	);

	const remove = useCallback(
		(runId: string) => {
			const current = slideRef.current;
			current.runs.delete(runId);
			current.shown.delete(runId);
			bump();
		},
		[bump],
	);

	const markShown = useCallback((drawn: { runId: string; index: number }[], at: number) => {
		for (const { runId, index } of drawn) {
			const timing = slideRef.current.runs.get(runId)?.timings.find((t) => t.index === index);
			if (timing && timing.shownAt === undefined) timing.shownAt = at;
		}
	}, []);

	const current = slideRef.current;
	const value = useMemo(
		() => ({
			runs: [...current.runs.values()].sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity)),
			version,
			shown: new Set(current.shown) as ReadonlySet<string>,
			live,
			toggle,
			loadFile,
			remove,
			markShown,
		}),
		// The slide's runs change in place, so version and the slide are what say they did.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[current, version, live, toggle, loadFile, remove, markShown],
	);
	return <AiRunsContext.Provider value={value}>{children}</AiRunsContext.Provider>;
}

function useAiRunsContext(): AiRunsContextValue {
	const context = useContext(AiRunsContext);
	if (!context) {
		throw new Error("useAiRunsContext must be used within an AiRunsContextProvider");
	}
	return context;
}

export { AiRunsContextProvider, useAiRunsContext };
export type { LiveStatus };
