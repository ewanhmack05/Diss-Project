import type { MessageWaitingNote } from "./MessagingContext";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { HubConnectionBuilder, LogLevel, type HubConnection } from "@microsoft/signalr";
import {
	docStateFromWire,
	fromBase64,
	throttle,
	toBase64,
	type AnnotationOp,
	type Comparison,
	type ComparisonDot,
	type ComparisonSettings,
	type SharedCount,
	type SharedCountSettings,
	type SharedDot,
	type SharedDotAdded,
	type SharedDotRemoved,
	type DocEditors,
	type DocState,
	type DocStateWire,
	type DocUpdateWire,
	type JoinResult,
	type NavigationMode,
	type Screen,
	type ScreenUpdate,
	type HostRequest,
	type Participant,
	type Sketch,
	type SketchUpdate,
	type SketchTool,
	type StampedOp,
	type Viewport,
	type ViewportUpdate,
} from "../components/realtime/realtime";
import { readParticipant, readScreen, readSketch, readViewport } from "../components/realtime/readPeople";
import { keepConnected } from "../components/realtime/keepConnected";
import { CatchUp, isMissedOp, missedOp, OpOrder } from "../components/realtime/catchUp";
import type { OpenFields } from "../components/realtime/putText";
import { useEmitEvent } from "./EventContext";
import { useAuthContext } from "./AuthContext";
import { useCollectionContext } from "./CollectionContext";

// off - no hub URL given, so realtime is switched off entirely.
// alone - not in a session, so there's no room to be in.
// offline - couldn't connect, still retrying in the background.
type RealtimeStatus = "off" | "alone" | "connecting" | "connected" | "reconnecting" | "offline";

type OpHandler = (op: StampedOp) => void;
type RequestHandler = (request: HostRequest) => void;
type DocUpdateHandler = (docId: string, update: Uint8Array) => void;
type DocEditorsHandler = (docId: string, editors: string[]) => void;

