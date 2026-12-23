import type { CollectionMember, CollectionRole } from "../../context/CollectionContext";
import { inThreeD, type Participant } from "./realtime";

type ActiveKind = "host" | "editor" | "viewer" | "guest";

// Someone in the session's room right now - from the hub, so guests are in
// it too, unlike the session's members.
interface ActiveUser {
	userId: string;
	name: string;
	colour: string;
	kind: ActiveKind;
	me: boolean;
	// More than one if they've got it open in more than one tab.
	connectionIds: string[];
	// The slice they're on, on a volume - from the first of their tabs to say.
	slice: number | null;
	// Looking at the block in 3D, in any of their tabs.
	threeD: boolean;
}

const ORDER: Record<ActiveKind, number> = { host: 0, editor: 1, viewer: 2, guest: 3 };

function kindOf(participant: Participant): ActiveKind {
	if (participant.guest) return "guest";
	if (participant.host) return "host";
	return participant.canEdit ? "editor" : "viewer";
}

// One row per person, the host first, then editors, viewers and guests, by
// name. A person in two tabs is one row, with the most they can do in
// either - the other tab may not have caught up with a role change yet.
function activeUsers(me: Participant | null, others: Participant[]): ActiveUser[] {
	const byUser = new Map<string, ActiveUser>();
	for (const participant of me ? [me, ...others] : others) {
		const kind = kindOf(participant);
		const isMe = participant.userId === me?.userId;
		const seen = byUser.get(participant.userId);
		if (!seen) {
			byUser.set(participant.userId, {
				userId: participant.userId,
				name: participant.displayName,
				colour: participant.colour,
				kind,
				me: isMe,
				connectionIds: [participant.connectionId],
				slice: participant.viewport?.z ?? null,
				threeD: inThreeD(participant),
			});
			continue;
		}
		seen.connectionIds.push(participant.connectionId);
		seen.slice ??= participant.viewport?.z ?? null;
		seen.threeD ||= inThreeD(participant);
		if (ORDER[kind] < ORDER[seen.kind]) seen.kind = kind;
	}
	return [...byUser.values()].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

interface SessionPerson {
	userId: string;
	name: string;
	role: CollectionRole;
	// Them in the room, or null while they're away.
	active: ActiveUser | null;
	// Not yet for someone who's only just joined, until the list loads again.
	member: boolean;
}

const ROLE_OF: Record<Exclude<ActiveKind, "guest">, CollectionRole> = { host: "owner", editor: "editor", viewer: "viewer" };

// Everyone in a session once, whoever's here first - its members, in the
// order annotation-store has them (the host, then by role and name), and
// anyone in the room who isn't in that yet. Not guests.
function sessionPeople(members: readonly CollectionMember[], users: readonly ActiveUser[]): SessionPerson[] {
	const byId = new Map(users.map((user) => [user.userId, user]));
	const people = members.map((member): SessionPerson => ({
		userId: member.userId,
		name: member.displayName || member.userId,
		role: member.role,
		active: byId.get(member.userId) ?? null,
		member: true,
	}));
	const known = new Set(members.map((member) => member.userId));
	for (const user of users) {
		if (user.kind === "guest" || known.has(user.userId)) continue;
		people.push({ userId: user.userId, name: user.name, role: ROLE_OF[user.kind], active: user, member: false });
	}
	return [...people.filter((person) => person.active), ...people.filter((person) => !person.active)];
}

export { activeUsers, sessionPeople };
export type { ActiveUser, SessionPerson };
