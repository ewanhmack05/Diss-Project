import { describe, expect, it } from "vitest";
import type { Annotation } from "../../interfaces/Annotation";
import type { CellCount } from "../../interfaces/CellCount";
import type { FullCollection } from "../collections/collectionGeoJson";
import {
	areaAttachment,
	addRequest,
	buildPayload,
	collectionAttachment,
	conversationName,
	deactivatedName,
	detailOf,
	draftToSend,
	formatBytes,
	mergeMessages,
	previewOf,
	problemText,
	readSentSlideTag,
	slideTagAttachment,
	startsRun,
	storeProblemText,
	totalUnread,
	type Conversation,
	type Message,
	type Staged,
} from "./messages";

function message(id: string, sent: string, extra: Partial<Message> = {}): Message {
	return { id, conversationId: "c", fromUserId: "alice", fromName: "Alice", body: "hi", sent, attachment: null, ...extra };
}

function conversation(extra: Partial<Conversation> = {}): Conversation {
	return { id: "c", kind: "direct", withUserId: "alice", sessionId: null, created: "2026-01-01", lastMessage: null, unread: 0, ...extra };
}

function annotation(id: string, extra: Partial<Annotation> = {}): Annotation {
	return {
		id,
		label: "",
		notes: "",
		colour: "#fff",
		shape: "rectangle",
		lineStyle: "solid",
		lineThickness: 1,
		geoJson: "{}",
		created: "2026-01-01",
		...extra,
	} as Annotation;
}

function cellCount(id: string, extra: Partial<CellCount> = {}): CellCount {
	return {
		id,
		label: "",
		notes: "",
		dots: "[]",
		withAnnotation: true,
		withRoi: false,
		count: 0,
		dotSize: 1,
		locationX: null,
		locationY: null,
		regionOfInterest: null,
		...extra,
	} as CellCount;
}

const grouped: FullCollection = {
	collectionId: "col",
	slideId: "003",
	collectionName: "Mine",
	annotations: [],
	cellCounts: [cellCount("c1", { groupId: "cg1" }), cellCount("c2", { groupId: "cg1" }), cellCount("c3")],
	cellCountGroups: [
		{ id: "cg1", name: "Mitoses", notes: "Hot spots" },
		{ id: "cg2", name: "Empty" },
	],
};

const full: FullCollection = {
	collectionId: "col",
	slideId: "003",
	collectionName: "Mine",
	annotations: [
		annotation("a1", { label: "Lump", groupId: "g1" }),
		annotation("a2", { groupId: "g1" }),
		annotation("a3", { groupId: "g2" }),
		annotation("a4"),
	],
	cellCounts: [cellCount("c1", { label: "Mitoses" }), cellCount("c2")],
	groups: [
		{ id: "g1", name: "Tumour", notes: "Look here" },
		{ id: "g2", name: "Stroma" },
		{ id: "g3", name: "Empty" },
	],
};

describe("conversationName", () => {
	it("uses the Users list first", () => {
		expect(conversationName(conversation(), [{ userId: "alice", displayName: "Alice Moore" }])).toBe("Alice Moore");
	});

	it("falls back to their last message when they aren't on it", () => {
		expect(conversationName(conversation({ lastMessage: message("m", "1", { fromName: "Alice then" }) }), [])).toBe("Alice then");
	});

	it("doesn't call them by your name when the last message was yours", () => {
		expect(conversationName(conversation({ lastMessage: message("m", "1", { fromUserId: "me", fromName: "Me" }) }), [])).toBe("Someone");
	});

	it("names someone deactivated from the hub's list, marked, even when the last message was yours", () => {
		const off = new Map([["alice", "Alice Moore"]]);
		const mine = conversation({ lastMessage: message("m", "1", { fromUserId: "me", fromName: "Me" }) });
		expect(conversationName(mine, [], off)).toBe("Alice Moore (deactivated)");
	});

	it("marks them deactivated even if an old Users list still has them", () => {
		const off = new Map([["alice", "Alice Moore"]]);
		expect(conversationName(conversation(), [{ userId: "alice", displayName: "Alice Moore" }], off)).toBe("Alice Moore (deactivated)");
	});

	it("leaves everyone else alone", () => {
		const off = new Map([["bob", "Bob Hughes"]]);
		expect(conversationName(conversation(), [{ userId: "alice", displayName: "Alice Moore" }], off)).toBe("Alice Moore");
	});
});

