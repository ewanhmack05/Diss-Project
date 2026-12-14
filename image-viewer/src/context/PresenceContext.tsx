import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HubConnectionBuilder, LogLevel, type HubConnection } from "@microsoft/signalr";
import {
	applyOffline,
	applyOnline,
	applySnapshot,
	listUsers,
	onlineUsers,
	type DirectoryUser,
	type ListedUser,
	type OnlineSnapshot,
	type OnlineUser,
	type PresenceState,
	type PresenceWhere,
	type UserOffline,
} from "../components/users/presence";
import type { MessageWaitingNote } from "./MessagingContext";
import { useAuthContext } from "./AuthContext";
import { useCollectionContext } from "./CollectionContext";
import { useImageViewerContext } from "./ImageViewerContext";

// off - no hub URL given, so there's nobody to see.
type PresenceStatus = "off" | "connecting" | "connected" | "offline";

interface PresenceContextValue {
	status: PresenceStatus;
	// Everyone else with an account - online first, then the rest.
	users: ListedUser[];
	onlineCount: number;
	// False if Keycloak's list couldn't be had, so users is only who's online.
	everyoneLoaded: boolean;
	// Accounts turned off in Keycloak, id to name. What they made and sent is
	// still there, so they're marked wherever their name shows. Empty until
	// the hub says, or if it can't.
	deactivated: ReadonlyMap<string, string>;
	// Sessions someone else is in right now, by id - null while that isn't
	// known (not connected), so nothing's taken to be empty when it isn't.
	busySessions: Set<string> | null;
	// Says something's waiting in messaging, to their tabs and your other ones.
	// Rejects if the hub can't be reached - it's saved, so they find it anyway.
	notifyUser: (userId: string, conversationId: string, messageId: string) => Promise<void>;
	// Returns an unsubscribe.
	onMessageWaiting: (handler: (waiting: MessageWaitingNote) => void) => () => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30000;

// Who's online, and everyone else with an account, for the Users tab. Its
// own connection to the hub, open the whole time the viewer is, in a
// session or not - RealtimeContext's only exists inside a session.
function PresenceContextProvider({ hubUrl, children }: { hubUrl?: string; children: ReactNode }) {
	const { getAccessToken, user } = useAuthContext();
	const { source } = useImageViewerContext();
	const { roomId, session } = useCollectionContext();

	const [status, setStatus] = useState<Exclude<PresenceStatus, "off">>("connecting");
	const [state, setState] = useState<PresenceState>({});
	const [directory, setDirectory] = useState<DirectoryUser[] | null>(null);
	const [deactivatedUsers, setDeactivatedUsers] = useState<DirectoryUser[]>([]);
	const deactivated = useMemo(() => new Map(deactivatedUsers.map((u) => [u.userId, u.displayName])), [deactivatedUsers]);
	const connectionRef = useRef<HubConnection | null>(null);
	const connectedRef = useRef(false);
	const messageHandlersRef = useRef(new Set<(waiting: MessageWaitingNote) => void>());

	const where: PresenceWhere = {
		slideId: source.slideId,
		sessionId: roomId,
		hosting: !!roomId && session?.myRole === "owner",
	};
	const whereRef = useRef(where);
	const whereKey = JSON.stringify(where);
	useEffect(() => {
		whereRef.current = JSON.parse(whereKey);
	}, [whereKey]);

	useEffect(() => {
		// Presence is for people with accounts - a guest isn't on the Users tab.
		if (!hubUrl || user.guest) return;

		const connection = new HubConnectionBuilder()
			.withUrl(`${hubUrl}/hubs/presence`, { accessTokenFactory: getAccessToken })
			.withAutomaticReconnect()
			.configureLogging(LogLevel.None)
			.build();
		connectionRef.current = connection;

		let stopped = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		let retryMs = RETRY_MIN_MS;

		// Versions are only comparable within one connection's life on the hub,
		// so a new connection starts from nothing. Everyone's fetched again on
		// each connect - it's what picks up accounts made since. Keycloak being
		// away only costs the offline part of the list.
		const hello = async () => {
			setState({});
			await connection.invoke("SetWhere", whereRef.current);
			const snapshot = await connection.invoke<OnlineSnapshot>("Online");
			if (stopped) return;
			setState((current) => applySnapshot(current, snapshot));
			connectedRef.current = true;
			setStatus("connected");
			retryMs = RETRY_MIN_MS;
			connection
				.invoke<DirectoryUser[]>("Users")
				.then((everyone) => {
					if (!stopped) setDirectory(everyone);
				})
				.catch(() => {});
			connection
				.invoke<DirectoryUser[]>("Deactivated")
				.then((off) => {
					if (!stopped) setDeactivatedUsers(off);
				})
				.catch(() => {});
		};

		const start = async () => {
			setStatus("connecting");
			try {
				await connection.start();
				await hello();
			} catch {
				if (stopped) return;
				// Quietly - RealtimeContext already toasts when the hub can't be reached.
				setStatus("offline");
				retryTimer = setTimeout(start, retryMs);
				retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
			}
		};

		connection.on("UserOnline", (online: OnlineUser) => setState((current) => applyOnline(current, online)));
		connection.on("UserOffline", (offline: UserOffline) => setState((current) => applyOffline(current, offline)));
		connection.on("MessageWaiting", (waiting: MessageWaitingNote) => messageHandlersRef.current.forEach((handler) => handler(waiting)));

		connection.onreconnecting(() => {
			connectedRef.current = false;
			setStatus("connecting");
		});
		connection.onreconnected(() => {
			hello().catch(() => connection.stop());
		});
		connection.onclose(() => {
			connectedRef.current = false;
			if (stopped) return;
			setStatus("offline");
			retryTimer = setTimeout(start, retryMs);
		});

		start();

		return () => {
			stopped = true;
			connectedRef.current = false;
			clearTimeout(retryTimer);
			connectionRef.current = null;
			setState({});
			connection.stop();
		};
	}, [hubUrl, getAccessToken, user.guest]);

	// Tell everyone when you move - another session, hosting, back on your own.
	useEffect(() => {
		if (!connectedRef.current) return;
		connectionRef.current?.invoke("SetWhere", JSON.parse(whereKey)).catch(() => {});
	}, [whereKey, status]);

	const notifyUser = useCallback(async (userId: string, conversationId: string, messageId: string) => {
		const connection = connectionRef.current;
		if (!connection || !connectedRef.current) throw new Error("Can't reach the real-time hub");
		await connection.invoke("NotifyUser", userId, conversationId, messageId);
	}, []);

	const onMessageWaiting = useCallback((handler: (waiting: MessageWaitingNote) => void) => {
		const handlers = messageHandlersRef.current;
		handlers.add(handler);
		return () => {
			handlers.delete(handler);
		};
	}, []);

	return (
		<PresenceContext.Provider
			value={{
				status: hubUrl && !user.guest ? status : "off",
				users: listUsers(directory, state, user.id),
				onlineCount: onlineUsers(state, user.id).length,
				everyoneLoaded: directory !== null,
				deactivated,
				busySessions:
					hubUrl && status === "connected" ? new Set(onlineUsers(state, user.id).flatMap((u) => (u.sessionId ? [u.sessionId] : []))) : null,
				notifyUser,
				onMessageWaiting,
			}}
		>
			{children}
		</PresenceContext.Provider>
	);
}

function usePresenceContext(): PresenceContextValue {
	const context = useContext(PresenceContext);
	if (!context) {
		throw new Error("usePresenceContext must be used within a PresenceContextProvider");
	}
	return context;
}

export { PresenceContextProvider, usePresenceContext };
