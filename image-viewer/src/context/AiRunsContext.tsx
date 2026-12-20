import { HubConnectionBuilder, LogLevel, type HubConnection, type ISubscription } from "@microsoft/signalr";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	addBatch,
	clockOffset,
	fileRun,
	finishRun,
	liveRun,
	missing,
	runFromSnapshot,
	type AiRun,
	type DetectedBatch,
	type RunEnd,
	type RunSnapshot,
	type RunStart,
} from "../components/ai/aiRuns";
import type { AreaTool, DetectionJob, DetectionQueue } from "../components/ai/areaRuns";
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
	// The classes to show of each run, by index. Not in it means all of them.
	picked: ReadonlyMap<string, ReadonlySet<number>>;
	// Adds or drops one class, or with null goes back to all of them.
	pick: (runId: string, classIndex: number | null) => void;
	// Throws with a message to show if the file can't be used.
	loadFile: (fileName: string, fileText: string) => void;
	remove: (runId: string) => void;
	// For the map, once it has drawn these batches.
	markShown: (drawn: { runId: string; index: number }[], at: number) => void;
	// Runs people have asked for, on every slide.
	queue: DetectionQueue;
	// The shape being drawn as an area, and the area picked on this slide. It
	// stays picked after a run, for trying another model on it.
	areaTool: AreaTool | null;
	setAreaTool: (tool: AreaTool | null) => void;
	area: DrawnArea | null;
	setArea: (area: DrawnArea | null) => void;
	// Runs the detector on the drawn area. Rejects with the hub's reason.
	requestRun: (classifier: string) => Promise<void>;
	cancelRun: (jobId: string) => Promise<void>;
}

interface DrawnArea {
	// Flat slide pixels, y down.
	points: number[];
	// To show, e.g. "1.3 mm²" or "same as Run 2".
	size: string;
}

const NO_QUEUE: DetectionQueue = { classifiers: [], jobs: [] };

const AiRunsContext = createContext<AiRunsContextValue | null>(null);

const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30000;
// Earlier batches come in far faster than live ones and each redraw covers
// the whole run, so they're drawn together this often.
const FETCH_DRAW_MS = 300;
const CLOCK_SAMPLES = 5;

interface SlideRuns {
	slideId: string;
	runs: Map<string, AiRun>;
	shown: Set<string>;
	picked: Map<string, ReadonlySet<number>>;
}

