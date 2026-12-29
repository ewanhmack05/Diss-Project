import type { Annotation } from "../../interfaces/Annotation";
import type { CellCount } from "../../interfaces/CellCount";
import type { Viewport } from "../realtime/realtime";
import { newId } from "../../newId";
import type { FullCollection } from "../collections/collectionGeoJson";

// As messaging gives them - see messaging/README.md.
type ConversationKind = "direct" | "session";
type AttachmentKind = "annotations" | "group" | "cellCount" | "collection" | "invite" | "area" | "slideTag";

interface Attachment {
	kind: AttachmentKind;
	name: string;
	slideId: string | null;
	sourceCollectionId: string | null;
	inviteCode: string | null;
	bytes: number;
	// A whole collection, which annotation-store has under the message's id.
	inStore: boolean;
	lastAddedByMe: string | null;
}

interface Message {
	id: string;
	conversationId: string;
	fromUserId: string;
	fromName: string;
	body: string;
	sent: string;
	attachment: Attachment | null;
}

interface Conversation {
	id: string;
	kind: ConversationKind;
	withUserId: string | null;
	sessionId: string | null;
	created: string;
	lastMessage: Message | null;
	unread: number;
}

// What's kept in a message: the rows themselves, shaped so adding them is an
// import. messaging doesn't read them.
interface SentRows {
	annotations: Annotation[];
	cellCounts: CellCount[];
	groups: { name: string; notes?: string; annotationIds: string[] }[];
	cellCountGroups?: { name: string; notes?: string; cellCountIds: string[] }[];
}

interface NewAttachment {
	kind: AttachmentKind;
	name: string;
	slideId?: string;
	sourceCollectionId?: string;
	inviteCode?: string;
	// The rows, for an area where it is, or for a tag which slides had it. Not for
	// a whole collection, which is a point in its history instead.
	payload?: SentRows | Viewport | SentSlideTag;
	inStore?: boolean;
	bytes?: number;
}

// What annotation-store answers when a collection's sent.
interface SentVersion {
	name: string;
	slideId: string;
	bytes: number;
}

interface SendMessage {
	id: string;
	body: string;
	attachment?: NewAttachment;
}

// What's being sent, from a Send button where it's saved. It's read when it goes.
// A collection is the one you're in unless it says otherwise.
type SendPick =
	| { kind: "annotations"; ids: string[] }
	| { kind: "group"; id: string }
	| { kind: "cellCount"; id: string }
	| { kind: "cellCountGroup"; id: string }
	| { kind: "collection"; collectionId?: string };

// A gallery tag, as it's sent: the tag, and the slides that had it then -
// for when it's been deleted or renamed by the time it's opened.
interface SentSlideTag {
	tag: string;
	slideIds: string[];
}

// With the slide it's of, as you may have moved to another by the time it goes.
interface StagedArea {
	area: Viewport;
	slideId: string;
}

// What's going with a message, before it's sent.
type Staged = { label: string } & ({ pick: SendPick } | { invite: true } | StagedArea | { slideTag: SentSlideTag });

// A message that's not been sent yet. The id is kept until it's gone through, so
// sending again after a dropped connection is the same message.
interface Draft {
	id: string;
	body: string;
	staged: Staged | null;
	// What it said when it was last sent, if that didn't go through.
	tried?: Pick<Draft, "body" | "staged">;
}

// The same id again for the same message, but a new one once it's been changed.
// The one that failed may have been saved with its answer lost, and this isn't it.
function draftToSend(draft: Draft): Draft {
	const { body, staged, tried } = draft;
	const changed = tried && (tried.body !== body || tried.staged !== staged);
	return { ...draft, id: changed ? newId() : draft.id, tried: { body, staged } };
}

// Who a conversation's with, before there's necessarily a conversation.
type ChatTarget = { kind: "direct"; userId: string } | { kind: "session"; sessionId: string };

// What messaging's limits are - it checks them too.
const MAX_BODY = 4000;
const MAX_NAME = 200;
// The body's counter only shows once it's getting close.
const BODY_COUNT_FROM = 3500;

const NOUNS: Record<AttachmentKind, string> = {
	annotations: "Annotations",
	group: "Group",
	cellCount: "Cell count",
	collection: "Collection",
	invite: "Invite",
	area: "Area",
	slideTag: "Tag",
};

function attachmentNoun(kind: AttachmentKind): string {
	return NOUNS[kind] ?? "Something";
}

// Direct conversations don't say who it's with by name, so it's from the Users
// tab's list - or their last message, for anyone it doesn't have.
// A deactivated account is off the Users list, so its name comes from the
// hub's list of those instead, marked so nobody waits for a reply.
function conversationName(
	conversation: Conversation,
	users: { userId: string; displayName: string }[],
	deactivated: ReadonlyMap<string, string> = new Map(),
): string {
	const off = conversation.withUserId ? deactivated.get(conversation.withUserId) : undefined;
	if (off !== undefined) return deactivatedName(off);
	const known = users.find((u) => u.userId === conversation.withUserId)?.displayName;
	if (known) return known;
	const last = conversation.lastMessage;
	return last && last.fromUserId === conversation.withUserId ? last.fromName : "Someone";
}