describe("deactivatedName", () => {
	it("says so after the name", () => {
		expect(deactivatedName("Sam Reid")).toBe("Sam Reid (deactivated)");
	});
});

describe("totalUnread", () => {
	it("counts direct conversations and the session chat", () => {
		expect(totalUnread([conversation({ unread: 2 }), conversation({ unread: 3 })], conversation({ unread: 4 }))).toBe(9);
		expect(totalUnread([], null)).toBe(0);
	});
});

describe("mergeMessages", () => {
	it("goes oldest first, whichever order they came in", () => {
		const merged = mergeMessages([message("b", "2026-01-02")], [message("c", "2026-01-03"), message("a", "2026-01-01")]);
		expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"]);
	});

	it("has each once, keeping the newest copy", () => {
		const merged = mergeMessages([message("a", "1", { body: "old" })], [message("a", "1", { body: "new" })]);
		expect(merged).toHaveLength(1);
		expect(merged[0].body).toBe("new");
	});

	it("keeps the order steady when two have the same time", () => {
		const order = (list: Message[]) => mergeMessages([], list).map((m) => m.id);
		expect(order([message("b", "1"), message("a", "1")])).toEqual(order([message("a", "1"), message("b", "1")]));
	});
});

describe("draftToSend", () => {
	const draft = { id: "m1", body: "Look at this", staged: null };

	it("keeps its id for the same message sent again", () => {
		const first = draftToSend(draft);
		expect(first.id).toBe("m1");
		expect(draftToSend(first).id).toBe("m1");
	});

	// The first could have been saved, and messaging would answer with that one.
	it("gets a new one once it's been changed since it failed", () => {
		const first = draftToSend(draft);
		const changed = draftToSend({ ...first, body: "Look at this one" });
		expect(changed.id).not.toBe("m1");
		expect(draftToSend(changed).id).toBe(changed.id);
		expect(draftToSend({ ...first, staged: { area: true } as unknown as Staged }).id).not.toBe("m1");
	});
});

describe("previewOf", () => {
	const attachment = {
		kind: "group",
		name: "Tumour",
		slideId: null,
		sourceCollectionId: null,
		inviteCode: null,
		bytes: 1,
		inStore: false,
		lastAddedByMe: null,
	} as const;

	it("says when there is nothing yet", () => {
		expect(previewOf(null, "me")).toBe("No messages yet");
	});

	it("says when it was you", () => {
		expect(previewOf(message("m", "1", { fromUserId: "me", body: "hello" }), "me")).toBe("You: hello");
		expect(previewOf(message("m", "1", { body: "hello" }), "me")).toBe("hello");
	});

	it("names what was sent when there is no text", () => {
		expect(previewOf(message("m", "1", { body: "", attachment }), "me")).toBe("Group - Tumour");
		expect(previewOf(message("m", "1", { body: "", attachment: { ...attachment, kind: "area", name: "Area of slide 003" } }), "me")).toBe(
			"Area - Area of slide 003",
		);
		expect(previewOf(message("m", "1", { body: "", attachment: { ...attachment, kind: "slideTag", name: "Patient 12" } }), "me")).toBe(
			"Tag - Patient 12",
		);
	});
});

