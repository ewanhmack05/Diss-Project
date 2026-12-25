import { useState } from "react";
import { usePresenceContext } from "../../context/PresenceContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useEmitEvent } from "../../context/EventContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { newId } from "../../newId";
import { useSentThings } from "../messages/useSentThings";
import Person from "../presence/Person";
import { describeUser, whyCantInvite, type ListedUser } from "./presence";
import Icon from "../../icons/Icon";
import arrowRightSvg from "../../icons/arrow-right.svg?raw";
import messagesSvg from "../../icons/messages.svg?raw";
import "./Users.css";

const STATUS_TEXT = {
	off: "Collaboration is off.",
	connecting: "Connecting…",
	offline: "Can't reach the hub - retrying.",
} as const;

// Everyone with an account in Keycloak - who's online now, with what they're
// doing, then everyone else. The host can invite any of them, which opens your
// conversation with them and sends the session's invite there. It waits in their
// messages, so they can be offline, and nothing pops up on them.
function UsersList() {
	const { status, users, onlineCount, everyoneLoaded } = usePresenceContext();
	const { session } = useCollectionContext();
	const { source, moveToSlide } = useImageViewerContext();
	const emit = useEmitEvent();
	const { status: messaging, messageUser, send } = useMessagingContext();
	const { inviteFor } = useSentThings();
	const [sending, setSending] = useState<string | null>(null);
	// Who's been asked into which session, so the button says so.
	const [asked, setAsked] = useState<{ sessionId: string | null; userIds: string[] }>({ sessionId: null, userIds: [] });

	const live = session && !session.ended ? session : null;
	const me = {
		slideId: source.slideId,
		sessionId: live?.collectionId ?? null,
		hosting: live?.myRole === "owner",
	};
	const askedHere = asked.sessionId === me.sessionId ? asked.userIds : [];
	const online = users.filter((u) => u.online);
	const offline = users.filter((u) => !u.online);

	// Not through the box you write in, so nothing half written goes with it.
	const invite = async (person: ListedUser) => {
		setSending(person.userId);
		messageUser(person.userId);
		try {
			await send({ kind: "direct", userId: person.userId }, { id: newId(), body: "", attachment: await inviteFor() });
			setAsked({ sessionId: me.sessionId, userIds: [...askedHere, person.userId] });
			emit("user:invited", { userId: person.userId });
		} catch {
			emit("user:invite-error", { userId: person.userId });
		} finally {
			setSending(null);
		}
	};

	const row = (person: ListedUser) => {
		const why = whyCantInvite(person.online, me);
		const joined = !!me.sessionId && person.online?.sessionId === me.sessionId;
		const wasAsked = askedHere.includes(person.userId);
		const theirSlide = person.online?.slideId;
		const elsewhere = !!theirSlide && theirSlide !== source.slideId;
		return (
			<Person
				key={person.userId}
				place="users"
				userId={joined ? person.userId : undefined}
				name={person.displayName || person.userId}
				className="pn-row us-person"
				title={person.userId}
			>
				<span className={`us-dot${person.online ? " here" : ""}`} role="img" aria-label={person.online ? "Online" : "Offline"} />
				<span className="us-about">
					<span className={`us-name${person.online ? "" : " away"}`}>{person.displayName || person.userId}</span>
					<span className="pn-meta us-where">{describeUser(person.online, me)}</span>
				</span>
				{elsewhere && (
					<button
						type="button"
						className="pn-ib"
						title="Go there"
						aria-label={`Open slide ${theirSlide}, where ${person.displayName} is`}
						onClick={() => void moveToSlide(theirSlide!)}
					>
						<Icon svg={arrowRightSvg} size={14} />
					</button>
				)}
				{messaging !== "off" && (
					<button
						type="button"
						className="pn-ib"
						title="Message"
						aria-label={`Message ${person.displayName}`}
						onClick={() => messageUser(person.userId)}
					>
						<Icon svg={messagesSvg} size={16} />
					</button>
				)}
				{me.hosting && messaging !== "off" && (
					<button
						type="button"
						className="pn-btn us-invite"
						disabled={!!why || sending === person.userId}
						title={why ?? undefined}
						aria-label={`Invite ${person.displayName} to your session`}
						onClick={() => invite(person)}
					>
						{sending === person.userId ? "Sending…" : joined ? "Joined" : wasAsked ? "Ask again" : "Invite"}
					</button>
				)}
			</Person>
		);
	};

	return (
		<>
			<section className="pn-sec">
				<h3 className="pn-sec-h">
					Online now <span className="pn-count">{onlineCount}</span>
				</h3>
				{status !== "connected" && <p className="pn-note">{STATUS_TEXT[status]}</p>}
				{status === "connected" && online.length === 0 && <p className="pn-meta">Nobody else is online.</p>}
				{status === "connected" && !everyoneLoaded && <p className="pn-note warn">Couldn't load everyone - showing who's online.</p>}
				{online.length > 0 && <ul className="us-people">{online.map(row)}</ul>}
			</section>

			{offline.length > 0 && (
				<section className="pn-sec">
					<h3 className="pn-sec-h">
						Offline <span className="pn-count">{offline.length}</span>
					</h3>
					<ul className="us-people">{offline.map(row)}</ul>
				</section>
			)}
			{users.length > 0 && me.hosting && messaging !== "off" && (
				<p className="pn-meta us-foot-note">Invite messages them the session link (edit, 24 hours, if there isn't one).</p>
			)}
		</>
	);
}

export default UsersList;
