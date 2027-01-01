import { useEffect, useState, type ReactNode } from "react";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { pointerProps, useViewportsContext } from "../../context/ViewportsContext";
import { useCollectionContext, type Collection, type CollectionRole } from "../../context/CollectionContext";
import { useAuthContext } from "../../context/AuthContext";
import { useEmitEvent } from "../../context/EventContext";
import { TOOL_NAMES, useToolbarContext } from "../../context/ToolbarContext";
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
import { useTellEveryone } from "./useTellEveryone";
import { countLineItems } from "./realtimeMenus";
import { defaultSessionName } from "../collections/shared-collection/sessions";
import { activeUsers, sessionPeople, type ActiveUser } from "./activeUsers";
import { useSliceContext } from "../../context/SliceContext";
import InfoNote from "../info/InfoNote";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import Person from "../presence/Person";
import { ASKABLE_PANELS } from "../presence/personMenu";
import { usePersonItems } from "../presence/usePersonItems";
import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { PanelActions, PanelLead, usePanelLayout } from "../panel/PanelContext";
import "./RealTimePanel.css";
import Icon from "../../icons/Icon";
import pencilSvg from "../../icons/pencil.svg?raw";
import eyeSvg from "../../icons/eye.svg?raw";
import { useReviewContext } from "../../context/ReviewContext";
import { EVERYONE, seenBy } from "../viewed-areas/review";
import { viewedTissuePercent } from "../viewed-areas/tissue";
import { censorText } from "../../textFilter";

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

// How much each person's viewed, for a host who can see it - null for
// everyone else, so nothing about it shows.
function useReview() {
	const { canReview, areas, failed, picked, pick, watch, tissue } = useReviewContext();
	const { volume } = useSliceContext();
	useEffect(() => (canReview ? watch() : undefined), [canReview, watch]);
	if (!canReview) return null;

	const viewed = (who: string): string => {
		if (!areas) return failed ? "" : "Loading…";
		const theirs = who === EVERYONE ? areas : areas.filter((a) => a.userId === who);
		if (theirs.length === 0) return volume ? "Nothing viewed on this slice" : "Nothing viewed yet";
		const percent = tissue && viewedTissuePercent(seenBy(theirs, who, theirs[0].columns, theirs[0].rows), tissue);
		// Never split over two lines.
		return percent ? `${percent}\u00a0viewed` : "Has viewed some";
	};
	const button = (who: string, label: string) => (
		<button
			type="button"
			className={`pn-ib${picked === who ? " on" : ""}`}
			aria-pressed={picked === who}
			aria-label={label}
			title={picked === who ? "Stop showing it" : label}
			onClick={(event) => {
				// The rest of the row picks out where they're looking.
				event.stopPropagation();
				pick(picked === who ? null : who);
			}}
		>
			<Icon svg={eyeSvg} size={18} />
		</button>
	);
	return { viewed, button, failed };
}

