import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import type { ListedUser } from "../users/presence";
import { attachmentItems, attachmentMenuLabel, messageItems, personItems, readItems, sessionChatItems, type WriterMenu } from "./messageMenus";
import type { Attachment, AttachmentKind, Conversation } from "./messages";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const pick = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!.onSelect!();

describe("personItems", () => {
	const ana = (online: Partial<NonNullable<ListedUser["online"]>> | null): ListedUser => ({
		userId: "ana",
		displayName: "Ana Ruiz",
		online: online && { userId: "ana", displayName: "Ana Ruiz", slideId: "012", sessionId: null, hosting: false, since: "", version: 1, ...online },
		lastOnline: null,
	});
	const menu = (over: Partial<Parameters<typeof personItems>[1]> = {}) => ({
		me: { slideId: "012", sessionId: "s1", hosting: true },
		busy: false,
		onGo: vi.fn(),
		onInvite: vi.fn(),
		...over,
	});
	const notHosting = { me: { slideId: "012", sessionId: null, hosting: false } };

	it("goes to their slide only when it's a different one", () => {
		const m = menu(notHosting);
		const items = personItems(ana({ slideId: "004" }), m);
		expect(labels(items)).toEqual(["Go to their slide"]);
		pick(items, "Go to their slide");
		expect(m.onGo).toHaveBeenCalledWith("004");
		expect(personItems(ana({}), m)).toEqual([]);
		expect(personItems(ana({ slideId: null }), m)).toEqual([]);
		expect(personItems(ana(null), m)).toEqual([]);
	});

	it("invites them while you host, offline or not", () => {
		const m = menu();
		expect(labels(personItems(ana({ slideId: "004" }), m))).toEqual(["Go to their slide", "Invite to your session"]);
		const items = personItems(ana(null), m);
		expect(labels(items)).toEqual(["Invite to your session"]);
		pick(items, "Invite to your session");
		expect(m.onInvite).toHaveBeenCalledWith("ana");
	});

	it("greys the invite when they're in it, or one's on its way", () => {
		expect(labels(personItems(ana({ sessionId: "s1" }), menu()))).toEqual(["(Invite to your session)"]);
		expect(labels(personItems(ana(null), menu({ busy: true })))).toEqual(["(Invite to your session)"]);
	});

	it("has nothing for someone who isn't on the Users tab", () => {
		expect(personItems(undefined, menu())).toEqual([]);
	});
});

describe("readItems", () => {
	const chat = (id: string, unread: number) => ({ id, unread }) as Conversation;

	it("only offers all of them when another has some", () => {
		const onRead = vi.fn();
		const [ana, ben, session] = [chat("ana", 2), chat("ben", 0), chat("session", 1)];
		expect(labels(readItems(ana, [ana, ben, null], onRead))).toEqual(["Mark as read"]);
		const items = readItems(ana, [ana, ben, session], onRead);
		expect(labels(items)).toEqual(["Mark as read", "Mark all as read"]);
		pick(items, "Mark as read");
		expect(onRead).toHaveBeenLastCalledWith(["ana"]);
		pick(items, "Mark all as read");
		expect(onRead).toHaveBeenLastCalledWith(["ana", "session"]);
	});

	it("has nothing for one that's read, or a chat that didn't load", () => {
		expect(readItems(chat("ben", 0), [chat("ana", 2), chat("ben", 0)], vi.fn())).toEqual([]);
		expect(readItems(null, [chat("ana", 2)], vi.fn())).toEqual([]);
	});
});

describe("sessionChatItems", () => {
	const items = (over: Partial<Parameters<typeof sessionChatItems>[0]> = {}) =>
		sessionChatItems({ owner: true, ended: false, busy: false, onCopyInvite: vi.fn(), onDelete: vi.fn(), ...over });

	it("is the host's only, without a link once it's ended", () => {
		expect(labels(items())).toEqual(["Copy invite link", "Delete this session's chat"]);
		expect(labels(items({ ended: true }))).toEqual(["Delete this session's chat"]);
		expect(items({ owner: false })).toEqual([]);
	});

	it("never makes a link just by opening", () => {
		const onCopyInvite = vi.fn();
		const opened = items({ onCopyInvite });
		expect(onCopyInvite).not.toHaveBeenCalled();
		pick(opened, "Copy invite link");
		expect(onCopyInvite).toHaveBeenCalledOnce();
	});

	it("greys the link while one's being got, and leaves Delete out with no chat", () => {
		expect(labels(items({ busy: true, onDelete: null }))).toEqual(["(Copy invite link)"]);
	});
});

