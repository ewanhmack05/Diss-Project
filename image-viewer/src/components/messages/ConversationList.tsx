import { useAuthContext } from "../../context/AuthContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { usePresenceContext } from "../../context/PresenceContext";
import Icon from "../../icons/Icon";
import peopleSvg from "../../icons/people.svg?raw";
import { censorText } from "../../textFilter";
import { initials } from "../collections/history/history";
import type { MenuItem } from "../panel/menuItems";
import { RightClickRow } from "../panel/RightClickMenu";
import { formatShortDate } from "../saved/savedDates";
import { conversationName, previewOf, type Conversation } from "./messages";

interface ConversationListProps {
	// Just a rail of initials.
	rail: boolean;
	onNew: () => void;
	selectedUserId: string | null;
	// Only while you're in a session.
	sessionName: string | null;
	sessionUnread: number;
	sessionSelected: boolean;
	onOpenSession: () => void;
	itemsFor: (conversation: Conversation, name: string) => MenuItem[];
	sessionItems: MenuItem[];
}

function Unread({ count, label = true }: { count: number; label?: boolean }) {
	if (count === 0) return null;
	return (
		<span className="ms-unread" aria-label={label ? `${count} unread` : undefined} aria-hidden={label ? undefined : true}>
			{count}
		</span>
	);
}

// Your conversations, most recent first, with the session you're in kept at the
// bottom since that's a different thing from talking to one person.
function ConversationList({
	rail,
	onNew,
	selectedUserId,
	sessionName,
	sessionUnread,
	sessionSelected,
	onOpenSession,
	itemsFor,
	sessionItems,
}: ConversationListProps) {
	const { user } = useAuthContext();
	const { conversations, messageUser } = useMessagingContext();
	const { users, deactivated } = usePresenceContext();

	return (
		<nav className={`ms-list themed-scroll${rail ? " ms-rail" : ""}`} aria-label="Conversations">
			{conversations.length === 0 && !rail && (
				<div className="pn-empty">
					No conversations yet.
					<button type="button" className="pn-btn ms-alone-btn" onClick={onNew}>
						New message
					</button>
				</div>
			)}
			{conversations.map((conversation) => {
				const name = censorText(conversationName(conversation, users, deactivated));
				const selected = conversation.withUserId === selectedUserId;
				return (
					<RightClickRow key={conversation.id} label={`Options for ${name}`} items={itemsFor(conversation, name)} className="ms-row-menu">
						<button
							type="button"
							className={`pn-row ms-row${selected ? " sel" : ""}`}
							aria-current={selected ? "true" : undefined}
							aria-label={rail ? `${name}${conversation.unread > 0 ? `, ${conversation.unread} unread` : ""}` : undefined}
							title={rail ? name : undefined}
							onClick={() => conversation.withUserId && messageUser(conversation.withUserId)}
						>
							<span className="ms-avatar">{initials(name)}</span>
							{rail ? (
								<Unread count={conversation.unread} label={false} />
							) : (
								<span className="ms-row-text">
									<span className="ms-row-top">
										<span className={`ms-row-name${conversation.unread > 0 ? " ms-row-name-unread" : ""}`}>{name}</span>
										{conversation.lastMessage && <span className="pn-meta">{formatShortDate(conversation.lastMessage.sent)}</span>}
										<Unread count={conversation.unread} />
									</span>
									<span className="ms-row-preview">{censorText(previewOf(conversation.lastMessage, user.id))}</span>
								</span>
							)}
						</button>
					</RightClickRow>
				);
			})}

			{sessionName && (
				<div className="ms-session">
					{!rail && <h3 className="pn-sec-h ms-session-h">This session</h3>}
					<RightClickRow label="Options for the session chat" items={sessionItems} className="ms-row-menu">
						<button
							type="button"
							className={`pn-row ms-row${sessionSelected ? " sel" : ""}`}
							aria-current={sessionSelected ? "true" : undefined}
							aria-label={rail ? `Session chat, ${sessionName}${sessionUnread > 0 ? `, ${sessionUnread} unread` : ""}` : undefined}
							title={rail ? `Session chat - ${sessionName}` : undefined}
							onClick={onOpenSession}
						>
							<span className="ms-avatar ms-avatar-session">
								<Icon svg={peopleSvg} size={14} />
							</span>
							{rail ? (
								<Unread count={sessionUnread} label={false} />
							) : (
								<span className="ms-row-text">
									<span className="ms-row-top">
										<span className={`ms-row-name${sessionUnread > 0 ? " ms-row-name-unread" : ""}`}>Session chat</span>
										<Unread count={sessionUnread} />
									</span>
									<span className="ms-row-preview">{sessionName}</span>
								</span>
							)}
						</button>
					</RightClickRow>
				</div>
			)}
		</nav>
	);
}

export default ConversationList;