// Detector runs on the slide you're looking at. Live ones come from the
// hub's /hubs/detections as each batch finishes (docs/live-detection.md).
function AiRunsContextProvider({ hubUrl, children }: { hubUrl?: string; children: ReactNode }) {
	const { getAccessToken } = useAuthContext();
	const { slideId } = useImageViewerContext().source;
	const [version, setVersion] = useState(0);
	const [live, setLive] = useState<LiveStatus>(hubUrl ? "connecting" : "off");
	const bump = useCallback(() => setVersion((v) => v + 1), []);
	const [queue, setQueue] = useState(NO_QUEUE);
	const [areaTool, setAreaTool] = useState<AreaTool | null>(null);
	// With its slide, so one drawn on another isn't used here.
	const [drawnArea, setDrawnArea] = useState<{ slideId: string; area: DrawnArea | null }>({ slideId, area: null });
	const area = drawnArea.slideId === slideId ? drawnArea.area : null;
	const setArea = useCallback((next: DrawnArea | null) => setDrawnArea({ slideId, area: next }), [slideId]);

	// Runs belong to one slide's pixels, so another slide starts empty. Kept
	// in a ref because batches add to them in place.
	const slideRef = useRef<SlideRuns>({ slideId, runs: new Map(), shown: new Set(), picked: new Map() });
	if (slideRef.current.slideId !== slideId) slideRef.current = { slideId, runs: new Map(), shown: new Set(), picked: new Map() };
	const slideIdRef = useRef(slideId);
	const connectionRef = useRef<HubConnection | null>(null);

	// Only this slide's - the hub can still be sending the last one's for a moment.
	const forThisSlide = useCallback((id: string) => slideRef.current.runs.get(id), []);

	const fetchesRef = useRef(new Map<string, ISubscription<DetectedBatch>>());
	const clockOffsetRef = useRef(0);

	// Gets the batches of a run this browser doesn't have: from before you
	// opened the slide, or while the connection was gone. Only for runs that
	// are shown - a whole slide is hundreds of MB.
	const fetchMissing = useCallback(
		(run: AiRun) => {
			const connection = connectionRef.current;
			if (connection?.state !== "Connected" || run.source !== "live" || run.fetching || missing(run) <= 0) return;
			run.fetching = true;
			bump();
			let drawTimer: ReturnType<typeof setTimeout> | undefined;
			const ended = () => {
				clearTimeout(drawTimer);
				fetchesRef.current.delete(run.id);
				run.fetching = false;
				bump();
			};
			const fetch = connection.stream<DetectedBatch>("Backlog", run.id, [...run.seen]).subscribe({
				next: (batch) => {
					if (!addBatch(run, batch, true) || drawTimer) return;
					drawTimer = setTimeout(() => {
						drawTimer = undefined;
						bump();
					}, FETCH_DRAW_MS);
				},
				complete: ended,
				// Lost the connection - reconnecting asks for the rest.
				error: ended,
			});
			fetchesRef.current.set(run.id, fetch);
		},
		[bump],
	);

	const watch = useCallback(
		async (connection: HubConnection, slide: string) => {
			const snapshots = await connection.invoke<RunSnapshot[]>("Watch", slide);
			const current = slideRef.current;
			if (current.slideId !== slide) return;
			for (const snapshot of snapshots ?? []) {
				// One loaded from its file already is the better copy.
				const had = current.runs.get(snapshot.run.runId);
				if (had?.source === "file") continue;
				const run = runFromSnapshot(snapshot, had);
				current.runs.set(run.id, run);
				// One still going is what you'd want to watch.
				if (!had && run.status === "running") current.shown.add(run.id);
				if (current.shown.has(run.id)) fetchMissing(run);
			}
			bump();
		},
		[bump, fetchMissing],
	);

	const syncClock = useCallback(async (connection: HubConnection) => {
		const samples = [];
		for (let i = 0; i < CLOCK_SAMPLES; i++) {
			const asked = Date.now();
			const hub = await connection.invoke<number>("Clock");
			samples.push({ asked, hub, answered: Date.now() });
		}
		clockOffsetRef.current = clockOffset(samples);
	}, []);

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
			// Sent again for a run you have if the hub restarted during it.
			if (start.slideId !== current.slideId || current.runs.has(start.runId)) return;
			current.runs.set(start.runId, liveRun(start));
			current.shown.add(start.runId);
			bump();
		});
		connection.on("BatchDetected", (batch: DetectedBatch) => {
			const run = forThisSlide(batch.runId);
			if (run?.source === "live" && addBatch(run, batch, document.hidden)) bump();
		});
		connection.on("RunFinished", (end: RunEnd) => {
			const run = forThisSlide(end.runId);
			if (run?.source !== "live") return;
			finishRun(run, end);
			bump();
		});
		connection.on("QueueChanged", setQueue);
		const getQueue = () => connection.invoke<DetectionQueue>("Queue").then(setQueue);
		connection.onreconnected(() => {
			setLive("connected");
			getQueue().catch(() => {});
			syncClock(connection).catch(() => {});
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
				getQueue().catch(() => {});
				syncClock(connection).catch(() => {});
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
	}, [hubUrl, getAccessToken, bump, forThisSlide, watch, syncClock]);

	// Moving slide swaps which slide's runs the hub sends.
	useEffect(() => {
		slideIdRef.current = slideId;
		const connection = connectionRef.current;
		const fetches = fetchesRef.current;
		if (connection?.state === "Connected") watch(connection, slideId).catch(() => {});
		return () => {
			for (const fetch of fetches.values()) fetch.dispose();
			fetches.clear();
			if (connection?.state === "Connected") connection.invoke("Unwatch", slideId).catch(() => {});
		};
	}, [slideId, watch]);

	const toggle = useCallback(
		(runId: string) => {
			const { shown } = slideRef.current;
			if (!shown.delete(runId)) {
				shown.add(runId);
				const run = slideRef.current.runs.get(runId);
				if (run) fetchMissing(run);
			}
			bump();
		},
		[bump, fetchMissing],
	);

	const pick = useCallback(
		(runId: string, classIndex: number | null) => {
			const { picked } = slideRef.current;
			const next = new Set(classIndex === null ? [] : picked.get(runId));
			if (classIndex !== null && !next.delete(classIndex)) next.add(classIndex);
			if (next.size > 0) picked.set(runId, next);
			else picked.delete(runId);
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
			// Its classes can be in another order.
			current.picked.delete(run.id);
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
			if (timing && timing.shownAt === undefined) timing.shownAt = at + clockOffsetRef.current;
		}
	}, []);

	const requestRun = useCallback(
		async (classifier: string) => {
			if (!connectionRef.current || !area) return;
			await connectionRef.current.invoke<DetectionJob>("RequestRun", { slideId, classifier, area: area.points });
		},
		[area, slideId],
	);
	const cancelRun = useCallback(async (jobId: string) => {
		await connectionRef.current?.invoke("CancelRun", jobId);
	}, []);

	const current = slideRef.current;
	const value = useMemo(
		() => ({
			runs: [...current.runs.values()].sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity)),
			version,
			shown: new Set(current.shown) as ReadonlySet<string>,
			live,
			toggle,
			picked: new Map(current.picked) as ReadonlyMap<string, ReadonlySet<number>>,
			pick,
			loadFile,
			remove,
			markShown,
			queue,
			areaTool,
			setAreaTool,
			area,
			setArea,
			requestRun,
			cancelRun,
		}),
		// The slide's runs change in place, so version and the slide are what say they did.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[current, version, live, toggle, pick, loadFile, remove, markShown, queue, areaTool, area, setArea, requestRun, cancelRun],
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