describe("areaAttachment", () => {
	const area = { center: [100, -100] as [number, number], resolution: 2, rotation: 0, extent: [0, -200, 200, 0] as [number, number, number, number] };

	it("is of the slide it was picked on, wherever you are once it goes", () => {
		const sent = { kind: "area", name: "Area of slide 003", slideId: "003", payload: area };
		expect(areaAttachment({ area, slideId: "003" }, { slideId: "003", collectionId: "c1" })).toEqual({ ...sent, sourceCollectionId: "c1" });
		// The collection you're in now is the other slide's.
		expect(areaAttachment({ area, slideId: "003" }, { slideId: "007", collectionId: "c2" })).toEqual({ ...sent, sourceCollectionId: undefined });
	});
});

describe("slideTagAttachment", () => {
	it("sends the tag and the slides that have it now, named for the tag", () => {
		expect(slideTagAttachment({ tag: "Patient 12", slideIds: ["001", "003"] })).toEqual({
			kind: "slideTag",
			name: "Patient 12",
			payload: { tag: "Patient 12", slideIds: ["001", "003"] },
		});
	});
});

describe("readSentSlideTag", () => {
	it("reads what was sent", () => {
		expect(readSentSlideTag({ tag: "H&E", slideIds: ["001", "003"] })).toEqual({ tag: "H&E", slideIds: ["001", "003"] });
	});

	it("leaves out blank, odd and repeated slides", () => {
		expect(readSentSlideTag({ tag: "t", slideIds: ["001", "", " ", 7, null, "x".repeat(201), "001", "002"] })).toEqual({
			tag: "t",
			slideIds: ["001", "002"],
		});
	});

	it("is no slides when there's no list", () => {
		expect(readSentSlideTag({ tag: "t" })).toEqual({ tag: "t", slideIds: [] });
		expect(readSentSlideTag({ tag: "t", slideIds: "001" })).toEqual({ tag: "t", slideIds: [] });
	});

	it.each([
		["nothing", null],
		["text", "t"],
		["no tag", { slideIds: ["001"] }],
		["a blank tag", { tag: " ", slideIds: [] }],
		["a tag that isn't text", { tag: 5, slideIds: [] }],
		["a tag longer than a tag can be", { tag: "t".repeat(65), slideIds: [] }],
	])("is nothing for %s", (_, payload) => {
		expect(readSentSlideTag(payload)).toBeNull();
	});
});

describe("buildPayload", () => {
	it("sends only the annotations picked, with the groups they are in", () => {
		const built = buildPayload(full, { kind: "annotations", ids: ["a1", "a4"] })!;
		expect(built.payload.annotations.map((a) => a.id)).toEqual(["a1", "a4"]);
		expect(built.payload.cellCounts).toEqual([]);
		expect(built.payload.groups).toEqual([{ name: "Tumour", notes: "Look here", annotationIds: ["a1"] }]);
		expect(built.name).toBe("2 annotations");
	});

	it("calls one annotation by its label, or by what it is if it has none", () => {
		expect(buildPayload(full, { kind: "annotations", ids: ["a1"] })!.name).toBe("Lump");
		expect(buildPayload(full, { kind: "annotations", ids: ["a2"] })!.name).toBe("1 annotation");
	});

	it("sends a group with what is in it", () => {
		const built = buildPayload(full, { kind: "group", id: "g1" })!;
		expect(built.name).toBe("Tumour");
		expect(built.payload.annotations.map((a) => a.id)).toEqual(["a1", "a2"]);
		expect(built.payload.groups).toEqual([{ name: "Tumour", notes: "Look here", annotationIds: ["a1", "a2"] }]);
	});

	it("sends a cell count on its own", () => {
		const built = buildPayload(full, { kind: "cellCount", id: "c1" })!;
		expect(built.name).toBe("Mitoses");
		expect(built.payload.cellCounts.map((c) => c.id)).toEqual(["c1"]);
		expect(built.payload.annotations).toEqual([]);
	});

	it("sends a group of cell counts with what is in it", () => {
		const built = buildPayload(grouped, { kind: "cellCountGroup", id: "cg1" })!;
		expect(built.name).toBe("Mitoses");
		expect(built.payload.cellCounts.map((c) => c.id)).toEqual(["c1", "c2"]);
		expect(built.payload.annotations).toEqual([]);
		expect(built.payload.cellCountGroups).toEqual([{ name: "Mitoses", notes: "Hot spots", cellCountIds: ["c1", "c2"] }]);
	});

	it("is nothing for a group of cell counts that is empty or gone", () => {
		expect(buildPayload(grouped, { kind: "cellCountGroup", id: "cg2" })).toBeNull();
		expect(buildPayload(grouped, { kind: "cellCountGroup", id: "gone" })).toBeNull();
	});

	it("keeps the group a single cell count is in", () => {
		expect(buildPayload(grouped, { kind: "cellCount", id: "c1" })!.payload.cellCountGroups).toEqual([
			{ name: "Mitoses", notes: "Hot spots", cellCountIds: ["c1"] },
		]);
	});

	it("is nothing when what was picked has gone or is empty", () => {
		expect(buildPayload(full, { kind: "group", id: "g3" })).toBeNull();
		expect(buildPayload(full, { kind: "annotations", ids: ["gone"] })).toBeNull();
		expect(buildPayload(full, { kind: "cellCount", id: "gone" })).toBeNull();
	});

	it("keeps the name within what messaging takes", () => {
		const long = { ...full, groups: [{ ...full.groups![0], name: "x".repeat(300) }] };
		expect(buildPayload(long, { kind: "group", id: "g1" })!.name).toHaveLength(200);
	});
});

