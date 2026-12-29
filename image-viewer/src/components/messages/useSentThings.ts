import { useCallback, useRef } from "react";
import { useAnnotationGroupContext } from "../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useAuthContext } from "../../context/AuthContext";
import { useCellCountGroupContext } from "../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useToastContext } from "../../context/ToastContext";
import { changeSetHeaders, newChangeSet } from "../annotation/bulk";
import type { FullCollection } from "../collections/collectionGeoJson";
import { useCollectionFiles } from "../collections/useCollectionFiles";
import {
	addRequest,
	areaAttachment,
	buildPayload,
	collectionAttachment,
	detailOf,
	readSentSlideTag,
	storeProblemText,
	type Attachment,
	type ChatTarget,
	type Message,
	type NewAttachment,
	type SendPick,
	type SentVersion,
	type StagedArea,
} from "./messages";
import { useOpenCollection } from "../realtime/useOpenCollection";
import { readRows, rowsToAdd, shownFromArea, shownFromRows, type ShownArea } from "./sentArea";

// What's sent never changes, so it's only worked out once for each message -
// the preview and View both want it.
const shownByMessage = new Map<string, ShownArea | null>();

// Same as SessionInvite starts on, for when the session has no working invite yet.
const NEW_INVITE = { role: "editor", hours: 24 } as const;