// Everyone in the session once, here or not, with what they can do. Hover
// someone who's here to pick out where they're looking. live is off when
// there's no room to be in - ended, or only being looked at.
function PeopleList({ session, controls, live }: { session: Collection; controls: boolean; live: boolean }) {
	const { me, others } = useRealtimeContext();
	const { user } = useAuthContext();
	const { pointedAt, pointAt } = useViewportsContext();
	const { deactivated } = usePresenceContext();
	const { volume } = useSliceContext();
	const itemsFor = usePersonItems();
	const size = sessionSize(session.members, session.maxEditors);
	const review = useReview();
	const people = sessionPeople(session.members, activeUsers(me, others));
	const here = people.filter((person) => person.active).length;

	// Where the menu would be, so the eyes line up.
	const noMenu = controls && <span className="rt-no-menu" />;

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				People <span className="pn-count">{people.length}</span>
			</h3>
			<p className="pn-meta rt-gap">
				{live && `${here} of ${people.length} here · `}
				{size.editors} of {size.maxEditors} editing{size.full && " · new joiners view only"}
			</p>
			{review?.failed && <p className="pn-note warn">Couldn't load what people have viewed - trying again.</p>}
			<ul className="rt-people">
				{review && (
					<li className="pn-row rt-person">
						<span className="rt-name">
							<span className="rt-name-text">Everyone</span>
							<span className="pn-meta">{review.viewed(EVERYONE)}</span>
						</span>
						{review.button(EVERYONE, "Show what everyone's viewed between them")}
						{noMenu}
					</li>
				)}
				{people.map((person) => {
					const { userId, name, active } = person;
					const isMe = userId === user.id;
					const away = live && !active;
					// Only someone else who's here has a viewport on the map to show.
					const pointable = !!active && !isMe;
					const about = [
						deactivated.has(userId) ? "Deactivated" : away && "Away",
						ROLE_TEXT[person.role],
						volume && active && active.slice !== null && `Slice ${active.slice + 1}`,
						volume && active?.threeD && "In 3D",
						review?.viewed(userId),
					].filter(Boolean);
					return (
						<Person
							key={userId}
							place="panel"
							userId={userId}
							name={name}
							className={`pn-row rt-person${pointedAt === userId && pointable ? " sel" : ""}`}
							title={pointable ? `Show where ${name} is looking` : undefined}
							{...(pointable ? pointerProps(userId, pointAt) : {})}
						>
							{active ? <span className="rt-colour" style={{ background: active.colour }} aria-hidden="true" /> : <span className="rt-dot" aria-hidden="true" />}
							<span className="rt-name">
								<span className={`rt-name-text${away ? " away" : ""}`}>
									{name}
									{isMe && " (you)"}
								</span>
								<span className="pn-meta">{about.join(" · ")}</span>
							</span>
							{review?.button(userId, isMe ? "Show what you've viewed" : `Show what ${name} has viewed`)}
							{controls && person.member && person.role !== "owner" ? <MoreMenu label={`More for ${name}`} items={itemsFor(userId, "panel")} /> : noMenu}
						</Person>
					);
				})}
			</ul>
		</section>
	);
}

// Guests in the session right now, from the hub - they aren't members, so
// they aren't in PeopleList. Not there without any. The host can ask one to
// make an account, to be let edit.
function GuestsList({ controls }: { controls: boolean }) {
	const { me, others, status, askToEdit } = useRealtimeContext();
	const { pointedAt, pointAt } = useViewportsContext();
	const { volume } = useSliceContext();
	const emit = useEmitEvent();
	const [asked, setAsked] = useState<Set<string>>(() => new Set());
	const guests = activeUsers(me, others).filter((user) => user.kind === "guest");
	if (guests.length === 0) return null;

	const ask = (guest: ActiveUser) =>
		Promise.all(guest.connectionIds.map(askToEdit))
			.then(() => {
				setAsked((current) => new Set(current).add(guest.userId));
				emit("request:sent");
			})
			.catch(() => emit("request:error"));

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">
				Guests <span className="pn-count">{guests.length}</span>
				<InfoNote label="About guests">
					<p>Joined by link without an account. View only, and their names go when they leave.</p>
				</InfoNote>
			</h3>
			<ul className="rt-people">
				{guests.map((guest) => {
					const where = [volume && guest.slice !== null && `Slice ${guest.slice + 1}`, volume && guest.threeD && "In 3D"].filter(Boolean).join(" · ");
					return (
						<Person
							key={guest.userId}
							place="panel"
							userId={guest.userId}
							name={guest.name}
							className={`pn-row rt-person${pointedAt === guest.userId && !guest.me ? " sel" : ""}`}
							title={guest.me ? undefined : `Show where ${guest.name} is looking`}
							{...(guest.me ? {} : pointerProps(guest.userId, pointAt))}
						>
							<span className="rt-colour" style={{ background: guest.colour }} aria-hidden="true" />
							<span className="rt-name">
								<span className="rt-name-text">
									{guest.name}
									{guest.me && " (you)"}
								</span>
								{where && <span className="pn-meta">{where}</span>}
							</span>
							{controls && (
								<button
									type="button"
									className="pn-btn rt-small"
									disabled={status !== "connected" || asked.has(guest.userId)}
									aria-label={`Ask ${guest.name} to make an account so they can edit`}
									onClick={() => ask(guest)}
								>
									{asked.has(guest.userId) ? "Asked" : "Ask to edit"}
								</button>
							)}
						</Person>
					);
				})}
			</ul>
		</section>
	);
}