describe("collectionAttachment", () => {
	it("says which collection and how big, without any rows", () => {
		const sent = { name: "Friday", slideId: "003", bytes: 25_000_000 };
		expect(collectionAttachment(sent, "c1")).toEqual({
			kind: "collection",
			name: "Friday",
			slideId: "003",
			sourceCollectionId: "c1",
			inStore: true,
			bytes: 25_000_000,
		});
	});

	it("keeps the name and the size within what messaging takes", () => {
		const sent = collectionAttachment({ name: "x".repeat(300), slideId: "003", bytes: 5e9 }, "c1");
		expect(sent.name).toHaveLength(200);
		expect(sent.bytes).toBe(2147483647);
	});
});

describe("storeProblemText", () => {
	it("passes on what annotation-store said, and says when it's gone", async () => {
		const changed = new Response(JSON.stringify("It's changed since"), { status: 409 });
		expect(storeProblemText(409, await detailOf(changed))).toBe("It's changed since");
		const busy = new Response(JSON.stringify({ title: "Service Unavailable", detail: "Try again" }), { status: 503 });
		expect(storeProblemText(503, await detailOf(busy))).toBe("Try again");
		expect(storeProblemText(404, "")).toBe("That's gone, or you can't open it any more");
		expect(storeProblemText(500, "stack trace")).toBe("Couldn't do that - try again");
	});
});

describe("formatBytes", () => {
	it("reads as a person would say it", () => {
		expect(formatBytes(500)).toBe("500 bytes");
		expect(formatBytes(2048)).toBe("2KB");
		expect(formatBytes(1024 * 1024 * 6.5)).toBe("6.5MB");
	});
});