const writer = (over: Partial<WriterMenu> = {}): WriterMenu => ({
	me: "me",
	inSession: true,
	deactivated: new Map([["dan", "Dan"]]),
	name: "Ben Okafor",
	onMessage: vi.fn(),
	...over,
});

describe("messageItems", () => {
	const from = (fromUserId: string, w = writer()) => messageItems({ fromUserId }, "as shown", w, vi.fn());

	it("copies what's shown", () => {
		const copy = vi.fn();
		pick(messageItems({ fromUserId: "ben" }, "as ****", writer(), copy), "Copy message");
		expect(copy).toHaveBeenCalledWith("as ****", "the message");
	});

	it("messages whoever wrote it, from the session chat", () => {
		const w = writer();
		const items = from("ben", w);
		expect(labels(items)).toEqual(["Copy message", "Message Ben Okafor"]);
		pick(items, "Message Ben Okafor");
		expect(w.onMessage).toHaveBeenCalledWith("ben");
	});

	it("never messages you, someone deactivated, or who you're already talking to", () => {
		expect(labels(from("me"))).toEqual(["Copy message"]);
		expect(labels(from("dan"))).toEqual(["Copy message"]);
		expect(labels(from("ben", writer({ inSession: false })))).toEqual(["Copy message"]);
	});
});

describe("attachmentItems", () => {
	const sent = (kind: AttachmentKind, over: Partial<Attachment> = {}): Attachment => ({
		kind,
		name: "Tumour margin",
		slideId: "012",
		sourceCollectionId: null,
		inviteCode: null,
		bytes: 10,
		inStore: false,
		lastAddedByMe: null,
		...over,
	});
	const menu = () => ({
		slideId: "012",
		linkToSlide: (id: string) => `slide:${id}`,
		linkToInvite: (code: string) => `invite:${code}`,
		onSend: vi.fn(),
		copy: vi.fn(),
	});
	const direct = writer({ inSession: false });
	const items = (attachment: Attachment, w = direct, fromUserId = "ben", m = menu()) => attachmentItems({ fromUserId }, attachment, w, m);

	it("copies a saved thing's name, and a link to its slide from another", () => {
		for (const kind of ["annotations", "group", "cellCount", "collection"] as const) {
			expect(labels(items(sent(kind)))).toEqual(["Copy name"]);
			expect(labels(items(sent(kind, { slideId: "004" })))).toEqual(["Copy name", "Copy link to slide 004"]);
		}
		const m = menu();
		pick(items(sent("group", { slideId: "004" }), direct, "ben", m), "Copy link to slide 004");
		expect(m.copy).toHaveBeenCalledWith("slide:004", "the link to slide 004");
	});

	it("sends an area on from its own slide only", () => {
		expect(labels(items(sent("area")))).toEqual(["Send"]);
		expect(labels(items(sent("area", { slideId: "004" })))).toEqual(["Copy link to slide 004"]);
	});

	it("sends a tag on from anywhere", () => {
		expect(labels(items(sent("slideTag", { slideId: null })))).toEqual(["Send", "Copy name"]);
	});

	it("messages whoever sent it, last, in the session chat", () => {
		expect(labels(items(sent("slideTag", { slideId: null }), writer()))).toEqual(["Send", "Copy name", "Message Ben Okafor"]);
		expect(labels(items(sent("area"), writer()))).toEqual(["Send", "Message Ben Okafor"]);
		expect(labels(items(sent("group"), writer(), "me"))).toEqual(["Copy name"]);
	});

	it("copies your own invite's link, and has nothing for someone else's", () => {
		const invite = sent("invite", { inviteCode: "abc" });
		const m = menu();
		const mine = items(invite, direct, "me", m);
		expect(labels(mine)).toEqual(["Copy invite link", "Copy name"]);
		pick(mine, "Copy invite link");
		expect(m.copy).toHaveBeenCalledWith("invite:abc", "the invite link");
		expect(items(invite)).toEqual([]);
		expect(attachmentMenuLabel(invite)).toBe("Options for your invite");
		expect(attachmentMenuLabel(sent("group"))).toBe("Options for Tumour margin");
	});
});