interface RealtimeContextValue {
	status: RealtimeStatus;
	me: Participant | null;
	others: Participant[];
	sendOp: (op: AnnotationOp) => void;
	sendViewport: (viewport: Viewport) => void;
	// Where you're looking now, in a session or not.
	currentViewport: () => Viewport | null;
	// One per tool - a new one for a tool replaces its last one.
	sendSketch: (sketch: Sketch) => void;
	// Done or given up with that tool. Goes straight away.
	clearSketch: (tool: SketchTool) => void;
	// What's on your screen besides the map, for anyone following you in Present.
	sendScreen: (screen: Screen) => void;
	// How everyone moves round - only the host can change it (see NavigationContext).
	navigation: NavigationMode;
	setNavigation: (mode: NavigationMode) => Promise<void>;
	// Host only. to is connection ids, or null for everyone else. Look sends
	// where you are now - with your camera in 3D, and point if you picked a
	// spot in the block (block units, see lookIn3d).
	askToLook: (to: string[] | null, point?: [number, number, number]) => Promise<void>;
	askToOpen: (to: string[] | null, panel: string) => Promise<void>;
	// Host to a guest - they can only look, so it asks them to make an account.
	askToEdit: (connectionId: string) => Promise<void>;
	// Returns an unsubscribe, like onOp.
	onRequest: (handler: RequestHandler) => () => void;
	// Says something's waiting in the session's chat, to everyone else in the
	// room. Rejects when you're not in one - it's saved, so they find it anyway.
	notifySession: (conversationId: string, messageId: string) => Promise<void>;
	onMessageWaiting: (handler: (waiting: MessageWaitingNote) => void) => () => void;
	// Returns an unsubscribe, so it drops straight into a useEffect.
	onOp: (handler: OpHandler) => () => void;
	// When there may be changes nobody was told of - see catchUp.ts. Whoever
	// keeps a list loads it again.
	onCatchUp: (handler: () => void) => () => void;
	// Shared docs (see sharedFields.ts). openDoc resolves null when not
	// connected; the others quietly do nothing then.
	openDoc: (docId: string, seed: Uint8Array) => Promise<DocState | null>;
	sendDocUpdate: (docId: string, update: Uint8Array) => void;
	closeDoc: (docId: string) => void;
	onDocUpdate: (handler: DocUpdateHandler) => () => void;
	onDocEditors: (handler: DocEditorsHandler) => () => void;
	// The forms open in this viewer, by doc - see usePutText.
	openFields: Map<string, OpenFields>;
	// The comparison count running in the session, if any (see
	// ComparisonContext). These reject with the hub's message if the call
	// doesn't fit its current state, or if not connected.
	comparison: Comparison | null;
	startComparison: (settings: ComparisonSettings) => Promise<Comparison>;
	joinComparison: (id: string) => Promise<void>;
	leaveComparison: (id: string) => Promise<void>;
	submitComparison: (id: string, dots: ComparisonDot[]) => Promise<void>;
	// The shared count running in the session, if any (see SharedCountContext).
	// Your own dots are added and removed here straight away, rather than
	// waiting on the hub, which doesn't echo them back.
	sharedCount: SharedCount | null;
	startSharedCount: (settings: SharedCountSettings) => Promise<SharedCount>;
	joinSharedCount: (id: string) => Promise<void>;
	leaveSharedCount: (id: string) => Promise<void>;
	finishSharedCount: (id: string) => Promise<void>;
	addSharedDot: (dot: Omit<SharedDot, "connectionId">) => void;
	removeSharedDot: (dotId: string) => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

// ~10/sec, per docs/thought-process.md.
const VIEWPORT_THROTTLE_MS = 100;
// Several people joining at once only load the people list again once, and
// everyone in the room doesn't do it at the same moment.
const PEOPLE_WAIT_MS = 500;
const PEOPLE_SPREAD_MS = 1500;

interface RealtimeContextProviderProps {
	// Leave out to run the viewer without the hub.
	hubUrl?: string;
	children: ReactNode;
}

// The room is the session you're in (see CollectionContext) - working
// alone there's no connection at all.
function RealtimeContextProvider({ hubUrl, children }: RealtimeContextProviderProps) {
	const emit = useEmitEvent();
	const { getAccessToken, user } = useAuthContext();
	const { roomId, session, refresh: refreshCollections } = useCollectionContext();
	// A guest joins under the name they typed, which only the hub's room keeps.
	const guestName = user.guest ? user.name : null;
	// Read from the connection's handlers, which shouldn't reconnect when it changes.
	const refreshRef = useRef(refreshCollections);
	const membersRef = useRef(session?.members);
	useEffect(() => {
		refreshRef.current = refreshCollections;
		membersRef.current = session?.members;
	});

	const [status, setStatus] = useState<Exclude<RealtimeStatus, "off" | "alone">>("connecting");
	const [me, setMe] = useState<Participant | null>(null);
	const [others, setOthers] = useState<Participant[]>([]);
	const [comparison, setComparison] = useState<Comparison | null>(null);
	const [sharedCount, setSharedCount] = useState<SharedCount | null>(null);
	const [navigation, setNavigationState] = useState<NavigationMode>("free");
	// Read by the dot sends, which don't want to rebuild on every dot.
	const sharedCountRef = useRef<SharedCount | null>(null);
	const meRef = useRef<Participant | null>(null);
	useEffect(() => {
		sharedCountRef.current = sharedCount;
		meRef.current = me;
	});

	const messageHandlersRef = useRef(new Set<(waiting: MessageWaitingNote) => void>());
	const connectionRef = useRef<HubConnection | null>(null);
	const joinedRef = useRef(false);
	const lastViewportRef = useRef<Viewport | null>(null);
	const lastSketchesRef = useRef(new Map<SketchTool, Sketch>());
	const lastScreenRef = useRef<Screen | null>(null);
	const opHandlersRef = useRef(new Set<OpHandler>());
	const catchUpHandlersRef = useRef(new Set<() => void>());
	// Something changed while disconnected, so nobody was told.
	const unsentRef = useRef(false);
	const orderRef = useRef<OpOrder | null>(null);
	const requestHandlersRef = useRef(new Set<RequestHandler>());
	const docUpdateHandlersRef = useRef(new Set<DocUpdateHandler>());
	const docEditorsHandlersRef = useRef(new Set<DocEditorsHandler>());
	// One of each per connection, made in the effect below.
	const throttledViewportRef = useRef<((viewport: Viewport) => void) | null>(null);
	const sketchSenderRef = useRef<{ send: (sketch: Sketch) => void; cancel: (tool: SketchTool) => void } | null>(null);
	const throttledScreenRef = useRef<ReturnType<typeof throttle<[Screen]>> | null>(null);

	useEffect(() => {
		if (!hubUrl || !roomId) return;

		const connection = new HubConnectionBuilder()
			// Who you are comes from the token - the hub checks it on connect.
			.withUrl(`${hubUrl}/hubs/slides`, { accessTokenFactory: getAccessToken })
			.withAutomaticReconnect()
			.configureLogging(LogLevel.None)
			.build();
		connectionRef.current = connection;
		const throttledViewport = throttle((viewport: Viewport) => {
			if (!joinedRef.current) return;
			connection.send("UpdateViewport", viewport).catch(() => {});
		}, VIEWPORT_THROTTLE_MS);
		throttledViewportRef.current = throttledViewport;
		// Same rate as viewports - plenty to watch a line being drawn. One
		// throttle per tool, or a quick ruler update could swallow a count's.
		const sketchThrottles = new Map<SketchTool, ReturnType<typeof throttle<[Sketch]>>>();
		sketchSenderRef.current = {
			send: (sketch) => {
				let throttled = sketchThrottles.get(sketch.tool);
				if (!throttled) {
					throttled = throttle((latest: Sketch) => {
						if (!joinedRef.current) return;
						connection.send("UpdateSketch", latest).catch(() => {});
					}, VIEWPORT_THROTTLE_MS);
					sketchThrottles.set(sketch.tool, throttled);
				}
				throttled(sketch);
			},
			cancel: (tool) => sketchThrottles.get(tool)?.cancel(),
		};
		// Slider drags would otherwise send on every step.
		const throttledScreen = throttle((screen: Screen) => {
			if (!joinedRef.current) return;
			connection.send("UpdateScreen", screen).catch(() => {});
		}, VIEWPORT_THROTTLE_MS);
		throttledScreenRef.current = throttledScreen;

		let stopped = false;
		let reportedError = false;
		// Since the last join, so whatever was sent meanwhile didn't get here.
		let wasDown = false;
		unsentRef.current = false;
		const catchUp = new CatchUp(() => {
			refreshRef.current();
			catchUpHandlersRef.current.forEach((handler) => handler());
		});
		const order = new OpOrder(() => catchUp.soon());
		orderRef.current = order;
		let peopleTimer: ReturnType<typeof setTimeout> | undefined;
		// What's heard between the hub putting you in the room and its answer being
		// taken in, which would otherwise be written over by it. Every one of these
		// is safe to do twice.
		let early: (() => void)[] = [];
		const on = <T,>(name: string, handle: (sent: T) => void) =>
			connection.on(name, (sent: T) => {
				if (joinedRef.current) handle(sent);
				else early.push(() => handle(sent));
			});

		const reset = () => {
			joinedRef.current = false;
			early = [];
			order.stop();
			setMe(null);
			setOthers([]);
			setComparison(null);
			setSharedCount(null);
			setNavigationState("free");
		};

		// Also used after a reconnect - that's a new connection id as far as
		// the hub is concerned, so it has to join again.
		const join = async () => {
			const result = guestName
				? await connection.invoke<JoinResult>("JoinAsGuest", roomId, guestName)
				: await connection.invoke<JoinResult>("JoinSession", roomId);
			if (stopped) return;
			joinedRef.current = true;
			setMe(result.me);
			setOthers(result.others.map(readParticipant));
			setComparison(result.comparison);
			setSharedCount(result.sharedCount);
			setNavigationState(result.navigation);
			order.start(result.seq);
			const heard = early;
			early = [];
			heard.forEach((handle) => handle());
			setStatus("connected");
			if (lastViewportRef.current) connection.send("UpdateViewport", lastViewportRef.current).catch(() => {});
			lastSketchesRef.current.forEach((sketch) => connection.send("UpdateSketch", sketch).catch(() => {}));
			if (lastScreenRef.current) connection.send("UpdateScreen", lastScreenRef.current).catch(() => {});
			// The lists were loading while this was joining, so a change in between is
			// in neither. Not when there's been nobody here to make one.
			if (wasDown || result.others.length > 0 || result.seq > 0) catchUp.soon();
			wasDown = false;
			if (unsentRef.current) {
				unsentRef.current = false;
				const missed = missedOp(roomId);
				const sent = order.sending(missed);
				connection
					.invoke<StampedOp>("SendAnnotationOp", missed)
					.then(({ seq }) => sent(seq))
					.catch(() => {});
			}
		};

		on("UserJoined", (participant: Participant) => {
			setOthers((current) => [...current.filter((p) => p.connectionId !== participant.connectionId), readParticipant(participant)]);
			// Someone who's just come in through a link isn't in the people list yet.
			// A guest never is.
			if (participant.guest || membersRef.current?.some((m) => m.userId === participant.userId)) return;
			peopleTimer ??= setTimeout(() => {
				peopleTimer = undefined;
				refreshRef.current();
			}, PEOPLE_WAIT_MS + Math.random() * PEOPLE_SPREAD_MS);
		});
		on("UserLeft", (connectionId: string) => {
			catchUp.left(connectionId);
			setOthers((current) => current.filter((p) => p.connectionId !== connectionId));
		});
		on("ViewportUpdated", ({ connectionId, viewport }: ViewportUpdate) =>
			setOthers((current) => current.map((p) => (p.connectionId === connectionId ? { ...p, viewport: readViewport(viewport) } : p))),
		);
		on("SketchUpdated", ({ connectionId, tool, sketch }: SketchUpdate) =>
			setOthers((current) =>
				current.map((p) => {
					if (p.connectionId !== connectionId) return p;
					const sketches = { ...p.sketches };
					const read = readSketch(sketch);
					if (read) sketches[read.tool] = read;
					else delete sketches[tool];
					return { ...p, sketches };
				}),
			),
		);
		on("ScreenUpdated", ({ connectionId, screen }: ScreenUpdate) =>
			setOthers((current) => current.map((p) => (p.connectionId === connectionId ? { ...p, screen: readScreen(screen) } : p))),
		);
		on("NavigationChanged", (mode: NavigationMode) => setNavigationState(mode));
		on("RequestReceived", (request: HostRequest) => requestHandlersRef.current.forEach((handler) => handler(request)));
		// Someone's role was checked again - only they and the host hear.
		on("ParticipantUpdated", (participant: Participant) => {
			setMe((current) => (current?.connectionId === participant.connectionId ? { ...current, ...participant } : current));
			setOthers((current) => current.map((p) => (p.connectionId === participant.connectionId ? { ...p, canEdit: participant.canEdit } : p)));
		});
		on("DocUpdated", ({ docId, update }: DocUpdateWire) => {
			const bytes = fromBase64(update);
			docUpdateHandlersRef.current.forEach((handler) => handler(docId, bytes));
		});
		on("DocEditorsChanged", ({ docId, editors }: DocEditors) =>
			docEditorsHandlersRef.current.forEach((handler) => handler(docId, editors)),
		);
		// Comes to the sender too, so this is the only place it's set.
		on("MessageWaiting", (waiting: MessageWaitingNote) => messageHandlersRef.current.forEach((handler) => handler(waiting)));
		on("ComparisonChanged", (next: Comparison | null) => setComparison(next));
		on("SharedCountChanged", (next: SharedCount | null) => setSharedCount(next));
		// Ignored if it's for a count we've already moved on from.
		on("SharedDotAdded", ({ sharedCountId, dot }: SharedDotAdded) =>
			setSharedCount((current) =>
				current?.id === sharedCountId && !current.dots.some((d) => d.id === dot.id) ? { ...current, dots: [...current.dots, dot] } : current,
			),
		);
		on("SharedDotRemoved", ({ sharedCountId, dotId }: SharedDotRemoved) =>
			setSharedCount((current) => (current?.id === sharedCountId ? { ...current, dots: current.dots.filter((d) => d.id !== dotId) } : current)),
		);
		on("AnnotationOp", (op: StampedOp) => {
			const show = order.heard(op.seq, op.op);
			// Someone's role changed, they were taken out, or the session ended.
			if (op.op.entity === "collection") refreshRef.current();
			if (isMissedOp(op.op)) catchUp.soon();
			else catchUp.heard(op.connectionId);
			if (!show) return;
			opHandlersRef.current.forEach((handler) => handler(op));
			emit("realtime:op", op);
		});

		connection.onreconnecting(() => {
			wasDown = true;
			reset();
			setStatus("reconnecting");
		});

		const disconnect = keepConnected(connection, {
			connecting: () => setStatus("connecting"),
			join,
			down: () => {
				wasDown = true;
				reset();
				setStatus("offline");
				// Only toast the first failure - it keeps retrying quietly after.
				if (reportedError) return;
				reportedError = true;
				emit("realtime:connect-error", { hubUrl });
			},
		});

		return () => {
			stopped = true;
			catchUp.stop();
			clearTimeout(peopleTimer);
			orderRef.current = null;
			reset();
			throttledViewport.cancel();
			throttledViewportRef.current = null;
			sketchThrottles.forEach((throttled) => throttled.cancel());
			sketchSenderRef.current = null;
			throttledScreen.cancel();
			throttledScreenRef.current = null;
			connectionRef.current = null;
			disconnect();
		};
	}, [hubUrl, roomId, emit, getAccessToken, guestName]);

	const notifySession = useCallback(async (conversationId: string, messageId: string) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) throw new Error("You're not in the session's room");
		await connection.invoke("NotifySession", conversationId, messageId);
	}, []);

	const onMessageWaiting = useCallback((handler: (waiting: MessageWaitingNote) => void) => {
		const handlers = messageHandlersRef.current;
		handlers.add(handler);
		return () => {
			handlers.delete(handler);
		};
	}, []);

	const sendOp = useCallback((op: AnnotationOp) => {
		const connection = connectionRef.current;
		if (!connection) return;
		if (!joinedRef.current) {
			unsentRef.current = true;
			return;
		}
		// One lost to the connection dropping is made up for on rejoining.
		const sent = orderRef.current?.sending(op);
		connection
			.invoke<StampedOp>("SendAnnotationOp", op)
			.then(({ seq }) => sent?.(seq))
			.catch(() => {
				if (!joinedRef.current) unsentRef.current = true;
			});
	}, []);

	const onCatchUp = useCallback((handler: () => void) => {
		const handlers = catchUpHandlersRef.current;
		handlers.add(handler);
		return () => {
			handlers.delete(handler);
		};
	}, []);

	const sendViewport = useCallback((viewport: Viewport) => {
		lastViewportRef.current = viewport;
		throttledViewportRef.current?.(viewport);
	}, []);

	const currentViewport = useCallback(() => lastViewportRef.current, []);

	const sendSketch = useCallback((sketch: Sketch) => {
		lastSketchesRef.current.set(sketch.tool, sketch);
		sketchSenderRef.current?.send(sketch);
	}, []);

	// Finishing goes out straight away rather than waiting on the throttle,
	// so a saved shape and its sketch aren't both on screen for a moment.
	const clearSketch = useCallback((tool: SketchTool) => {
		lastSketchesRef.current.delete(tool);
		sketchSenderRef.current?.cancel(tool);
		const connection = connectionRef.current;
		if (connection && joinedRef.current) connection.send("ClearSketch", tool).catch(() => {});
	}, []);

	// The host changed your role - the hub checks it again itself, so going
	// view only takes you out of any count you were asked into. And each new token
	// (user is new with each one): the hub keeps checking you're still in the
	// session with the last it was given, and closes the connection when that's
	// run out.
	const myRole = session?.myRole;
	useEffect(() => {
		const connection = connectionRef.current;
		if (connection && joinedRef.current) connection.invoke("RefreshRole", getAccessToken()).catch(() => {});
	}, [myRole, user, getAccessToken]);

	const sendScreen = useCallback((screen: Screen) => {
		lastScreenRef.current = screen;
		throttledScreenRef.current?.(screen);
	}, []);

	const setNavigation = useCallback(async (mode: NavigationMode) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) throw new Error("Not connected");
		await connection.invoke("SetNavigation", mode);
	}, []);

	const sendRequest = useCallback(async (to: string[] | null, kind: string, data: unknown) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) throw new Error("Not connected");
		await connection.invoke("SendRequest", to, kind, data);
	}, []);

	const askToLook = useCallback(
		(to: string[] | null, point?: [number, number, number]) => {
			const viewport = lastViewportRef.current;
			return viewport ? sendRequest(to, "look", point ? { ...viewport, point } : viewport) : Promise.reject(new Error("Nowhere to look yet"));
		},
		[sendRequest],
	);

	const askToOpen = useCallback((to: string[] | null, panel: string) => sendRequest(to, "openPanel", { panel }), [sendRequest]);

	const askToEdit = useCallback((connectionId: string) => sendRequest([connectionId], "edit", null), [sendRequest]);

	const onRequest = useCallback((handler: RequestHandler) => {
		requestHandlersRef.current.add(handler);
		return () => {
			requestHandlersRef.current.delete(handler);
		};
	}, []);

	const onOp = useCallback((handler: OpHandler) => {
		opHandlersRef.current.add(handler);
		return () => {
			opHandlersRef.current.delete(handler);
		};
	}, []);

	const [openFields] = useState(() => new Map<string, OpenFields>());

	const openDoc = useCallback(async (docId: string, seed: Uint8Array) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) return null;
		const wire = await connection.invoke<DocStateWire | null>("OpenDoc", docId, toBase64(seed));
		return docStateFromWire(wire);
	}, []);

	const sendDocUpdate = useCallback((docId: string, update: Uint8Array) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) return;
		connection.send("SendDocUpdate", docId, toBase64(update)).catch(() => {});
	}, []);

	const closeDoc = useCallback((docId: string) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) return;
		connection.send("CloseDoc", docId).catch(() => {});
	}, []);

	const onDocUpdate = useCallback((handler: DocUpdateHandler) => {
		docUpdateHandlersRef.current.add(handler);
		return () => {
			docUpdateHandlersRef.current.delete(handler);
		};
	}, []);

	const onDocEditors = useCallback((handler: DocEditorsHandler) => {
		docEditorsHandlersRef.current.add(handler);
		return () => {
			docEditorsHandlersRef.current.delete(handler);
		};
	}, []);

	// Needs a joined connection, unlike the fire and forget sends above -
	// the caller wants to know if it didn't happen.
	const invokeJoined = useCallback(<T,>(method: string, ...args: unknown[]) => {
		const connection = connectionRef.current;
		if (!connection || !joinedRef.current) return Promise.reject(new Error("Not connected"));
		return connection.invoke<T>(method, ...args);
	}, []);

	const startComparison = useCallback((settings: ComparisonSettings) => invokeJoined<Comparison>("StartComparison", settings), [invokeJoined]);
	const joinComparison = useCallback((id: string) => invokeJoined<void>("JoinComparison", id), [invokeJoined]);
	const leaveComparison = useCallback((id: string) => invokeJoined<void>("LeaveComparison", id), [invokeJoined]);
	const submitComparison = useCallback((id: string, dots: ComparisonDot[]) => invokeJoined<void>("SubmitComparison", id, dots), [invokeJoined]);

	const startSharedCount = useCallback((settings: SharedCountSettings) => invokeJoined<SharedCount>("StartSharedCount", settings), [invokeJoined]);
	const joinSharedCount = useCallback((id: string) => invokeJoined<void>("JoinSharedCount", id), [invokeJoined]);
	const leaveSharedCount = useCallback((id: string) => invokeJoined<void>("LeaveSharedCount", id), [invokeJoined]);
	const finishSharedCount = useCallback((id: string) => invokeJoined<void>("FinishSharedCount", id), [invokeJoined]);

	// Fire and forget like ops - a dot the hub turns down (the count just
	// ended, say) only matters to whoever placed it.
	const addSharedDot = useCallback(
		(dot: Omit<SharedDot, "connectionId">) => {
			const current = sharedCountRef.current;
			const connectionId = meRef.current?.connectionId;
			if (!current || !connectionId) return;
			setSharedCount((count) => (count?.id === current.id ? { ...count, dots: [...count.dots, { ...dot, connectionId }] } : count));
			invokeJoined("AddSharedDot", current.id, dot).catch(() => {});
		},
		[invokeJoined],
	);
	const removeSharedDot = useCallback(
		(dotId: string) => {
			const current = sharedCountRef.current;
			if (!current) return;
			setSharedCount((count) => (count?.id === current.id ? { ...count, dots: count.dots.filter((d) => d.id !== dotId) } : count));
			invokeJoined("RemoveSharedDot", current.id, dotId).catch(() => {});
		},
		[invokeJoined],
	);

	return (
		<RealtimeContext.Provider
			value={{
				status: !hubUrl ? "off" : !roomId ? "alone" : status,
				me,
				others,
				sendOp,
				onCatchUp,
				notifySession,
				onMessageWaiting,
				sendViewport,
				currentViewport,
				sendSketch,
				clearSketch,
				sendScreen,
				navigation,
				setNavigation,
				askToLook,
				askToOpen,
				askToEdit,
				onRequest,
				onOp,
				openDoc,
				sendDocUpdate,
				closeDoc,
				onDocUpdate,
				openFields,
				onDocEditors,
				comparison,
				startComparison,
				joinComparison,
				leaveComparison,
				submitComparison,
				sharedCount,
				startSharedCount,
				joinSharedCount,
				leaveSharedCount,
				finishSharedCount,
				addSharedDot,
				removeSharedDot,
			}}
		>
			{children}
		</RealtimeContext.Provider>
	);
}

function useRealtimeContext(): RealtimeContextValue {
	const context = useContext(RealtimeContext);
	if (!context) {
		throw new Error("useRealtimeContext must be used within a RealtimeContextProvider");
	}
	return context;
}

export { RealtimeContextProvider, useRealtimeContext };
