import { useState, type ReactNode } from "react";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { pointerProps, useViewportsContext } from "../../context/ViewportsContext";
import { useCollectionContext, type Collection, type CollectionRole } from "../../context/CollectionContext";
import { useAuthContext } from "../../context/AuthContext";
import { useEmitEvent } from "../../context/EventContext";
import { TOOL_NAMES, useToolbarContext, type ToolId } from "../../context/ToolbarContext";
import CountInvites from "../cell-count/CountInvites";
import { InviteLink, InviteSettings } from "./SessionInvite";
import { useCopy, useSessionInvite, type SessionInviteState } from "./useSessionInvite";
import UsersList from "../users/UsersList";
import JoinWithCode from "../users/JoinWithCode";
import { usePresenceContext } from "../../context/PresenceContext";
import { useComparisonContext } from "../../context/ComparisonContext";
import { useSharedCountContext } from "../../context/SharedCountContext";
import { formatLongDate } from "../saved/savedDates";
import type { NavigationMode } from "./realtime";
import { LEAST_MAX_EDITORS, MOST_MAX_EDITORS, readMaxEditors, sessionSize } from "./sessionSize";
import { EDIT_POLICY_CHOICES, type EditPolicy } from "./editPolicy";
import { useEndSession } from "./useEndSession";
import { defaultSessionName } from "../collections/shared-collection/sessions";
import { activeUsers, splitActive, type ActiveKind, type ActiveUser } from "./activeUsers";
import { useSliceContext } from "../../context/SliceContext";
import InfoNote from "../info/InfoNote";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import { PanelActions, PanelLead, usePanelLayout } from "../panel/PanelContext";
import "./RealTimePanel.css";
import Icon from "../../icons/Icon";
import pencilSvg from "../../icons/pencil.svg?raw";

const ROLE_TEXT: Record<CollectionRole, string> = {
	owner: "Host",
	editor: "Can edit",
	viewer: "Can view",
};

const CONNECTION_TEXT = {
	off: "Collaboration is off",
	alone: "",
	connecting: "Connecting…",
	connected: "Live",
	reconnecting: "Reconnecting…",
	offline: "Offline",
} as const;

// Tells everyone else in the session to fetch it again - after a role
// change, someone being taken out, or the session ending.
function useTellEveryone() {
	const { sendOp } = useRealtimeContext();
	const { session } = useCollectionContext();
	return () => {
		if (session) sendOp({ kind: "update", entity: "collection", id: session.collectionId });
	};
}