// How a count's going. cells is null for a comparison.
function CountLine({ cells, children }: { cells: number | null; children: ReactNode }) {
	const { canEdit } = useCollectionContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	const { setSelectedCellCountId, setViewedCellCountId } = useCellCountStoreContext();
	const copy = useCopyText();
	// The same as its New tab does, which is where the count is.
	const openCount = () => {
		setSelectedCellCountId(null);
		setViewedCellCountId(null);
		setPanelTab("cellcount", "new");
		raiseTool("cellcount");
	};
	const { onContextMenu, popup } = useRightClickMenu("Options for this count", countLineItems(canEdit ? openCount : null, cells, copy));
	return (
		<>
			<p className="pn-note" onContextMenu={onContextMenu}>
				{children}
			</p>
			{popup}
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
						<CountLine cells={null}>
							{comparison.revealed ? "Comparison finished" : `Comparison: ${handedIn} of ${comparison.counters.length} handed in`}
						</CountLine>
					)}
					{sharedLine && <CountLine cells={sharedCount.dots.length}>{`Shared: ${sharedCount.dots.length} cells, ${sharedJoined} counting`}</CountLine>}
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
	seesViewed,
	setSeesViewed,
}: {
	maxText: string;
	setMaxText: (text: string) => void;
	policy: EditPolicy;
	setPolicy: (policy: EditPolicy) => void;
	seesViewed: boolean;
	setSeesViewed: (on: boolean) => void;
}) {
	const chosenMax = readMaxEditors(maxText);
	return (
		<div className="rt-stack rt-options">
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
			<span className="rt-label">
				Show me what people viewed
				<InfoNote label="About showing you what people viewed">
					<ViewedNote />
				</InfoNote>
			</span>
			<div className="pn-seg" role="group" aria-label="Show me what people viewed">
				<button type="button" aria-pressed={!seesViewed} onClick={() => setSeesViewed(false)}>
					Off
				</button>
				<button type="button" aria-pressed={seesViewed} onClick={() => setSeesViewed(true)}>
					On
				</button>
			</div>
		</div>
	);
}

