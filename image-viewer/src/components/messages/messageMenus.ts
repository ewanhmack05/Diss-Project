import type { MenuItem } from "../panel/menuItems";
import { whyCantInvite, type ListedUser } from "../users/presence";
import type { Attachment, Conversation, Message } from "./messages";

type Copy = (text: string, what: string) => void;

interface PersonMenu {
	// Where you are, and the session you're in, if any.
	me: { slideId: string; sessionId: string | null; hosting: boolean };
	// An invite's on its way, or being made.
	busy: boolean;
	onGo: (slideId: string) => void;
	onInvite: (userId: string) => void;
}

// Someone in New message, in the list or at the top of your chat with them.
// Nothing for a person who isn't on the Users tab, like a deactivated one.
function personItems(person: ListedUser | undefined, { me, busy, onGo, onInvite }: PersonMenu): MenuItem[] {
	if (!person) return [];
	const theirSlide = person.online?.slideId;
	return [
		...(theirSlide && theirSlide !== me.slideId ? [{ label: "Go to their slide", onSelect: () => onGo(theirSlide) }] : []),
		...(me.hosting ? [{ label: "Invite to your session", disabled: busy || !!whyCantInvite(person.online, me), onSelect: () => onInvite(person.userId) }] : []),
	];
}

// A row in the list. Being open is reading it, so the chat itself has no need.
function readItems(conversation: Conversation | null, all: readonly (Conversation | null)[], onRead: (ids: string[]) => void): MenuItem[] {
	if (!conversation || conversation.unread === 0) return [];
	const unread = all.flatMap((c) => (c && c.unread > 0 ? [c.id] : []));
	return [
		{ label: "Mark as read", onSelect: () => onRead([conversation.id]) },
		...(unread.length > 1 ? [{ label: "Mark all as read", onSelect: () => onRead(unread) }] : []),
	];
}

interface SessionChatMenu {
	owner: boolean;
	ended: boolean;
	busy: boolean;
	onCopyInvite: () => void;
	// Null while the chat couldn't be loaded.
	onDelete: (() => void) | null;
}

// The session's chat. Both are the host's, and an ended one can't be joined.
function sessionChatItems({ owner, ended, busy, onCopyInvite, onDelete }: SessionChatMenu): MenuItem[] {
	if (!owner) return [];
	return [
		...(ended ? [] : [{ label: "Copy invite link", disabled: busy, onSelect: onCopyInvite }]),
		...(onDelete ? [{ label: "Delete this session's chat", danger: true, onSelect: onDelete }] : []),
	];
}

interface WriterMenu {
	me: string;
	// One to one, you're already talking to them.
	inSession: boolean;
	deactivated: ReadonlyMap<string, string>;
	// As it's shown.
	name: string;
	onMessage: (userId: string) => void;
}

function writerItems({ fromUserId }: Pick<Message, "fromUserId">, { me, inSession, deactivated, name, onMessage }: WriterMenu): MenuItem[] {
	if (!inSession || fromUserId === me || deactivated.has(fromUserId)) return [];
	return [{ label: `Message ${name}`, onSelect: () => onMessage(fromUserId) }];
}

// What was written. text is as it's shown, with the word filter on.
function messageItems(message: Pick<Message, "fromUserId">, text: string, writer: WriterMenu, copy: Copy): MenuItem[] {
	return [{ label: "Copy message", onSelect: () => copy(text, "the message") }, ...writerItems(message, writer)];
}

interface AttachmentMenu {
	// The slide that's open.
	slideId: string;
	linkToSlide: (slideId: string) => string;
	linkToInvite: (code: string) => string;
	onSend: () => void;
	copy: Copy;
}

// Something sent. Adding, viewing and opening it are buttons on its card.
function attachmentItems(message: Pick<Message, "fromUserId">, attachment: Attachment, writer: WriterMenu, menu: AttachmentMenu): MenuItem[] {
	const { kind, name, slideId, inviteCode } = attachment;
	const { copy, linkToSlide, linkToInvite, onSend } = menu;
	const copyName = { label: "Copy name", onSelect: () => copy(name, "the name") };
	if (kind === "invite") {
		// Have a look is all there is to do with someone else's.
		if (message.fromUserId !== writer.me || !inviteCode) return [];
		return [{ label: "Copy invite link", onSelect: () => copy(linkToInvite(inviteCode), "the invite link") }, copyName];
	}
	const elsewhere = slideId && slideId !== menu.slideId ? slideId : null;
	return [
		...(kind === "slideTag" || (kind === "area" && !elsewhere) ? [{ label: "Send", onSelect: onSend }] : []),
		// An area's is only which slide it's of.
		...(kind === "area" ? [] : [copyName]),
		...(elsewhere ? [{ label: `Copy link to slide ${elsewhere}`, onSelect: () => copy(linkToSlide(elsewhere), `the link to slide ${elsewhere}`) }] : []),
		...writerItems(message, writer),
	];
}

const attachmentMenuLabel = ({ kind, name }: Pick<Attachment, "kind" | "name">) => (kind === "invite" ? "Options for your invite" : `Options for ${name}`);

export { attachmentItems, attachmentMenuLabel, messageItems, personItems, readItems, sessionChatItems };
export type { WriterMenu };