// A view's scrolling part, then its main action pinned under it.
function ViewBody({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
	return (
		<>
			<div className="rt-body">{children}</div>
			{foot && <div className="pn-foot">{foot}</div>}
		</>
	);
}

function Dot({ here, label }: { here: boolean; label: string }) {
	return <span className={`rt-dot${here ? " here" : ""}`} role="img" aria-label={label} />;
}

function PeopleList({ session, controls }: { session: Collection; controls: boolean }) {
	const { me, others } = useRealtimeContext();
	const { setMemberRole, removeMember } = useCollectionContext();
	const { user } = useAuthContext();
	const { pointedAt, pointAt } = useViewportsContext();
	const { deactivated } = usePresenceContext();
	const emit = useEmitEvent();
	const tellEveryone = useTellEveryone();
	const online = new Set([me?.userId, ...others.map((p) => p.userId)]);
	const size = sessionSize(session.members, session.maxEditors);

	const change = (action: Promise<void>) => action.then(tellEveryone).catch(() => emit("session:error"));

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				Members <span className="pn-count">{session.members.length}</span> · {size.large ? "large" : "small"}
			</h3>
			<p className="pn-meta rt-gap">
				{size.editors} of {size.maxEditors} editing{size.full && " · new joiners view only"}
			</p>
			<ul className="rt-people">
				{session.members.map((member) => {
					const here = online.has(member.userId);
					// Only someone else who's here has a viewport on the map to show.
					const pointable = here && member.userId !== user.id;
					const name = member.displayName || member.userId;
					return (
						<li
							key={member.userId}
							className={`pn-row rt-person${pointedAt === member.userId && pointable ? " sel" : ""}`}
							title={pointable ? `Show where ${name} is looking` : member.userId}
							{...(pointable ? pointerProps(member.userId, pointAt) : {})}
						>
							<Dot here={here} label={here ? "Here now" : "Away"} />
							<span className="rt-name">
								<span className={`rt-name-text${here ? "" : " away"}`}>
									{name}
									{member.userId === user.id && " (you)"}
								</span>
								{deactivated.has(member.userId) ? <span className="pn-meta">Deactivated</span> : !here && <span className="pn-meta">Away</span>}
							</span>
							{controls && member.role !== "owner" ? (
								<>
									<select
										className="pn-field rt-role"
										aria-label={`What ${name} can do`}
										value={member.role}
										onChange={(e) => change(setMemberRole(member.userId, e.target.value as CollectionRole))}
									>
										<option value="editor">Can edit</option>
										<option value="viewer">Can view</option>
									</select>
									<MoreMenu
										label={`More for ${name}`}
										items={[{ label: "Take out of the session", danger: true, onSelect: () => change(removeMember(member.userId)) }]}
									/>
								</>
							) : (
								<span className="pn-meta">{ROLE_TEXT[member.role]}</span>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

const ACTIVE_TEXT: Record<ActiveKind, string> = {
	host: "Host",
	editor: "Can edit",
	viewer: "Can view",
	guest: "Guest",
};

// Everyone in the session right now, from the hub - members who are
// connected, and guests, who aren't members so aren't in PeopleList. Hover
// someone to pick out where they're looking. The host can ask a guest to
// make an account, to be let edit.
function ActiveUsers({ controls }: { controls: boolean }) {
	const { me, others, status, askToEdit } = useRealtimeContext();
	const { pointedAt, pointAt } = useViewportsContext();
	const { volume } = useSliceContext();
	const emit = useEmitEvent();
	const [asked, setAsked] = useState<Set<string>>(() => new Set());
	const users = activeUsers(me, others);
	// Still connecting, or the hub's away.
	if (users.length === 0) return <p className="pn-empty">Nobody here yet.</p>;
	const { signedIn, guests } = splitActive(users);

	const ask = (user: ActiveUser) =>
		Promise.all(user.connectionIds.map(askToEdit))
			.then(() => {
				setAsked((current) => new Set(current).add(user.userId));
				emit("request:sent");
			})
			.catch(() => emit("request:error"));

	const row = (user: ActiveUser) => {
		const where = [volume && user.slice !== null ? `Slice ${user.slice + 1}` : "", volume && user.threeD ? "In 3D" : ""].filter(Boolean).join(" · ");
		return (
			<li
				key={user.userId}
				className={`pn-row rt-person${pointedAt === user.userId && !user.me ? " sel" : ""}`}
				title={user.me ? undefined : `Show where ${user.name} is looking`}
				{...(user.me ? {} : pointerProps(user.userId, pointAt))}
			>
				<span className="rt-colour" style={{ background: user.colour }} aria-hidden="true" />
				<span className="rt-name">
					<span className="rt-name-text">
						{user.name}
						{user.me && " (you)"}
					</span>
					{where && <span className="pn-meta">{where}</span>}
				</span>
				{user.kind !== "guest" ? (
					<span className="pn-meta">{ACTIVE_TEXT[user.kind]}</span>
				) : (
					controls && (
						<button
							type="button"
							className="pn-btn rt-small"
							disabled={status !== "connected" || asked.has(user.userId)}
							aria-label={`Ask ${user.name} to make an account so they can edit`}
							onClick={() => ask(user)}
						>
							{asked.has(user.userId) ? "Asked" : "Ask to edit"}
						</button>
					)
				)}
			</li>
		);
	};

	return (
		<>
			<section className="pn-sec">
				<h3 className="pn-sec-h">
					Signed in <span className="pn-count">{signedIn.length}</span>
				</h3>
				{signedIn.length > 0 ? <ul className="rt-people">{signedIn.map(row)}</ul> : <p className="pn-meta">Nobody with an account.</p>}
			</section>
			<section className="pn-sec">
				<h3 className="pn-sec-h">
					Guests <span className="pn-count">{guests.length}</span>
					<InfoNote label="About guests">
						<p>Joined by link without an account. View only, and their names go when they leave.</p>
					</InfoNote>
				</h3>
				{guests.length > 0 ? <ul className="rt-people">{guests.map(row)}</ul> : <p className="pn-meta">No guests.</p>}
			</section>
		</>
	);
}

// Comparison and shared count invites and progress - these only happen in a session.
function CountActivity() {
	const { comparison, myCounter } = useComparisonContext();
	const handedIn = comparison?.counters.filter((c) => c.state === "submitted").length ?? 0;
	const { sharedCount, myContributor } = useSharedCountContext();
	const sharedJoined = sharedCount?.contributors.filter((c) => c.state === "joined").length ?? 0;
	const comparisonLine = comparison && myCounter?.state !== "invited";
	const sharedLine = sharedCount && myContributor?.state !== "invited";

	return (
		<>
			<CountInvites />
			{(comparisonLine || sharedLine) && (
				<section className="pn-sec">
					<h3 className="pn-sec-h">Counts</h3>
					{comparisonLine && (
						<p className="pn-note">
							{comparison.revealed ? "Comparison finished" : `Comparison: ${handedIn} of ${comparison.counters.length} handed in`}
						</p>
					)}
					{sharedLine && <p className="pn-note">{`Shared: ${sharedCount.dots.length} cells, ${sharedJoined} counting`}</p>}
				</section>
			)}
		</>
	);
}

// Typed, so it can be empty part way through changing it.
function StartOptions({
	maxText,
	setMaxText,
	policy,
	setPolicy,
}: {
	maxText: string;
	setMaxText: (text: string) => void;
	policy: EditPolicy;
	setPolicy: (policy: EditPolicy) => void;
}) {
	const chosenMax = readMaxEditors(maxText);
	return (
		<div className="rt-stack">
			<div className="rt-line">
				<span className="rt-grow rt-label">
					Editors through the link
					<InfoNote label="About editors through the link">
						<p>First {chosenMax ?? "few"} through an edit link can edit, you included. You can let others edit later.</p>
					</InfoNote>
				</span>
				<input
					type="number"
					className="pn-field rt-num"
					aria-label="Editors through the link"
					inputMode="numeric"
					min={LEAST_MAX_EDITORS}
					max={MOST_MAX_EDITORS}
					step={1}
					value={maxText}
					aria-invalid={chosenMax === null}
					aria-describedby={chosenMax === null ? "max-editors-note" : undefined}
					onChange={(e) => setMaxText(e.target.value)}
				/>
			</div>
			{chosenMax === null && <p id="max-editors-note" className="pn-note warn">{`${LEAST_MAX_EDITORS} to ${MOST_MAX_EDITORS}.`}</p>}
			<span className="rt-label">
				When two people change the same thing
				<InfoNote label="About when two people change the same thing">
					<PolicyChoices />
				</InfoNote>
			</span>
			<div className="pn-seg" role="group" aria-label="When two people change the same thing">
				{EDIT_POLICY_CHOICES.map((choice) => (
					<button key={choice.policy} type="button" aria-pressed={policy === choice.policy} onClick={() => setPolicy(choice.policy)}>
						{choice.label}
					</button>
				))}
			</div>
		</div>
	);
}

interface AloneProps {
	compact: boolean;
	optionsOpen: boolean;
	joinOpen: boolean;
	sessions: number;
	mine: Collection | undefined;
	openCollections: () => void;
}

function WorkingAlone({ compact, optionsOpen, joinOpen, sessions, mine, openCollections }: AloneProps) {
	const { startSession, open, defaultMaxEditors, defaultEditPolicy } = useCollectionContext();
	const { user } = useAuthContext();
	const emit = useEmitEvent();
	const [starting, setStarting] = useState(false);
	const [maxText, setMaxText] = useState(() => String(defaultMaxEditors));
	const chosenMax = readMaxEditors(maxText);
	const [policy, setPolicy] = useState(defaultEditPolicy);
	// Compact, the options fold to a line until asked for from the menu -
	// but not while they need fixing.
	const folded = compact && !optionsOpen && chosenMax !== null;

	const start = () => {
		if (chosenMax === null) return;
		setStarting(true);
		startSession(defaultSessionName(user.name), chosenMax, policy)
			.catch(() => emit("session:error"))
			.finally(() => setStarting(false));
	};

	const foot = mine ? (
		<button type="button" className="pn-btn pn-btn-primary rt-grow" onClick={() => open(mine.collectionId)}>
			Reopen your session
		</button>
	) : (
		<button type="button" className="pn-btn pn-btn-primary rt-grow" disabled={starting || chosenMax === null} onClick={start}>
			{starting ? "Starting…" : "Start a session"}
		</button>
	);

	return (
		<ViewBody foot={foot}>
			<section className="pn-sec">
				<h3 className="pn-sec-h">Work together</h3>
				{mine ? (
					<p className="pn-note rt-wrap">
						<span>
							You already host <strong>{mine.collectionName}</strong> on this slide.
						</span>
					</p>
				) : folded ? (
					<p className="pn-note">
						Up to {chosenMax} editors · {EDIT_POLICY_CHOICES.find((c) => c.policy === policy)?.label}
					</p>
				) : (
					<StartOptions maxText={maxText} setMaxText={setMaxText} policy={policy} setPolicy={setPolicy} />
				)}
			</section>

			{/* Rejoining one, or looking back at one that's ended, is in Collections. */}
			{sessions > 0 && !compact && (
				<section className="pn-sec">
					<p className="pn-note rt-gap">You're in {sessions === 1 ? "1 session" : `${sessions} sessions`} on this slide.</p>
					<button type="button" className="pn-btn rt-wide" onClick={openCollections}>
						Open Collections
					</button>
				</section>
			)}
			{(!compact || joinOpen) && <JoinWithCode />}
		</ViewBody>
	);
}

// Mounted fresh each time, so it starts from the name as it is now - the
// header menu starts it too.
function RenameField({ session, onDone }: { session: Collection; onDone: () => void }) {
	const { renameSession } = useCollectionContext();
	const emit = useEmitEvent();
	const tellEveryone = useTellEveryone();
	const [name, setName] = useState(session.collectionName);

	const save = () => {
		onDone();
		const trimmed = name.trim();
		if (!trimmed || trimmed === session.collectionName) return;
		renameSession(trimmed)
			.then(tellEveryone)
			.catch(() => emit("session:error"));
	};

	return (
		<input
			className="pn-field rt-title-input"
			aria-label="Session name"
			value={name}
			maxLength={64}
			autoFocus
			onChange={(e) => setName(e.target.value)}
			onBlur={save}
			onKeyDown={(e) => {
				if (e.key === "Enter") save();
				if (e.key === "Escape") onDone();
			}}
		/>
	);
}

function SessionTitle({
	session,
	editable,
	renaming = false,
	setRenaming,
}: {
	session: Collection;
	editable: boolean;
	renaming?: boolean;
	setRenaming?: (on: boolean) => void;
}) {
	if (editable && renaming && setRenaming) return <RenameField session={session} onDone={() => setRenaming(false)} />;

	return (
		<div className="rt-line">
			<h2 className="rt-title">{session.collectionName}</h2>
			{editable && setRenaming && (
				<button type="button" className="pn-ib" aria-label="Rename session" onClick={() => setRenaming(true)}>
					<Icon svg={pencilSvg} size={14} />
				</button>
			)}
		</div>
	);
}

function LiveLine({ text }: { text: string }) {
	const { status } = useRealtimeContext();
	const live = status === "connected";
	return (
		<p className="pn-note">
			<Dot here={live} label={live ? "Connected" : "Not connected"} />
			{live ? text : CONNECTION_TEXT[status]}
		</p>
	);
}

const NAVIGATION_OPTIONS: { mode: NavigationMode; label: string; about: string }[] = [
	{ mode: "free", label: "Free", about: "Everyone moves on their own." },
	{ mode: "follow", label: "Follow me", about: "They see your view, but can wander off." },
	{ mode: "present", label: "Present", about: "They see your view and can't move. Panels you open, open for them." },
];

function NavigationControls() {
	const { status, navigation, setNavigation } = useRealtimeContext();
	const emit = useEmitEvent();
	const live = status === "connected";

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				Navigation
				<InfoNote label="About navigation">
					<dl>
						{NAVIGATION_OPTIONS.map((option) => (
							<div key={option.mode}>
								<dt>{option.label}</dt>
								<dd>{option.about}</dd>
							</div>
						))}
					</dl>
				</InfoNote>
			</h3>
			<div className="pn-seg" role="group" aria-label="Navigation">
				{NAVIGATION_OPTIONS.map((option) => (
					<button
						key={option.mode}
						type="button"
						aria-pressed={navigation === option.mode}
						disabled={!live}
						onClick={() => setNavigation(option.mode).catch(() => emit("session:error"))}
					>
						{option.label}
					</button>
				))}
			</div>
		</section>
	);
}

// Panels the host can ask people to open - not the RealTime one.
const ASKABLE_PANELS: ToolId[] = ["annotations", "cellcount", "rotate", "ruler", "adjustments"];

// The host asking everyone, or one person, to look where they are or open a
// panel. It's only asked - it comes up for them to say yes or no to.
function AskPeople() {
	const { status, others, askToLook, askToOpen } = useRealtimeContext();
	const emit = useEmitEvent();
	const [to, setTo] = useState("");
	if (others.length === 0) return null;

	const live = status === "connected";
	// Gone since it was picked - back to everyone.
	const target = others.some((p) => p.connectionId === to) ? [to] : null;
	const send = (ask: Promise<void>) => ask.then(() => emit("request:sent")).catch(() => emit("request:error"));

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">Ask people to…</h3>
			<div className="rt-stack">
				<label className="rt-line">
					<span className="rt-label">Who</span>
					<select className="pn-field rt-grow" value={target ? to : ""} onChange={(e) => setTo(e.target.value)}>
						<option value="">Everyone</option>
						{others.map((p) => (
							<option key={p.connectionId} value={p.connectionId}>
								{p.displayName}
							</option>
						))}
					</select>
				</label>
				<div className="rt-line">
					<button type="button" className="pn-btn" disabled={!live} onClick={() => send(askToLook(target))}>
						Look here
					</button>
					<select
						className="pn-field rt-grow"
						aria-label="Open a tab"
						value=""
						disabled={!live}
						onChange={(e) => {
							if (e.target.value) send(askToOpen(target, e.target.value));
						}}
					>
						<option value="">Open a tab…</option>
						{ASKABLE_PANELS.map((panel) => (
							<option key={panel} value={panel}>
								{TOOL_NAMES[panel]}
							</option>
						))}
					</select>
				</div>
			</div>
		</section>
	);
}

// Both edit policies, for the (i) beside the choice.
function PolicyChoices() {
	return (
		<>
			<dl>
				{EDIT_POLICY_CHOICES.map((choice) => (
					<div key={choice.policy}>
						<dt>{choice.label}</dt>
						<dd>{choice.note}</dd>
					</div>
				))}
			</dl>
			<p>Labels and notes are typed together either way. Fixed once the session starts.</p>
		</>
	);
}

// The host's, while the session's live: the link's settings, and what was
// fixed when it started.
function SessionSettings({ session, inv }: { session: Collection; inv: SessionInviteState }) {
	const policy = EDIT_POLICY_CHOICES.find((c) => c.policy === session.editPolicy);
	return (
		<ViewBody>
			<InviteSettings inv={inv} />
			<section className="pn-sec">
				<h3 className="pn-sec-h">Session</h3>
				<div className="rt-stack">
					<div className="rt-line">
						<span className="rt-grow rt-label">
							Editors through the link
							<InfoNote label="About editors through the link">
								<p>First {session.maxEditors} through an edit link can edit, you included. You can let others edit from Active.</p>
							</InfoNote>
						</span>
						<span className="pn-num">{session.maxEditors}</span>
					</div>
					<div className="rt-line">
						<span className="rt-grow rt-label">
							When two people change the same thing
							<InfoNote label="About when two people change the same thing">
								<PolicyChoices />
							</InfoNote>
						</span>
						<span>{policy?.label}</span>
					</div>
					<p className="pn-meta">Fixed once started.</p>
				</div>
			</section>
		</ViewBody>
	);
}

// Everyone in the session: asking people to do something (the host), who's
// here right now, and every member with what they can do.
function ActiveTab({ session }: { session: Collection | null }) {
	const host = session?.myRole === "owner";
	return (
		<ViewBody>
			{host && <AskPeople />}
			<ActiveUsers controls={host} />
			{session && <PeopleList session={session} controls={host} />}
		</ViewBody>
	);
}

// What the host has everyone doing, for people who joined.
function NavigationNote() {
	const { navigation } = useRealtimeContext();
	if (navigation === "free") return null;
	return (
		<section className="pn-sec">
			<p className="pn-note">{navigation === "present" ? "The host is presenting." : "Following the host - move the map to look round alone."}</p>
		</section>
	);
}

// Asking before ending, and whether ending it deletes it as nothing's in it
// (null while asking). Kept by the panel so the header menu can start it.
function useEndFlow(session: Collection | null) {
	const { endSession } = useCollectionContext();
	const emit = useEmitEvent();
	const tellEveryone = useTellEveryone();
	const { wouldDrop, dropIfEmpty } = useEndSession();
	const [confirming, setConfirming] = useState(false);
	const [drops, setDrops] = useState<boolean | null>(null);

	const ask = () => {
		if (!session) return;
		setConfirming(true);
		setDrops(null);
		wouldDrop(session.collectionId)
			.then(setDrops)
			.catch(() => setDrops(false));
	};

	// Tell the room before the list loads again - once it shows as ended, the
	// room closes.
	const end = () => {
		if (!session) return;
		setConfirming(false);
		endSession()
			.then(() => {
				tellEveryone();
				return dropIfEmpty(session.collectionId);
			})
			.catch(() => emit("session:error"));
	};

	return { confirming, drops, ask, end, cancel: () => setConfirming(false) };
}

type EndFlow = ReturnType<typeof useEndFlow>;

interface HostingProps {
	session: Collection;
	inv: SessionInviteState;
	compact: boolean;
	ending: EndFlow;
	renaming: boolean;
	setRenaming: (on: boolean) => void;
	openSettings: () => void;
}

// The host's quick controls - the link and navigation. Who the link lets
// in and the session's rules are in Settings, people in Active, ending it
// in the header menu.
function Hosting({ session, inv, compact, ending, renaming, setRenaming, openSettings }: HostingProps) {
	return (
		<ViewBody>
			{ending.confirming && (
				<section className="pn-sec">
					<div className="rt-confirm">
						<p className="pn-note rt-wrap">
							{ending.drops ? "End it? It's empty, so it won't be kept." : "End it for everyone? The link stops working and it becomes read-only."}
						</p>
						<div className="rt-line">
							<button type="button" className="pn-btn rt-grow" onClick={ending.cancel}>
								Keep going
							</button>
							<button type="button" className="pn-btn rt-danger rt-grow" onClick={ending.end}>
								End session
							</button>
						</div>
					</div>
				</section>
			)}
			<section className="pn-sec">
				<SessionTitle session={session} editable renaming={renaming} setRenaming={setRenaming} />
				<LiveLine text={`Live · you're hosting · slide ${session.slideId}`} />
			</section>
			<InviteLink inv={inv} compact={compact} onChange={openSettings} />
			<CountActivity />
			<NavigationControls />
		</ViewBody>
	);
}

function Joined({ session }: { session: Collection }) {
	const { leaveSession } = useCollectionContext();
	const { user, signIn } = useAuthContext();
	const host = session.members.find((m) => m.role === "owner");
	const foot = (
		<>
			<button type="button" className="pn-btn rt-grow" onClick={leaveSession}>
				Leave session
			</button>
			{user.guest && (
				<button type="button" className="pn-btn pn-btn-primary rt-grow" onClick={() => signIn(true)}>
					Make an account
				</button>
			)}
		</>
	);

	return (
		<ViewBody foot={foot}>
			<section className="pn-sec">
				<SessionTitle session={session} editable={false} />
				<LiveLine text={`Live · hosted by ${host?.displayName ?? "someone"}`} />
				<span className="rt-badge">{user.guest ? "Guest · view only" : session.myRole === "viewer" ? "You can view" : "You can edit"}</span>
			</section>
			{user.guest && (
				<section className="pn-sec">
					<p className="pn-note rt-wrap">Make an account to edit - you'll come back here. Then ask {host?.displayName ?? "the host"} to let you.</p>
				</section>
			)}
			<NavigationNote />
			<CountActivity />
		</ViewBody>
	);
}

function Ended({ session }: { session: Collection }) {
	const { leaveSession } = useCollectionContext();
	const { user } = useAuthContext();
	const foot = (
		<button type="button" className="pn-btn rt-grow" onClick={leaveSession}>
			{user.guest ? "Leave" : "Back to working on my own"}
		</button>
	);
	return (
		<ViewBody foot={foot}>
			<section className="pn-sec">
				<SessionTitle session={session} editable={false} />
				<p className="pn-note">Ended {session.ended ? formatLongDate(session.ended) : ""} · read-only</p>
			</section>
			<PeopleList session={session} controls={false} />
		</ViewBody>
	);
}

// A session opened to look at because nobody was in it - read-only, with
// no room. The host can open it up again; anyone else can go back in once
// someone is.
function Dormant({ session }: { session: Collection }) {
	const { leaveSession, reopen } = useCollectionContext();
	const { busySessions } = usePresenceContext();
	const someoneIn = busySessions?.has(session.collectionId) ?? false;
	const isHost = session.myRole === "owner";
	const host = session.members.find((m) => m.role === "owner");
	const foot = (
		<>
			<button type="button" className="pn-btn rt-grow" onClick={leaveSession}>
				Back to working on my own
			</button>
			{(someoneIn || isHost) && (
				<button type="button" className="pn-btn pn-btn-primary rt-grow" onClick={reopen}>
					{someoneIn ? "Rejoin" : "Reopen session"}
				</button>
			)}
		</>
	);
	return (
		<ViewBody foot={foot}>
			<section className="pn-sec">
				<SessionTitle session={session} editable={false} />
				<p className="pn-note">{someoneIn ? "Someone's in it now" : "Nobody's in it · read-only"}</p>
				{!someoneIn && (
					<p className="pn-meta rt-wrap">{isHost ? "Reopen it to work in it." : `Read-only until ${host?.displayName ?? "the host"} reopens it.`}</p>
				)}
			</section>
			<PeopleList session={session} controls={false} />
		</ViewBody>
	);
}

// The host deleted the session a guest was in - there's nothing else here for them.
function GuestSessionGone() {
	const { signOut } = useAuthContext();
	const foot = (
		<button type="button" className="pn-btn rt-grow" onClick={signOut}>
			Leave
		</button>
	);
	return (
		<ViewBody foot={foot}>
			<p className="pn-empty">This session's gone.</p>
		</ViewBody>
	);
}

type RealTimeTab = "session" | "active" | "users" | "settings";

const TAB_NAMES: Record<RealTimeTab, string> = { session: "Session", active: "Active", users: "Users", settings: "Settings" };

// Session: working alone, hosting a session, in someone else's, or looking
// back at one that's ended. Active: who's in the session right now, guests
// included - only while you're in one. Users: everyone with an account,
// online first. Settings: the host's link and the session's rules, only
// while it's live. The tab is kept here rather than in the toolbar's
// context - it's your own, so Present doesn't follow the host's.
// Tall shows one view at a time; wide-full all side by side; wide-compact
// Session and one other.
function RealTimePanel() {
	const { status, session, dormant, roomId, collections } = useCollectionContext();
	const { onlineCount } = usePresenceContext();
	const { me, others } = useRealtimeContext();
	const { user } = useAuthContext();
	const { activeTools, toggleTool } = useToolbarContext();
	const layout = usePanelLayout();
	const copy = useCopy();
	const [picked, setPicked] = useState<RealTimeTab>("session");
	const [renaming, setRenaming] = useState(false);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const [joinOpen, setJoinOpen] = useState(false);
	const inSession = !!roomId;
	const activeCount = inSession ? activeUsers(me, others).length : 0;
	const hosting = inSession && !!session && session.myRole === "owner" && !session.ended && !dormant;
	const inv = useSessionInvite(hosting);
	const ending = useEndFlow(hosting ? session : null);
	const tallCompact = layout === "tall-compact";
	const wideCompact = layout === "wide-compact";

	// Users is everyone with an account - nothing a guest can use.
	const tabs: RealTimeTab[] = [
		"session",
		...(inSession ? (["active"] as const) : []),
		...(user.guest ? [] : (["users"] as const)),
		...(hosting ? (["settings"] as const) : []),
	];
	// Out of the session with Active picked - back to Session, and Active
	// again if they go back in.
	const tab = tabs.includes(picked) ? picked : "session";
	const other = tab !== "session" ? tab : (tabs[1] ?? null);
	const shown = layout === "wide-full" ? tabs : wideCompact ? tabs.filter((t) => t === "session" || t === other) : [tab];
	const segTabs = wideCompact ? tabs.filter((t) => t !== "session") : tabs;
	const pressed = wideCompact ? other : tab;

	const sessions = collections.filter((c) => c.kind === "session").length;
	// One per slide - the newest you host that hasn't ended. The list is newest first.
	const mine = collections.find((c) => c.kind === "session" && !c.ended && c.ownerId === user.id);
	const alone = status === "ready" && !session && !user.guest;
	const openCollections = () => {
		if (!activeTools.includes("collections")) toggleTool("collections");
	};

	const counts: Partial<Record<RealTimeTab, number>> = { active: activeCount, users: onlineCount };
	const heading = (option: RealTimeTab) =>
		option === "users" ? `Users · ${onlineCount} online` : option === "active" ? `Active · ${activeCount}` : TAB_NAMES[option];

	const menu: MenuItem[] = [];
	if (alone && tallCompact) {
		if (!mine) menu.push({ label: optionsOpen ? "Hide session options" : "Session options", onSelect: () => setOptionsOpen((on) => !on) });
		menu.push({ label: joinOpen ? "Hide join with a code" : "Join with a code", onSelect: () => setJoinOpen((on) => !on) });
		if (sessions > 0) menu.push({ label: "Open Collections", onSelect: openCollections });
	}
	if (hosting && session) {
		menu.push({
			label: "Rename session",
			onSelect: () => {
				setPicked("session");
				setRenaming(true);
			},
		});
		if (tallCompact && inv.invite) {
			const code = inv.invite.code;
			// shortcut: with the clipboard blocked (plain http) there's no field to select, so nothing's copied - the code field shows again off compact.
			menu.push(
				{ label: "Copy invite code", onSelect: () => copy(code, null, "session:code-copied") },
				{ label: "Change who the link lets in", onSelect: () => setPicked("settings") },
			);
		}
		if (tallCompact) menu.push({ label: inv.invite ? "Make a new link" : "Make a link", disabled: inv.busy, onSelect: inv.make });
		if (inv.invite) menu.push({ label: "Stop this link", danger: true, onSelect: inv.stop });
		menu.push({
			label: "End session",
			danger: true,
			onSelect: () => {
				setPicked("session");
				ending.ask();
			},
		});
	}

	const view = (option: RealTimeTab) => {
		if (option === "users")
			return (
				<ViewBody>
					<UsersList />
				</ViewBody>
			);
		if (option === "active") return <ActiveTab session={session} />;
		if (option === "settings" && session) return <SessionSettings session={session} inv={inv} />;
		if (status !== "ready") return <p className="pn-empty">Loading…</p>;
		if (!session && user.guest) return <GuestSessionGone />;
		if (!session)
			return (
				<WorkingAlone
					compact={tallCompact}
					optionsOpen={optionsOpen}
					joinOpen={joinOpen}
					sessions={sessions}
					mine={mine}
					openCollections={openCollections}
				/>
			);
		if (session.ended) return <Ended session={session} />;
		if (dormant) return <Dormant session={session} />;
		if (session.myRole === "owner")
			return (
				<Hosting
					session={session}
					inv={inv}
					compact={tallCompact}
					ending={ending}
					renaming={renaming}
					setRenaming={setRenaming}
					openSettings={() => setPicked("settings")}
				/>
			);
		return <Joined session={session} />;
	};

	const seg = layout !== "wide-full" && segTabs.length > 1 && (
		<div className="pn-seg rt-tabs" role="group" aria-label="Collaboration">
			{segTabs.map((option) => (
				<button key={option} type="button" aria-pressed={pressed === option} onClick={() => setPicked(option)}>
					{TAB_NAMES[option]}
					{!!counts[option] && <span className="pn-count">{counts[option]}</span>}
				</button>
			))}
		</div>
	);

	return (
		<div className="rt-panel">
			{activeCount > 0 && (
				<PanelLead>
					<span className="pn-count" title="Here now">
						{activeCount}
					</span>
				</PanelLead>
			)}
			<PanelActions>
				{wideCompact && seg}
				{menu.length > 0 && <MoreMenu label="More" items={menu} />}
			</PanelActions>
			{!wideCompact && seg}
			<div className="pn-cols rt-cols">
				{shown.map((option) => (
					<section key={option} className="pn-col rt-view" aria-label={TAB_NAMES[option]}>
						{layout === "wide-full" && <h3 className="pn-sec-h rt-col-h">{heading(option)}</h3>}
						{view(option)}
					</section>
				))}
			</div>
		</div>
	);
}

export default RealTimePanel;