describe("addRequest", () => {
	const sender = { id: "m1", fromUserId: "alice", fromName: "Alice" };
	const card = { kind: "group", name: "Tumour", sourceCollectionId: "col", slideId: "003" } as const;
	const rows = {
		annotations: [annotation("a1", { groupId: "g1" }), annotation("a2", { groupId: "g1" })],
		cellCounts: [cellCount("c1", { regionOfInterest: { id: "r1" } as CellCount["regionOfInterest"] })],
		groups: [{ name: "Tumour", notes: "Look here", annotationIds: ["a1", "a2", "not-sent"] }],
	};

	it("gives everything new ids", () => {
		const request = addRequest(rows, sender, card);
		const ids = [...request.annotations.map((a) => a.id), ...request.cellCounts.map((c) => c.id)];
		expect(new Set(ids).size).toBe(3);
		for (const old of ["a1", "a2", "c1"]) expect(ids).not.toContain(old);
		expect(request.cellCounts[0].regionOfInterest!.id).not.toBe("r1");
	});

	it("gives different ids each time, so adding twice adds it twice", () => {
		expect(addRequest(rows, sender, card).annotations[0].id).not.toBe(addRequest(rows, sender, card).annotations[0].id);
	});

	it("takes annotations out of the groups they were in, which are the sender’s", () => {
		expect(addRequest(rows, sender, card).annotations.every((a) => a.groupId === null)).toBe(true);
	});

	it("moves groups to the new ids, dropping any that were not sent", () => {
		const request = addRequest(rows, sender, card);
		expect(request.groups[0].annotationIds).toEqual(request.annotations.map((a) => a.id));
		expect(request.groups[0].notes).toBe("Look here");
	});

	it("moves cell count groups to the new ids too, and out of the group they were in", () => {
		const request = addRequest(
			{
				annotations: [],
				cellCounts: [cellCount("c1", { groupId: "cg1" })],
				groups: [],
				cellCountGroups: [{ name: "Mitoses", cellCountIds: ["c1", "not-sent"] }],
			},
			sender,
			card,
		);
		expect(request.cellCounts[0].groupId).toBeNull();
		expect(request.cellCountGroups).toEqual([{ name: "Mitoses", cellCountIds: [request.cellCounts[0].id] }]);
	});

	it("copes with something sent before cell count groups", () => {
		expect(addRequest(rows, sender, card).cellCountGroups).toEqual([]);
	});

	it("says where it came from, row by row", () => {
		const request = addRequest(rows, sender, card);
		expect(request.source).toMatchObject({
			messageId: "m1",
			fromUserId: "alice",
			fromName: "Alice",
			kind: "group",
			name: "Tumour",
			collectionId: "col",
			slideId: "003",
		});
		expect(request.source.rows).toEqual([
			{ entity: "annotation", from: "a1", to: request.annotations[0].id },
			{ entity: "annotation", from: "a2", to: request.annotations[1].id },
			{ entity: "cellCount", from: "c1", to: request.cellCounts[0].id },
		]);
	});

	it("leaves what was sent as it was, since it's also on screen", () => {
		const before = JSON.stringify(rows);
		addRequest(rows, sender, card);
		expect(JSON.stringify(rows)).toBe(before);
	});
});

describe("startsRun", () => {
	const at = (time: string, fromUserId = "alice") => message(time, `2026-11-05T${time}:00Z`, { fromUserId });

	it("starts with the first message", () => {
		expect(startsRun(undefined, at("10:00"))).toBe(true);
	});

	it("carries on for the same person soon after", () => {
		expect(startsRun(at("10:00"), at("10:04"))).toBe(false);
		expect(startsRun(at("10:00"), at("10:05"))).toBe(false);
	});

	it("starts again after a gap, or for someone else", () => {
		expect(startsRun(at("10:00"), at("10:06"))).toBe(true);
		expect(startsRun(at("10:00"), at("10:01", "bob"))).toBe(true);
	});

	it("starts again if the times are out of order or unreadable", () => {
		expect(startsRun(at("10:05"), at("10:00"))).toBe(true);
		expect(startsRun(message("a", "nonsense"), message("b", "nonsense"))).toBe(true);
	});
});

describe("problemText", () => {
	it("passes on what messaging said about size and ended sessions", () => {
		expect(problemText(413, "That's 300.0MB, more than one message can hold")).toBe("That's 300.0MB, more than one message can hold");
		expect(problemText(409, "Ended")).toBe("Ended");
	});

	it("has its own words for the rest", () => {
		expect(problemText(0, "")).toContain("Can't reach messaging");
		expect(problemText(404, "ignored")).toContain("not in it");
		expect(problemText(503, "")).toContain("Can't check");
		expect(problemText(500, "stack trace")).toBe("Couldn't do that - try again");
	});
});