// What the setting does, for the (i) beside it.
function ViewedNote() {
	return (
		<p>
			On, you can see which parts of the slide each person has viewed, from before they joined too. They're told before they join. Guests aren't
			included. On a z-stack it's for the slice that shows. Fixed once the session starts.
		</p>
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
	const [seesViewed, setSeesViewed] = useState(false);
	// Compact, the options fold to a line until asked for from the menu -
	// but not while they need fixing.
	const folded = compact && !optionsOpen && chosenMax !== null;

	const start = () => {
		if (chosenMax === null) return;
		setStarting(true);
		startSession(defaultSessionName(user.name), chosenMax, policy, seesViewed)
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
							You already host <strong>{censorText(mine.collectionName)}</strong> on this slide.
						</span>
					</p>
				) : folded ? (
					<p className="pn-note">
						Up to {chosenMax} editors · {EDIT_POLICY_CHOICES.find((c) => c.policy === policy)?.label}
						{seesViewed && " · shows you what people viewed"}
					</p>
				) : (
					<StartOptions maxText={maxText} setMaxText={setMaxText} policy={policy} setPolicy={setPolicy} seesViewed={seesViewed} setSeesViewed={setSeesViewed} />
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
			<h2 className="rt-title">{censorText(session.collectionName)}</h2>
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
					<div className="rt-line">
						<span className="rt-grow rt-label">
							Show me what people viewed
							<InfoNote label="About showing you what people viewed">
								<ViewedNote />
							</InfoNote>
						</span>
						<span>{session.hostSeesViewed ? "On" : "Off"}</span>
					</div>
					<p className="pn-meta">Fixed once started.</p>
				</div>
			</section>
		</ViewBody>
	);
}

// Asking people to do something (the host), everyone in the session with what
// they can do, then any guests.
function ActiveTab({ session }: { session: Collection | null }) {
	const host = session?.myRole === "owner";
	// Along the top or bottom there's only the height for one, and that's who's here.
	const wide = usePanelLayout().startsWith("wide");
	return (
		<ViewBody>
			{host && !wide && <AskPeople />}
			{session && <PeopleList session={session} controls={host} live />}
			<GuestsList controls={host} />
			{host && wide && <AskPeople />}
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

interface HostingProps {
	session: Collection;
	inv: SessionInviteState;
	compact: boolean;
	renaming: boolean;
	setRenaming: (on: boolean) => void;
	openSettings: () => void;
}

// Ending the session, asking first - and saying so if it'll be deleted
// because nothing's in it (drops, null while it's being checked).
function EndSession({ session }: { session: Collection }) {
	const { endSession } = useCollectionContext();
	const emit = useEmitEvent();
	const tellEveryone = useTellEveryone();
	const { wouldDrop, dropIfEmpty } = useEndSession();
	const [confirming, setConfirming] = useState(false);
	const [drops, setDrops] = useState<boolean | null>(null);

	const ask = () => {
		setConfirming(true);
		setDrops(null);
		wouldDrop(session.collectionId)
			.then(setDrops)
			.catch(() => setDrops(false));
	};

	// Tell the room before the list loads again - once it shows as ended, the
	// room closes.
	const end = () => {
		setConfirming(false);
		endSession()
			.then(() => {
				tellEveryone();
				return dropIfEmpty(session.collectionId);
			})
			.catch(() => emit("session:error"));
	};

	return (
		<section className="pn-sec">
			{confirming ? (
				<div className="rt-confirm">
					<p className="pn-note rt-wrap">
						{drops ? "End it? It's empty, so it won't be kept." : "End it for everyone? The link stops working and it becomes read-only."}
					</p>
					<div className="rt-line">
						{/* Focusing it also scrolls it into view when the panel's short. */}
						<button type="button" className="pn-btn rt-grow" autoFocus onClick={() => setConfirming(false)}>
							Keep going
						</button>
						<button type="button" className="pn-btn rt-danger rt-grow" onClick={end}>
							End session
						</button>
					</div>
				</div>
			) : (
				<div className="rt-line">
					<button type="button" className="pn-btn rt-danger rt-grow" onClick={ask}>
						End session
					</button>
				</div>
			)}
		</section>
	);
}

// The host's quick controls - the link, navigation and ending it. Who the
// link lets in and the session's rules are in Settings, people in Active.
function Hosting({ session, inv, compact, renaming, setRenaming, openSettings }: HostingProps) {
	return (
		<ViewBody>
			<section className="pn-sec">
				<SessionTitle session={session} editable renaming={renaming} setRenaming={setRenaming} />
				<LiveLine text={`Live · you're hosting · slide ${session.slideId}`} />
			</section>
			<InviteLink inv={inv} compact={compact} onChange={openSettings} />
			<CountActivity />
			<NavigationControls />
			<EndSession session={session} />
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
				{session.hostSeesViewed && !user.guest && (
					<p className="pn-note rt-told">{host?.displayName ?? "The host"} can see which parts of this slide you've viewed.</p>
				)}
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
			<PeopleList session={session} controls={false} live={false} />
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
			<PeopleList session={session} controls={false} live={false} />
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