function deactivatedName(name: string): string {
	return `${name} (deactivated)`;
}

function totalUnread(direct: Conversation[], sessionChat: Conversation | null): number {
	return direct.reduce((sum, c) => sum + c.unread, sessionChat?.unread ?? 0);
}

// Oldest first, each once. Pages overlap when something arrives between two
// fetches, and a message answers both the send and the next load.
function mergeMessages(current: Message[], incoming: Message[]): Message[] {
	const byId = new Map(current.map((m) => [m.id, m]));
	for (const message of incoming) byId.set(message.id, message);
	return [...byId.values()].sort((a, b) => a.sent.localeCompare(b.sent) || a.id.localeCompare(b.id));
}

// The line under a conversation's name.
function previewOf(message: Message | null, myId: string): string {
	if (!message) return "No messages yet";
	const who = message.fromUserId === myId ? "You: " : "";
	if (message.body) return who + message.body;
	return who + (message.attachment ? `${attachmentNoun(message.attachment.kind)} - ${message.attachment.name}` : "");
}

function plural(n: number, one: string, many: string): string {
	return `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
}

// Groups by name, as an import takes them, with only the rows being sent.
function groupsFor(full: FullCollection, annotations: Annotation[]): SentRows["groups"] {
	return (full.groups ?? []).flatMap((group) => {
		const annotationIds = annotations.filter((a) => a.groupId === group.id).map((a) => a.id);
		return annotationIds.length > 0 ? [{ name: group.name, notes: group.notes, annotationIds }] : [];
	});
}

function countGroupsFor(full: FullCollection, cellCounts: CellCount[]): NonNullable<SentRows["cellCountGroups"]> {
	return (full.cellCountGroups ?? []).flatMap((group) => {
		const cellCountIds = cellCounts.filter((c) => c.groupId === group.id).map((c) => c.id);
		return cellCountIds.length > 0 ? [{ name: group.name, notes: group.notes, cellCountIds }] : [];
	});
}

// The rows for what was picked, from the whole collection, and what to call
// it. Null if there's nothing there to send, like a group that's been emptied.
function buildPayload(full: FullCollection, pick: Exclude<SendPick, { kind: "collection" }>): { name: string; payload: SentRows } | null {
	let annotations: Annotation[] = [];
	let cellCounts: CellCount[] = [];
	let name: string;
	if (pick.kind === "annotations") {
		const ids = new Set(pick.ids);
		annotations = full.annotations.filter((a) => ids.has(a.id));
		name = annotations.length === 1 && annotations[0].label ? annotations[0].label : plural(annotations.length, "annotation", "annotations");
	} else if (pick.kind === "group") {
		annotations = full.annotations.filter((a) => a.groupId === pick.id);
		name = full.groups?.find((g) => g.id === pick.id)?.name ?? "A group";
	} else if (pick.kind === "cellCount") {
		cellCounts = full.cellCounts.filter((c) => c.id === pick.id);
		name = cellCounts[0]?.label || "Cell count";
	} else {
		cellCounts = full.cellCounts.filter((c) => c.groupId === pick.id);
		name = full.cellCountGroups?.find((g) => g.id === pick.id)?.name ?? "A group";
	}
	if (annotations.length === 0 && cellCounts.length === 0) return null;
	return {
		name: name.slice(0, MAX_NAME),
		payload: { annotations, cellCounts, groups: groupsFor(full, annotations), cellCountGroups: countGroupsFor(full, cellCounts) },
	};
}

// messaging keeps the size as a 32 bit number, and it's only for the card.
const MAX_BYTES = 2 ** 31 - 1;

function collectionAttachment(sent: SentVersion, collectionId: string): NewAttachment {
	return {
		kind: "collection",
		name: sent.name.slice(0, MAX_NAME),
		slideId: sent.slideId,
		sourceCollectionId: collectionId,
		inStore: true,
		bytes: Math.min(sent.bytes, MAX_BYTES),
	};
}

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} bytes`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// Where it came from - annotation-store keeps this on the change.
interface ImportSource {
	messageId: string;
	fromUserId: string;
	fromName: string;
	kind: AttachmentKind;
	name: string;
	collectionId: string | null;
	slideId: string | null;
	rows: { entity: "annotation" | "cellCount"; from: string; to: string }[];
}

// What adding it sends to annotation-store: new ids, so adding twice adds it
// twice, and a note of which row each came from.
function addRequest(
	rows: SentRows,
	message: Pick<Message, "id" | "fromUserId" | "fromName">,
	attachment: Pick<Attachment, "kind" | "name" | "sourceCollectionId" | "slideId">,
) {
	const newIds = new Map<string, string>();
	const annotations = rows.annotations.map((annotation) => {
		const id = newId();
		newIds.set(annotation.id, id);
		return { ...annotation, id, groupId: null };
	});
	const cellCounts = rows.cellCounts.map((cellCount) => {
		const id = newId();
		newIds.set(cellCount.id, id);
		const region = cellCount.regionOfInterest;
		return { ...cellCount, id, groupId: null, regionOfInterest: region ? { ...region, id: newId() } : null };
	});
	const source: ImportSource = {
		messageId: message.id,
		fromUserId: message.fromUserId,
		fromName: message.fromName,
		kind: attachment.kind,
		name: attachment.name,
		collectionId: attachment.sourceCollectionId,
		slideId: attachment.slideId,
		rows: [
			...rows.annotations.map((a) => ({ entity: "annotation" as const, from: a.id, to: newIds.get(a.id)! })),
			...rows.cellCounts.map((c) => ({ entity: "cellCount" as const, from: c.id, to: newIds.get(c.id)! })),
		],
	};
	const groups = rows.groups.map((group) => ({
		...group,
		annotationIds: group.annotationIds.flatMap((id) => {
			const moved = newIds.get(id);
			return moved ? [moved] : [];
		}),
	}));
	const cellCountGroups = (rows.cellCountGroups ?? []).map((group) => ({
		...group,
		cellCountIds: group.cellCountIds.flatMap((id) => {
			const moved = newIds.get(id);
			return moved ? [moved] : [];
		}),
	}));
	return { annotations, cellCounts, groups, cellCountGroups, skipped: [], source };
}

function areaAttachment({ area, slideId }: StagedArea, here: { slideId: string; collectionId: string | null }): NewAttachment {
	return {
		kind: "area",
		name: `Area of slide ${slideId}`,
		slideId,
		sourceCollectionId: (slideId === here.slideId && here.collectionId) || undefined,
		payload: area,
	};
}

function slideTagAttachment(sent: SentSlideTag): NewAttachment {
	return { kind: "slideTag", name: sent.tag.slice(0, MAX_NAME), payload: { tag: sent.tag, slideIds: sent.slideIds } };
}

// What a sent tag says, checked - it's whatever the sender's viewer put
// there. Each slide once, blank and odd ones left out. Null if there's no
// tag.
const MAX_SENT_SLIDE_ID = 200;
const MAX_SENT_TAG = 64;

function readSentSlideTag(payload: unknown): SentSlideTag | null {
	if (!payload || typeof payload !== "object") return null;
	const { tag, slideIds } = payload as Partial<Record<keyof SentSlideTag, unknown>>;
	if (typeof tag !== "string" || tag.trim() === "" || tag.length > MAX_SENT_TAG) return null;
	const slides = Array.isArray(slideIds)
		? slideIds.filter((id): id is string => typeof id === "string" && id.trim() !== "" && id.length <= MAX_SENT_SLIDE_ID)
		: [];
	return { tag, slideIds: [...new Set(slides)] };
}

// Whether this message gets a name and time, or carries on from the last one:
// the same person, the same day, and within a few minutes.
const RUN_WITHIN_MS = 5 * 60 * 1000;

function startsRun(before: Message | undefined, message: Message): boolean {
	if (!before || before.fromUserId !== message.fromUserId) return true;
	const gap = new Date(message.sent).getTime() - new Date(before.sent).getTime();
	return !(gap >= 0 && gap <= RUN_WITHIN_MS);
}

// The services answer with a JSON string or a plain one, depending on the error.
async function detailOf(response: Response): Promise<string> {
	const text = await response.text().catch(() => "");
	try {
		const parsed = JSON.parse(text);
		return typeof parsed === "string" ? parsed : (parsed?.detail ?? parsed?.title ?? "");
	} catch {
		return text;
	}
}

// What to tell someone when annotation-store turns down a sent collection.
function storeProblemText(status: number, detail: string): string {
	if (status === 404) return "That's gone, or you can't open it any more";
	if ([400, 409, 503].includes(status) && detail) return detail;
	return "Couldn't do that - try again";
}

// What to tell someone when a call to messaging fails.
function problemText(status: number, detail: string): string {
	if (status === 0) return "Can't reach messaging - try again";
	if (status === 413) return detail || "Too big to send";
	if (status === 409) return detail || "This session's ended, so its chat is read only";
	if (status === 404) return "That's gone, or you're not in it any more";
	if (status === 503) return "Can't check you're in the session right now - try again";
	if (status === 400 && detail) return detail;
	return "Couldn't do that - try again";
}

export {
	draftToSend,
	BODY_COUNT_FROM,
	MAX_BODY,
	addRequest,
	areaAttachment,
	attachmentNoun,
	buildPayload,
	collectionAttachment,
	conversationName,
	deactivatedName,
	detailOf,
	formatBytes,
	mergeMessages,
	previewOf,
	problemText,
	readSentSlideTag,
	slideTagAttachment,
	startsRun,
	storeProblemText,
	totalUnread,
};
export type {
	Attachment,
	AttachmentKind,
	ChatTarget,
	Conversation,
	Draft,
	ImportSource,
	Message,
	NewAttachment,
	SendMessage,
	SendPick,
	SentRows,
	SentSlideTag,
	SentVersion,
	Staged,
	StagedArea,
};
