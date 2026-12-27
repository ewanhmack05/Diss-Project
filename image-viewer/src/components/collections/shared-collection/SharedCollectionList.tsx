import { useState } from "react";
import { useCollectionContext, type Collection } from "../../../context/CollectionContext";
import { useAuthContext } from "../../../context/AuthContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useEmitEvent } from "../../../context/EventContext";
import { usePresenceContext } from "../../../context/PresenceContext";
import CollectionRow, { type Go } from "../CollectionRow";
import { collectionItems } from "../collectionMenus";
import { useSendCollection } from "../useSendCollection";
import UserCollectionForm from "../user-collection/UserCollectionForm";
import peopleSvg from "../../../icons/people.svg?raw";
import eyeSvg from "../../../icons/eye.svg?raw";
import { useEndSession } from "../../realtime/useEndSession";
import { useTellEveryone } from "../../realtime/useTellEveryone";
import { sessionWhen } from "./sessions";

interface SharedCollectionListProps {
	collections: Collection[];
	activeId: string | null;
	onExport: (collection: Collection) => void;
	onImport: (collection: Collection) => void;
}

function ownerName(collection: Collection): string {
	return collection.members.find((m) => m.role === "owner")?.displayName || "someone";
}

// How many and when are on the line under - see sessionWhen.
function sessionAbout(session: Collection, me: string, empty: boolean): string {
	const who = session.ownerId === me ? "You're hosting" : `Hosted by ${ownerName(session)}`;
	const state = session.ended ? "ended" : empty ? "nobody in it" : session.myRole === "viewer" ? "you can view" : "you can edit";
	return `${who} · ${state}`;
}

// Sessions you're in, and other people's collections they've shared - both
// opened the same way, from here. Starting a session, and running one,
// stays in RealTime.
function SharedCollectionList({ collections, activeId, onExport, onImport }: SharedCollectionListProps) {
	const { open, reopen, dormant, leaveForGood, deleteSession, endOther, renameCollection } = useCollectionContext();
	const { busySessions } = usePresenceContext();
	const { user } = useAuthContext();
	const { showDialog } = useDialogContext();
	const emit = useEmitEvent();
	const sendCollection = useSendCollection();
	const tellEveryone = useTellEveryone();
	const [renamingId, setRenamingId] = useState<string | null>(null);
	const { wouldDrop, dropIfEmpty } = useEndSession();

	const confirmLeave = (session: Collection) =>
		showDialog({
			title: `Leave ${session.collectionName}?`,
			message: `You won't see it here any more, and you'll need a new invite from ${ownerName(session)} to get back in. Anything you added stays with the session.`,
			actions: [
				{ label: "Leave", variant: "danger", onClick: () => leaveForGood(session.collectionId).catch(() => emit("collection:error")) },
				{ label: "Cancel" },
			],
		});

	// You host one at a time - the one you're in, or else the newest. Any
	// other still going is from before that, and can only be ended.
	const hosting = collections.filter((c) => c.kind === "session" && !c.ended && c.ownerId === user.id);
	const current = hosting.find((c) => c.collectionId === activeId) ?? hosting[0];

	// Asked first whether anything's in it, so the dialog can say if it's kept.
	const confirmEnd = async (session: Collection) => {
		const drops = await wouldDrop(session.collectionId).catch(() => false);
		showDialog({
			title: `End ${session.collectionName}?`,
			message: drops
				? "You can only host one session on a slide at a time. Nothing's been drawn, counted or said in this one, so it won't be kept."
				: "You can only host one session on a slide at a time. It'll be read-only, and its links stop - it's kept to look back at.",
			actions: [
				{
					label: "End session",
					variant: "danger",
					onClick: () =>
						endOther(session.collectionId)
							.then(() => dropIfEmpty(session.collectionId))
							.catch(() => emit("collection:error")),
				},
				{ label: "Cancel" },
			],
		});
	};

	const confirmDelete = (session: Collection) =>
		showDialog({
			title: `Delete ${session.collectionName}?`,
			message: "Everything in it goes, for everyone who was in it. This can't be undone - export it first if you want to keep a copy.",
			actions: [
				{ label: "Delete", variant: "danger", onClick: () => deleteSession(session.collectionId).catch(() => emit("collection:error")) },
				{ label: "Cancel" },
			],
		});

	return (
		<ul className="co-list">
			{collections.map((collection) => {
				const here = collection.collectionId === activeId;
				const isSession = collection.kind === "session";
				const isHost = collection.myRole === "owner";
				// A live session nobody's in is closed - it can be looked at, and
				// only the host can open it up again. Live while you're in it.
				// Not known (presence not connected) counts as someone in it.
				const live = isSession && !collection.ended;
				const empty = live && !(here && !dormant) && busySessions !== null && !busySessions.has(collection.collectionId);
				let onView: (() => void) | null = null;
				let go: Go | undefined = here
					? undefined
					: live && !empty
						? { label: "Rejoin", onClick: () => open(collection.collectionId) }
						: { label: "View", onClick: () => open(collection.collectionId, { viewOnly: live }) };
				if (live && empty && isHost && collection.collectionId === current?.collectionId) {
					// Looking without opening it up stays in the menu.
					if (go) onView = go.onClick;
					go = { label: "Reopen", accent: true, onClick: () => (here ? reopen() : open(collection.collectionId)) };
				}
				if (here && dormant && !empty) go = { label: "Rejoin", accent: true, onClick: reopen };
				const older = live && isHost && !here && !!current && collection.collectionId !== current.collectionId;
				const menu = collectionItems(collection, {
					onView,
					onRename: () => setRenamingId(collection.collectionId),
					onExport: () => onExport(collection),
					onSend: sendCollection && (() => sendCollection(collection)),
					onImport: () => onImport(collection),
					onEnd: older ? () => confirmEnd(collection) : null,
					onLeave: () => confirmLeave(collection),
					onDelete: () => confirmDelete(collection),
				});
				return (
					<CollectionRow
						key={collection.collectionId}
						collection={collection}
						glyph={isSession ? peopleSvg : eyeSvg}
						about={isSession ? sessionAbout(collection, user.id, empty) : `${ownerName(collection)} · read-only`}
						when={isSession ? sessionWhen(collection) : undefined}
						here={here}
						go={go}
						menu={menu}
						editor={
							renamingId === collection.collectionId ? (
								<UserCollectionForm
									collection={collection}
									onRename={async (name) => {
										await renameCollection(collection.collectionId, name);
										// Only the one you're in has a room to tell.
										if (here) tellEveryone();
									}}
									onDone={() => setRenamingId(null)}
								/>
							) : undefined
						}
					/>
				);
			})}
		</ul>
	);
}

export default SharedCollectionList;
