import { useEffect, useState } from "react";
import { useCollectionContext } from "../../context/CollectionContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { usePresenceContext } from "../../context/PresenceContext";
import Icon from "../../icons/Icon";
import pencilSvg from "../../icons/pencil.svg?raw";
import { censorText } from "../../textFilter";
import MoreMenu from "../panel/MoreMenu";
import { PanelActions, usePanelDocked, usePanelLayout } from "../panel/PanelContext";
import { useMessagesViewContext } from "../../context/ChoicePreference";
import ConversationList from "./ConversationList";
import ConversationView from "./ConversationView";
import PeoplePicker from "./PeoplePicker";
import { conversationName, type Draft } from "./messages";
import { useChatMenus } from "./useChatMenus";
import "./MessagesPanel.css";

// An inbox: your conversations, with the session you're in at the bottom of
// them, and whichever's open. Floating or docked to a side on its own it's one
// or the other, switched under the header - or with Expanded set in the user
// panel, both: the list beside the chat floating, a rail of initials down a side; sharing a side the list is a rail of
// initials; along the top or bottom they sit side by side, and the list can fold
// to a rail.
function MessagesPanel() {
	const {
		status,
		conversations,
		sessionChat,
		sessionChatProblem,
		unread,
		openUserId,
		openRequests,
		refresh,
		showArea,
		sideCollapsed,
		setSideCollapsed,
		pendingSend,
		takePendingSend,
	} = useMessagingContext();
	const { session } = useCollectionContext();
	const { users, deactivated } = usePresenceContext();
	const layout = usePanelLayout();
	const wide = layout.startsWith("wide");
	const { view: messagesView } = useMessagesViewContext();
	// Expanded: no taking turns - both at once, as when it's wide.
	const expanded = messagesView === "expanded" && layout === "tall-full";
	const floating = !usePanelDocked();
	const [wantsSession, setWantsSession] = useState(false);
	const [picking, setPicking] = useState(false);
	// Only matters in tall-full, where the list and the chat take turns.
	const [view, setView] = useState<"list" | "chat">(openUserId ? "chat" : "list");
	// The thing being sent that's been told who to, so the thread can take it.
	const [placed, setPlaced] = useState<typeof pendingSend>(null);
	const askingWho = !!pendingSend && placed !== pendingSend;
	const showingSession = wantsSession && !!session;
	const { personMenu, directMenu, sessionMenu, readMenu } = useChatMenus();
	// What's half written in each chat, by who or which session it's with, for
	// coming back to after sending something on or messaging someone else.
	const [drafts] = useState(() => new Map<string, Draft>());

	// Message on the Users tab lands on them, whatever was open.
	useEffect(() => {
		if (openRequests === 0) return;
		setWantsSession(false);
		setPicking(false);
		setView("chat");
	}, [openRequests]);

	// Catches up on opening, in case the hub was away for anything.
	useEffect(() => {
		refresh();
	}, [refresh]);

	// What's being shown goes with the panel, so nothing's left on the map that
	// there's no button to take off.
	useEffect(() => () => showArea(null), [showArea]);

	if (status === "off") return <p className="pn-empty ms-alone">Messages need an account.</p>;
	if (status === "error") return <p className="pn-empty ms-alone">Can't reach messaging. Everything else still works.</p>;
	if (status === "loading") return <p className="pn-empty ms-alone">Loading…</p>;

	const openConversation = openUserId ? (conversations.find((c) => c.withUserId === openUserId) ?? null) : null;
	const openName = openUserId
		? censorText(
				openConversation
					? conversationName(openConversation, users, deactivated)
					: users.find((u) => u.userId === openUserId)?.displayName || "Someone",
			)
		: "";
	const openDeactivated = !!openUserId && deactivated.has(openUserId);

	const startNew = () => {
		setPicking(true);
		setView("chat");
	};

	let thread;
	if (askingWho) {
		thread = (
			<PeoplePicker
				sending={censorText(pendingSend.label)}
				sessionName={session && !session.ended ? censorText(session.collectionName) : null}
				onSession={() => {
					setPlaced(pendingSend);
					setWantsSession(true);
					setPicking(false);
					setView("chat");
				}}
				onPicked={() => setPlaced(pendingSend)}
				onCancel={() => takePendingSend()}
			/>
		);
	} else if (picking) {
		thread = <PeoplePicker itemsFor={personMenu} onCancel={() => setPicking(false)} />;
	} else if (showingSession) {
		thread = sessionChat ? (
			<ConversationView
				key={sessionChat.id}
				target={{ kind: "session", sessionId: session.collectionId }}
				conversation={sessionChat}
				title={censorText(session.collectionName)}
				readOnlyNote={session.ended ? "Session ended - read only." : undefined}
				options={sessionMenu()}
				drafts={drafts}
			/>
		) : (
			<p className="pn-empty ms-alone">{sessionChatProblem ?? "Loading…"}</p>
		);
	} else if (openUserId) {
		thread = (
			<ConversationView
				key={openUserId}
				target={{ kind: "direct", userId: openUserId }}
				conversation={openConversation}
				title={openName}
				// shortcut: only the viewer stops it - messaging would still take one sent
				// some other way. Check in messaging too if accounts get turned off for real.
				readOnlyNote={openDeactivated ? "Account deactivated - they can't reply." : undefined}
				options={directMenu(openUserId, openName, openConversation)}
				drafts={drafts}
			/>
		);
	} else {
		thread = (
			<div className="pn-empty ms-alone">
				Pick a conversation.
				<button type="button" className="pn-btn ms-alone-btn" onClick={startNew}>
					New message
				</button>
			</div>
		);
	}

	const rail = layout === "tall-compact" || (wide && sideCollapsed) || (expanded && !floating);
	// Sending something from where it's saved asks who to, which is in the chat.
	const tallView = askingWho ? "chat" : view;
	const turns = layout === "tall-full" && !expanded;
	const showList = !turns || tallView === "list";
	const showThread = !turns || tallView === "chat";

	return (
		<div className={`ms-panel${expanded && floating ? " ms-panel--expanded" : ""}`}>
			<PanelActions>
				<span className="pn-count pn-num" aria-label={`${conversations.length} conversations`}>
					{conversations.length}
				</span>
				<button
					type="button"
					className={`pn-ib${picking && !askingWho ? " on" : ""}`}
					title="New message"
					aria-label="New message"
					onClick={startNew}
				>
					<Icon svg={pencilSvg} size={16} />
				</button>
				{wide && (
					<MoreMenu
						label="More"
						items={[{ label: sideCollapsed ? "Show the list" : "Fold the list away", onSelect: () => setSideCollapsed(!sideCollapsed) }]}
					/>
				)}
			</PanelActions>
			{turns && (
				<div className="ms-tabs">
					<div className="pn-seg" role="group" aria-label="View">
						<button type="button" aria-pressed={tallView === "list"} onClick={() => setView("list")}>
							Conversations
							{unread > 0 && (
								<span className="ms-unread" aria-label={`${unread} unread`}>
									{unread}
								</span>
							)}
						</button>
						<button type="button" aria-pressed={tallView === "chat"} onClick={() => setView("chat")}>
							Chat
						</button>
					</div>
				</div>
			)}
			<div className="ms-body">
				{showList && (
					<ConversationList
						rail={rail}
						onNew={startNew}
						selectedUserId={askingWho || picking || showingSession ? null : openUserId}
						sessionName={session ? censorText(session.collectionName) : null}
						sessionUnread={sessionChat?.unread ?? 0}
						sessionSelected={showingSession && !picking && !askingWho}
						onOpenSession={() => {
							setWantsSession(true);
							setPicking(false);
							setView("chat");
						}}
						itemsFor={(conversation, name) => [
							...readMenu(conversation),
							...(conversation.withUserId ? directMenu(conversation.withUserId, name, conversation) : []),
						]}
						sessionItems={[...readMenu(sessionChat), ...sessionMenu()]}
					/>
				)}
				{showThread && <div className="ms-thread">{thread}</div>}
			</div>
		</div>
	);
}

export default MessagesPanel;