// Reading what's being sent from annotation-store, and adding what's been
// received to it. Both with your own token, so you can only send what you can
// read, and only add to what you can edit.
function useSentThings() {
	const { authFetch } = useAuthContext();
	const { baseUrl, reload: reloadAnnotations } = useAnnotationStoreContext();
	const { reload: reloadCellCounts } = useCellCountStoreContext();
	const { reload: reloadGroups } = useAnnotationGroupContext();
	const { reload: reloadCountGroups } = useCellCountGroupContext();
	const { collectionId: activeId, personalCollectionId, loadInvites, createInvite, session, refresh } = useCollectionContext();
	const { isOpen } = useOpenCollection();
	const { source } = useImageViewerContext();
	const { loadAttachment, markAdded, showArea } = useMessagingContext();
	const { importInto } = useCollectionFiles();
	const emit = useEmitEvent();
	const { addToast } = useToastContext();

	// Read when it goes rather than when it's picked, so it's what's there then.
	const askStore = useCallback(
		async (path: string, init?: RequestInit) => {
			const response = await authFetch(`${baseUrl}${path}`, init);
			if (!response.ok) throw new Error(storeProblemText(response.status, await detailOf(response)), { cause: response.status });
			return response.json() as Promise<unknown>;
		},
		[authFetch, baseUrl],
	);

	// A whole collection isn't read at all: annotation-store marks where it is in
	// its history, under the message's id, and who can open it.
	const attachmentFor = useCallback(
		async (pick: SendPick, messageId: string, target: ChatTarget): Promise<NewAttachment> => {
			const from = (pick.kind === "collection" && pick.collectionId) || activeId;
			if (!from) throw new Error("Nothing to send from yet");
			if (pick.kind === "collection") {
				const sent = await askStore(`/collections/${from}/send`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ messageId, ...(target.kind === "session" ? { toSessionId: target.sessionId } : { toUserId: target.userId }) }),
				});
				return collectionAttachment(sent as SentVersion, from);
			}
			const response = await authFetch(`${baseUrl}/collections/${from}/export`);
			if (!response.ok) throw new Error("Couldn't read that from your collection");
			const built = buildPayload((await response.json()) as FullCollection, pick);
			if (!built) throw new Error("There's nothing in that to send");
			return {
				// Either kind of group is a group to whoever gets it.
				kind: pick.kind === "cellCountGroup" ? "group" : pick.kind,
				name: built.name,
				slideId: source.slideId,
				sourceCollectionId: from,
				payload: built.payload,
			};
		},
		[activeId, askStore, authFetch, baseUrl, source.slideId],
	);

	// The working link if there is one - making a new one stops the old one, and
	// whoever already has it.
	const inviteFor = useCallback(async (): Promise<NewAttachment> => {
		if (!session) throw new Error("You're not in a session");
		const code = (await loadInvites())[0]?.code ?? (await createInvite(NEW_INVITE.role, NEW_INVITE.hours)).code;
		return { kind: "invite", name: session.collectionName, slideId: session.slideId, sourceCollectionId: session.collectionId, inviteCode: code };
	}, [session, loadInvites, createInvite]);

	const areaFor = useCallback(
		(area: StagedArea): NewAttachment => areaAttachment(area, { slideId: source.slideId, collectionId: activeId }),
		[activeId, source.slideId],
	);

	// What it looks like on the map. Null if there's nothing in it to show.
	const shownFor = useCallback(
		async (message: Message) => {
			const cached = shownByMessage.get(message.id);
			if (cached !== undefined) return cached;
			const payload = message.attachment?.inStore ? await askStore(`/sent/${message.id}`) : (await loadAttachment(message.id)).payload;
			const shown = message.attachment?.kind === "area" ? shownFromArea(message.id, payload) : shownFromRows(message.id, payload);
			shownByMessage.set(message.id, shown);
			return shown;
		},
		[askStore, loadAttachment],
	);

	// The slides go with it, so it can still be shown or sent on if the tag's gone.
	const tagFor = useCallback(
		async (message: Message) => {
			const sent = readSentSlideTag((await loadAttachment(message.id)).payload);
			if (!sent) throw new Error("That tag couldn't be read");
			return sent;
		},
		[loadAttachment],
	);

	// Takes the map there and draws it, without adding it to anything.
	const viewOnMap = useCallback(
		async (message: Message) => {
			const shown = await shownFor(message);
			if (!shown) throw new Error("There's nothing in that to show");
			showArea(shown);
			emit("message:viewed", { messageId: message.id, kind: message.attachment?.kind });
		},
		[shownFor, showArea, emit],
	);

	// Your own collection for the slide it's from, which needn't be this one.
	const collectionFor = useCallback(
		async (slideId: string | null) => {
			if (personalCollectionId && (!slideId || slideId === source.slideId)) return personalCollectionId;
			const response = await authFetch(`${baseUrl}/collections/ensure`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ slideId: slideId ?? source.slideId }),
			});
			if (!response.ok) throw new Error("Couldn't find your collection");
			return ((await response.json()) as { collectionId: string }).collectionId;
		},
		[authFetch, baseUrl, personalCollectionId, source.slideId],
	);

	// annotation-store copies it across itself. The change set's the same one again
	// if the last go had no answer, as it could have got in.
	const changeSetRef = useRef(new Map<string, string>());
	const addFromStore = useCallback(
		async (message: Message, target: string) => {
			const key = `${message.id} ${target}`;
			const changeSet = changeSetRef.current.get(key) ?? newChangeSet();
			changeSetRef.current.set(key, changeSet);
			await askStore(`/sent/${message.id}/add`, {
				method: "POST",
				headers: changeSetHeaders(changeSet),
				body: JSON.stringify({ collectionId: target }),
			});
			changeSetRef.current.delete(key);
			if (isOpen(target)) {
				reloadGroups();
				reloadCountGroups();
				reloadAnnotations();
				reloadCellCounts();
			}
			await refresh();
		},
		[askStore, isOpen, reloadGroups, reloadCountGroups, reloadAnnotations, reloadCellCounts, refresh],
	);

	// Into your collection as new rows, with a note of where they came from.
	// Answers the card as it now is - the same as before if only saying it was
	// added failed, since the rows are in by then and that's what matters.
	const askedRef = useRef(new Map<string, ReturnType<typeof addRequest>>());
	const addToMine = useCallback(
		async (message: Message): Promise<Attachment> => {
			const attachment = message.attachment;
			if (!attachment) throw new Error("Nothing to add");
			if (attachment.inStore) {
				await addFromStore(message, await collectionFor(attachment.slideId));
				emit("message:added", { messageId: message.id, kind: attachment.kind });
				return markAdded(message.id).catch(() => attachment);
			}
			const sent = readRows((await loadAttachment(message.id)).payload);
			if (!sent) throw new Error("There's nothing in that to add");
			const { rows, left } = rowsToAdd(sent);
			if (rows.annotations.length + rows.cellCounts.length === 0) throw new Error("There's nothing in that to add");
			const target = await collectionFor(attachment.slideId);
			// The same one again if the last go had no answer, as it could have got in.
			const request = askedRef.current.get(message.id) ?? addRequest(rows, message, attachment);
			askedRef.current.set(message.id, request);
			await importInto(target, request);
			askedRef.current.delete(message.id);
			emit("message:added", { messageId: message.id, kind: attachment.kind });
			if (left > 0) addToast(`${left} in that couldn't be read, so ${left === 1 ? "it wasn't" : "they weren't"} added`, "info");
			return markAdded(message.id).catch(() => attachment);
		},
		[loadAttachment, collectionFor, addFromStore, importInto, emit, markAdded, addToast],
	);

	return { attachmentFor, inviteFor, areaFor, shownFor, tagFor, viewOnMap, addToMine };
}

export { useSentThings };
