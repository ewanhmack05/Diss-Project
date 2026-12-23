import { describe, expect, it } from "vitest";
import type { Participant } from "./realtime";
import { activeUsers, sessionPeople } from "./activeUsers";

const person = (userId: string, extra: Partial<Participant> = {}): Participant => ({
	connectionId: `c-${userId}`,
	roomId: "r",
	userId,
	displayName: userId,
	colour: "#000",
	joined: "2026-10-20T00:00:00Z",
	host: false,
	canEdit: false,
	viewport: null,
	sketches: null,
	screen: null,
	...extra,
});

describe("activeUsers", () => {
	it("puts the host first, then editors, viewers and guests, each by name", () => {
		const me = person("me", { displayName: "Zed", canEdit: true });
		const others = [
			person("g2", { displayName: "Guest b", guest: true }),
			person("v1", { displayName: "Viewer" }),
			person("h", { displayName: "Host", host: true, canEdit: true }),
			person("e1", { displayName: "Amy", canEdit: true }),
			person("g1", { displayName: "Guest a", guest: true }),
		];
		expect(activeUsers(me, others).map((u) => [u.name, u.kind])).toEqual([
			["Host", "host"],
			["Amy", "editor"],
			["Zed", "editor"],
			["Viewer", "viewer"],
			["Guest a", "guest"],
			["Guest b", "guest"],
		]);
	});

	it("sorts numbers in names the way people expect", () => {
		const others = ["Guest 10", "Guest 2", "Guest 1"].map((name) => person(name, { displayName: name, guest: true }));
		expect(activeUsers(null, others).map((u) => u.name)).toEqual(["Guest 1", "Guest 2", "Guest 10"]);
	});

	it("marks you, and only you", () => {
		const me = person("me");
		const users = activeUsers(me, [person("other")]);
		expect(users.find((u) => u.userId === "me")?.me).toBe(true);
		expect(users.find((u) => u.userId === "other")?.me).toBe(false);
	});

	it("shows someone in two tabs once, with both connections and the most they can do", () => {
		const others = [person("amy", { connectionId: "tab1" }), person("amy", { connectionId: "tab2", canEdit: true })];
		const [amy, ...rest] = activeUsers(null, others);
		expect(rest).toEqual([]);
		expect(amy.kind).toBe("editor");
		expect(amy.connectionIds).toEqual(["tab1", "tab2"]);
	});

	it("counts you once when your other tab is in the list too", () => {
		const me = person("me", { connectionId: "here" });
		const users = activeUsers(me, [person("me", { connectionId: "there" })]);
		expect(users).toHaveLength(1);
		expect(users[0].me).toBe(true);
	});

	it("treats a guest as a guest even if a role flag says otherwise", () => {
		expect(activeUsers(null, [person("g", { guest: true, canEdit: true })])[0].kind).toBe("guest");
	});

	it("is empty before joining, with nobody else there", () => {
		expect(activeUsers(null, [])).toEqual([]);
	});

	it("says which slice each person's on, from their first tab that's sent one", () => {
		const viewport = (z: number | null) => ({ center: [0, 0] as [number, number], resolution: 1, rotation: 0, extent: [0, 0, 1, 1] as [number, number, number, number], z });
		const others = [
			person("ann", { connectionId: "a1", viewport: null }),
			person("ann", { connectionId: "a2", viewport: viewport(4) }),
			person("bob", { viewport: viewport(0) }),
			person("cy", { viewport: viewport(null) }),
		];
		const users = activeUsers(null, others);
		expect(Object.fromEntries(users.map((u) => [u.userId, u.slice]))).toEqual({ ann: 4, bob: 0, cy: null });
	});

	it("says who's in 3D, in any of their tabs", () => {
		const screen = (view: "2d" | "3d") => ({
			panels: [],
			tabs: {},
			adjustments: null,
			viewedCellCountId: null,
			viewedAnnotationId: null,
			editingAnnotationId: null,
			editingCellCountId: null,
			depth: {
				view,
				settings: { cut: "none" as const, cutPosition: 0.5, opacity: 1, stretch: 1, trueDepth: false, spacing: 0, firstSlice: 0, lastSlice: 4, guides: true },
			},
		});
		const others = [
			person("ann", { connectionId: "a1", screen: screen("2d") }),
			person("ann", { connectionId: "a2", screen: screen("3d") }),
			person("bob", { screen: screen("2d") }),
			person("cy"),
		];
		const users = activeUsers(null, others);
		expect(Object.fromEntries(users.map((u) => [u.userId, u.threeD]))).toEqual({ ann: true, bob: false, cy: false });
	});
});

describe("sessionPeople", () => {
	const members = [
		{ userId: "h", displayName: "Host", role: "owner" as const },
		{ userId: "amy", displayName: "Amy", role: "editor" as const },
		{ userId: "bob", displayName: "", role: "viewer" as const },
	];

	it("has everyone once, whoever's here first", () => {
		const people = sessionPeople(members, activeUsers(person("bob"), [person("h", { host: true })]));
		expect(people.map((p) => [p.name, p.role, !!p.active])).toEqual([
			["Host", "owner", true],
			["bob", "viewer", true],
			["Amy", "editor", false],
		]);
	});

	it("goes by the saved role, not what the room last heard", () => {
		const [amy] = sessionPeople([members[1]], activeUsers(null, [person("amy", { canEdit: false })]));
		expect(amy.role).toBe("editor");
	});

	it("has someone who's just joined before the members load again", () => {
		const people = sessionPeople(members, activeUsers(null, [person("new", { canEdit: true })]));
		expect(people[0]).toMatchObject({ userId: "new", role: "editor", member: false });
		expect(people).toHaveLength(4);
	});

	it("leaves guests out", () => {
		expect(sessionPeople([], activeUsers(null, [person("g", { guest: true })]))).toEqual([]);
	});
});
