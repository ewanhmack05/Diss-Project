import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import VectorSource from "ol/source/Vector";
import type { Annotation, SliceRange } from "../interfaces/Annotation";
import { useImageViewerContext } from "./ImageViewerContext";
import { useEmitEvent } from "./EventContext";
import { useCollectionContext } from "./CollectionContext";
import { useRealtimeContext } from "./RealtimeContext";
import { useAuthContext } from "./AuthContext";
import { applyOp, isRollbackOp, type AnnotationOp } from "../components/realtime/realtime";
import { deleteStillThere, failedStatus, undoOp } from "../components/realtime/failedSave";
import { notStored } from "../components/realtime/quietLoad";
import { unsavedToast } from "../components/realtime/unsaved";
import { useOpenCollection } from "../components/realtime/useOpenCollection";
import { useQuietLoad } from "../components/realtime/useQuietLoad";
import { useSavedTotalAt } from "../components/saved/useSavedTotal";
import type { SavedFilters } from "../components/saved/filters";
import { changedSince, mergeLoad } from "../components/annotation/freshLoad";
import { changeSetHeaders, deleteAsOneChange, inBatches, jsonHeaders, newChangeSet } from "../components/annotation/bulk";
import { useToastContext } from "./ToastContext";
import { newId } from "../newId";
import { TextEdit, idsOf, readBehind, saveText, type SaveOptions, type When } from "../components/realtime/ownText";
import { StoredText, takeWhen, textAt, withWhen } from "../components/realtime/storedText";
import { bulkConflictMessage, conflictMessage, oneAtATime, readConflict, sendsAfterSave, type Conflict } from "../components/realtime/editPolicy";

type Status = "loading" | "ready" | "error";

// What the Select tab changes on many annotations at once. groupId null
// takes them out of their group.
interface BulkPatch {
	colour?: string;
	groupId?: string | null;
}

// One a bulk change left alone in a first change wins session, as it is now.
interface BulkConflict {
	id: string;
	colour: string;
	groupId: string | null;
	changedBy: string | null;
}

// The Saved list's search and filters, while it's open and narrowing
// anything - the map only draws what gets through.
interface MapFilter {
	search: string;
	filters: SavedFilters;
}

// How long the Undo on a bulk delete stays up. The delete goes to
// annotation-store straight away - only hidden there, in one change set - and
// Undo restores that change set. The change set can still be restored after
// this, the toast just stops offering it.
const UNDO_DELETE_MS = 8000;
// How long a sent bulk delete is still taken off counts fetched before it.
const REMOVAL_KEEP_MS = 10000;

interface AnnotationStoreContextValue {
	annotations: Annotation[];
	status: Status;
	// Goes up each time a create or delete settles, and an edit form's last save
	// as it closes, for a timeline opened from it - yours once annotation-store
	// has answered, someone else's when it arrives. Lists that
	// fetch refetch on it.
	revision: number;
	// How many annotations the collection has, from annotation-store - null until
	// it's known. For the Saved tab's label. Takes off a bulk delete straight
	// away, before annotation-store has answered.
	total: number | null;
	mapFilter: MapFilter | null;
	setMapFilter: (filter: MapFilter | null) => void;
	// Asks the open Saved list to clear its search and filters - the On the
	// map tab's Show all. Goes up by one each time; the list watches it.
	savedClears: number;
	clearSaved: () => void;
	// Asks the Saved list to open this one's row, on whatever page it's on. A
	// new object each time, so asking for the same one again counts.
	savedGoTo: { id: string } | null;
	goToSaved: (id: string | null) => void;
	// annotation-store's address, for the Saved list's own paged reads.
	baseUrl: string;
	selectedAnnotationId: string | null;
	// The saved annotation picked with View on map - the map flies to it and
	// draws a halo round it. Every annotation is drawn anyway; this just
	// picks one out.
	viewedAnnotationId: string | null;
	// The OL features MapNode renders saved annotations as - shared here (not
	// owned by MapNode) so editing UI (colour changes, etc.) can preview
	// directly against the live map feature, the same way AddAnnotationForm
	// does against a pending draw's feature.
	annotationsSource: VectorSource;
	addAnnotation: (annotation: Annotation) => void;
	// Already saved by a GeoJSON import - see collections/useCollectionFiles.
	addImported: (annotations: Annotation[]) => void;
	// Put back by a restore - shown again, or replaced with how they are now
	// if they're already here. Here only - whoever restored them tells
	// everyone else.
	// at is the store's stamp on its text (see storedText.ts).
	addRestored: (annotations: Annotation[], at?: number) => void;
	// Loads the lot again, after the whole collection's been put back.
	reload: () => void;
	// Many at once, from the Select tab - one request, one toast.
	updateMany: (ids: string[], patch: BulkPatch) => void;
	// Gone straight away and sent straight away, as one change set. Returns
	// the undo, or null if there was nothing to delete.
	deleteMany: (ids: string[]) => (() => void) | null;
	// Local only, no request - for groups. markGrouped also tells everyone
	// else, after annotation-store has already grouped them; forgetGroup is
	// run by everyone when a group is deleted.
	markGrouped: (ids: string[], groupId: string) => void;
	forgetGroup: (groupId: string) => void;
	// What annotation-store last said each label and notes was.
	storedText: StoredText;
	// changeSet keeps every save of one edit as one change - see
	// SavedAnnotationEdit. Resolves once it's saved, or couldn't be, saying
	// whether the text was turned down on the way for being behind.
	updateAnnotation: (id: string, colour: string, text: TextEdit, changeSet?: string, options?: SaveOptions) => Promise<{ turnedDown: boolean }>;
	// Onto other slices of a volume, or every slice (both null). Its own save -
	// see annotation-store's PUT /annotations/{id}/slices.
	moveToSlices: (id: string, range: SliceRange, changeSet?: string) => void;
	deleteAnnotation: (id: string) => void;
	setSelectedAnnotationId: (id: string | null) => void;
	setViewedAnnotationId: (id: string | null) => void;
}

const AnnotationStoreContext = createContext<AnnotationStoreContextValue | null>(null);

interface AnnotationStoreContextProviderProps {
	baseUrl: string;
	children: ReactNode;
}

function AnnotationStoreContextProvider({ baseUrl, children }: AnnotationStoreContextProviderProps) {
	const { source } = useImageViewerContext();
	const { slideId } = source;
	const emit = useEmitEvent();
	const { collectionId, personalCollectionId, status: collectionStatus, canEdit, editPolicy, reopened } = useCollectionContext();
	const { onOp } = useRealtimeContext();
	const { isOpen, sendOp, sendOpFor } = useOpenCollection();
	const { authFetch, user } = useAuthContext();
	const { addToast } = useToastContext();

	const [annotations, setAnnotations] = useState<Annotation[]>([]);
	const [status, setStatus] = useState<Status>("loading");
	const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
	const [viewedAnnotationId, setViewedAnnotationId] = useState<string | null>(null);
	const [revision, setRevision] = useState(0);
	const [mapFilter, setMapFilter] = useState<MapFilter | null>(null);
	const [savedClears, setSavedClears] = useState(0);
	const clearSaved = useCallback(() => setSavedClears((current) => current + 1), []);
	const [savedGoTo, setSavedGoTo] = useState<{ id: string } | null>(null);
	const goToSaved = useCallback((id: string | null) => setSavedGoTo(id === null ? null : { id }), []);
	// Read straight after a bump, to know which revision a delete settled at.
	const revisionRef = useRef(0);
	const bumpRevision = useCallback(() => {
		revisionRef.current += 1;
		setRevision(revisionRef.current);
	}, []);
	// Bulk deletes - from when they're made until a fetch after they're saved.
	// settledAt is the revision they were saved at, null until then.
	const [removals, setRemovals] = useState<{ key: number; items: Annotation[]; settledAt: number | null }[]>([]);
	const pendingRemoved = (at: number) => removals.filter((r) => r.settledAt === null || r.settledAt > at).flatMap((r) => r.items);
	const fetchedTotal = useSavedTotalAt(baseUrl, "annotations", collectionId, revision);
	const total = fetchedTotal.total === null ? null : Math.max(0, fetchedTotal.total - pendingRemoved(fetchedTotal.at).length);
	const nextRemovalRef = useRef(0);
	const annotationsSourceRef = useRef(new VectorSource());
	// Anything deleted, by you or anyone else. An edit form that closes
	// because its annotation was deleted still flushes its last autosave,
	// and that has to be dropped rather than PUT to something that's gone.
	const deletedIdsRef = useRef(new Set<string>());
	// Each annotation's colour and group as annotation-store last had them -
	// from the load, other people's changes, and our own saves once they're
	// in. What a save says it started from (its "was"), so the store can tell
	// when it would replace someone else's change. See editPolicy.ts.
	const storedRef = useRef(new Map<string, Pick<Annotation, "colour" | "groupId" | "sliceFrom" | "sliceTo">>());
	const [storedText] = useState(() => new StoredText());
	const remember = useCallback(<T extends Partial<Annotation>>(rows: T[], when?: When): T[] => {
		const fresh = storedText.remember(rows, when);
		for (const row of rows) {
			if (!row.id) continue;
			const was = storedRef.current.get(row.id);
			storedRef.current.set(row.id, {
				colour: row.colour ?? was?.colour ?? "",
				groupId: row.groupId !== undefined ? row.groupId : (was?.groupId ?? null),
				sliceFrom: row.sliceFrom !== undefined ? row.sliceFrom : (was?.sliceFrom ?? null),
				sliceTo: row.sliceTo !== undefined ? row.sliceTo : (was?.sliceTo ?? null),
			});
		}
		return fresh;
	}, [storedText]);
	// Saves to one annotation one at a time - see oneAtATime.
	const queueRef = useRef(oneAtATime());
	// Read by a conflict's "Use mine", which runs after this render.
	const annotationsRef = useRef(annotations);
	const collectionIdRef = useRef(collectionId);
	useEffect(() => {
		annotationsRef.current = annotations;
		collectionIdRef.current = collectionId;
	});
	// The whole collection was put back, here or by someone else - load it all
	// again. What was deleted may not be now, and whatever's open may be gone.
	const [reloads, setReloads] = useState(0);
	const reload = useCallback(() => {
		storedText.collectionPutBack();
		deletedIdsRef.current.clear();
		setRemovals([]);
		setSelectedAnnotationId(null);
		setViewedAnnotationId(null);
		setReloads((current) => current + 1);
		bumpRevision();
	}, [bumpRevision, storedText]);

	// Anything changed while it was dormant - see CollectionContext's reopened.
	useEffect(() => {
		if (reopened) reload();
	}, [reopened, reload]);

	// Which collection's annotations are in state, and your own ones from when
	// you went into a session. Coming back shows those straight away - 20,000
	// take the best part of a minute to load again over slow wifi.
	const loadedIdRef = useRef<string | null>(null);
	const ownRef = useRef<{ collectionId: string; annotations: Annotation[] } | null>(null);

	// Load whatever's already saved for this slide - the reason to have a
	// backend at all is that this survives a reload, unlike plain React state.
	useEffect(() => {
		let cancelled = false;

		if (collectionId === null) {
			setStatus(collectionStatus === "error" ? "error" : "loading");
			setAnnotations([]);
			loadedIdRef.current = null;
			return;
		}

		// What's on screen until it's loaded: the same ones when it's the same
		// collection again, your own from before, or nothing.
		let started = annotationsRef.current;
		let shown = false;
		if (loadedIdRef.current !== collectionId) {
			const own = ownRef.current?.collectionId === collectionId ? ownRef.current.annotations : null;
			started = own ?? [];
			shown = own !== null;
			loadedIdRef.current = null;
			storedRef.current.clear();
			remember(started);
			// Not left to the next render - moving again before it would keep the
			// last collection's as this one's.
			annotationsRef.current = started;
			setAnnotations(started);
		}
		setStatus(shown ? "ready" : "loading");

		authFetch(`${baseUrl}/annotations?collectionId=${encodeURIComponent(collectionId)}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<Annotation[]>;
			})
			.then((data) => {
				if (cancelled) return;
				const changed = changedSince(started, annotationsRef.current);
				for (const id of [...storedRef.current.keys()]) if (!changed.has(id)) storedRef.current.delete(id);
				remember(data.filter((a) => !changed.has(a.id)));
				setAnnotations((current) => mergeLoad(data, started, current));
				loadedIdRef.current = collectionId;
				setStatus("ready");
			})
			.catch(() => {
				if (!cancelled) {
					setStatus("error");
					emit("annotations:load-error", { slideId });
				}
			});

		return () => {
			cancelled = true;
			if (collectionId === personalCollectionId && (shown || loadedIdRef.current === collectionId)) {
				ownRef.current = { collectionId, annotations: annotationsRef.current };
			}
		};
	}, [baseUrl, slideId, collectionId, personalCollectionId, collectionStatus, emit, authFetch, remember, reloads]);

	// The same list again, for what nobody told us of - see catchUp.ts. Only
	// what's no longer stored closes.
	const saveFetch = useQuietLoad<Annotation>({
		url: `${baseUrl}/annotations`,
		collectionId,
		rowsRef: annotationsRef,
		loadedIdRef,
		onLoaded: (loaded, started) => {
			const changed = changedSince(started, annotationsRef.current);
			const stored = loaded.filter((a) => !changed.has(a.id));
			const gone = new Set(notStored(loaded, started, annotationsRef.current));
			remember(stored);
			for (const { id } of stored) deletedIdsRef.current.delete(id);
			for (const id of gone) {
				deletedIdsRef.current.add(id);
				storedRef.current.delete(id);
			}
			setAnnotations((current) => mergeLoad(loaded, started, current));
			setSelectedAnnotationId((current) => (current && gone.has(current) ? null : current));
			setViewedAnnotationId((current) => (current && gone.has(current) ? null : current));
			bumpRevision();
		},
	});

	// Someone else's change, often not saved yet - just mirror it locally.
	// No toast/emit here, those are for your own actions.
	useEffect(
		() =>
			onOp(({ op: sent }) => {
				const { op, when } = takeWhen(sent);
				if (isRollbackOp(op)) {
					reload();
					emit("collection:rolled-back");
				}
				if (op.entity !== "annotation") return;
				if (op.kind === "delete") deletedIdsRef.current.add(op.id);
				// Put back by someone else.
				if (op.kind === "create") deletedIdsRef.current.delete(op.id);
				const data = op.data && typeof op.data === "object" ? remember([{ ...(op.data as Partial<Annotation>), id: op.id }], when)[0] : op.data;
				setAnnotations((current) => applyOp(current, { ...op, data }));
				if (op.kind === "delete") {
					setSelectedAnnotationId((current) => (current === op.id ? null : current));
					setViewedAnnotationId((current) => (current === op.id ? null : current));
				}
				// A regroup changes what a group filter lets through.
				if (op.kind !== "update" || (op.data && typeof op.data === "object" && "groupId" in op.data)) bumpRevision();
			}),
		[onOp, remember, reload, emit],
	);

	// A save annotation-store turned down, put back how the store has it - here,
	// and for everyone else if they were told of it. See failedSave.ts.
	const putBack = (op: AnnotationOp, before?: object | null, tellOthers = true, from = collectionId) => {
		const back = undoOp(op, before);
		if (!back) return;
		if (back.kind === "create") deletedIdsRef.current.delete(back.id);
		// It'll be right when you're next in there.
		if (!isOpen(from)) return;
		if (back.kind === "delete") {
			deletedIdsRef.current.add(back.id);
			setSelectedAnnotationId((current) => (current === back.id ? null : current));
			setViewedAnnotationId((current) => (current === back.id ? null : current));
		}
		setAnnotations((current) => applyOp(current, back));
		if (tellOthers) sendOpFor(from)(back);
	};

	// Writes are optimistic - shown and sent straight away, then put back with
	// putBack, and a toast, if annotation-store turns them down.
	const addAnnotation = (unstamped: Annotation) => {
		// Shows who saved it straight away - annotation-store sets the same from the token.
		const annotation = { ...unstamped, createdById: user.id, createdByName: user.name };
		// Neither the draw tools nor AddAnnotationForm wait on this context's own
		// status before letting a save happen - collectionId can still be null
		// this early, and there's nowhere to put it yet. The same goes for only
		// being a viewer in the collection you're working in - annotation-store
		// would turn it down anyway.
		if (collectionId === null || !canEdit) keepUnsaved(annotation, collectionId, collectionId !== null);
		else saveNew(annotation, collectionId);
	};

	// Off the map, with the offer to try again or put it in your own.
	const keepUnsaved = (annotation: Annotation, into: string | null, viewOnly: boolean) => {
		emit("annotation:created:error", annotation);
		const { message, options } = unsavedToast({
			name: `"${annotation.label}"`,
			viewOnly,
			retry: () => {
				const to = into ?? collectionIdRef.current;
				if (to === null) keepUnsaved(annotation, null, false);
				else saveNew(annotation, to);
			},
			// A new id, as the one it has could still have got into the other one.
			saveToOwn:
				personalCollectionId !== null && into !== null && into !== personalCollectionId
					? () => saveNew({ ...annotation, id: newId(), groupId: null }, personalCollectionId)
					: undefined,
		});
		addToast(message, "error", options);
	};

	const saveNew = (annotation: Annotation, into: string) => {
		if (isOpen(into)) {
			// It's in here if it's been tried before.
			deletedIdsRef.current.delete(annotation.id);
			setAnnotations((current) => [...current, annotation]);
			emit("annotation:created", annotation);
			// Sent straight away rather than after the save, to keep the delay down.
			sendOpFor(into)({ kind: "create", entity: "annotation", id: annotation.id, data: annotation });
		}
		saveFetch(`${baseUrl}/annotations`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...annotation, collectionId: into }),
		})
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				if (isOpen(into)) remember([annotation]);
				else addToast(into === personalCollectionId ? `"${annotation.label}" is in your own collection` : `"${annotation.label}" is saved`, "success");
			})
			.catch((error: unknown) => {
				putBack({ kind: "create", entity: "annotation", id: annotation.id }, null, true, into);
				keepUnsaved(annotation, into, failedStatus(error) === 403);
			})
			.finally(bumpRevision);
	};

	// Already saved, all together, by an import - just shown, and sent to
	// everyone else. One toast for the import rather than one each.
	const addImported = (imported: Annotation[]) => {
		if (imported.length === 0) return;
		remember(imported);
		setAnnotations((current) => [...current, ...imported]);
		for (const annotation of imported) sendOp({ kind: "create", entity: "annotation", id: annotation.id, data: annotation });
		bumpRevision();
	};

	const addRestored = (restored: Annotation[], at?: number) => {
		if (restored.length === 0) return;
		remember(restored, { at, putBack: true });
		const ids = new Set(restored.map((a) => a.id));
		for (const id of ids) deletedIdsRef.current.delete(id);
		// Not taken off the count any more, if it was a delete from just now.
		setRemovals((current) => current.map((r) => ({ ...r, items: r.items.filter((a) => !ids.has(a.id)) })));
		const byId = new Map(restored.map((a) => [a.id, a]));
		setAnnotations((current) => [...current.map((a) => byId.get(a.id) ?? a), ...restored.filter((a) => !current.some((c) => c.id === a.id))]);
		bumpRevision();
	};

	const updateMany = (ids: string[], patch: BulkPatch) => {
		if (!canEdit) {
			emit("collection:read-only");
			return;
		}
		if (collectionId === null || ids.length === 0) return;
		const afterSave = sendsAfterSave(editPolicy);
		const wanted = new Set(ids);
		setAnnotations((current) => current.map((a) => (wanted.has(a.id) ? { ...a, ...patch } : a)));
		if (!afterSave) for (const id of ids) sendOp({ kind: "update", entity: "annotation", id, data: patch });
		const changeSet = newChangeSet();
		// What each one was, for the ones whose stored value we know.
		const was = <K extends "colour" | "groupId">(batch: string[], key: K) =>
			key in patch
				? Object.fromEntries(batch.flatMap((id) => (storedRef.current.has(id) ? [[id, storedRef.current.get(id)![key]]] : [])))
				: undefined;
		const batches = inBatches(ids);
		// After any change of yours to the same ones that's still on its way, or this
		// would say it started from what they were before that. Settled one by one -
		// a batch that went in stays, one that didn't goes back.
		void queueRef.current(ids, () => Promise.allSettled(
			batches.map((batch) =>
				saveFetch(`${baseUrl}/annotations/bulk`, {
					method: "PUT",
					headers: changeSetHeaders(changeSet),
					body: JSON.stringify({
						collectionId,
						ids: batch,
						colour: patch.colour,
						setGroup: "groupId" in patch,
						groupId: patch.groupId ?? null,
						wasColours: was(batch, "colour"),
						wasGroups: was(batch, "groupId"),
					}),
				}).then(async (response) => {
					if (!response.ok) throw new Error(String(response.status));
					return ((await response.json()) as { conflicts?: BulkConflict[] | null }).conflicts ?? [];
				}),
			),
		)
			.then((results) => {
				if (!isOpen(collectionId)) {
					if (results.some((result) => result.status === "rejected")) emit("annotations:updated:error", { count: ids.length });
					return;
				}
				const failed = results.flatMap((result, i) => (result.status === "rejected" ? batches[i] : []));
				const conflicts = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
				const left = new Set([...conflicts.map((c) => c.id), ...failed]);
				const changed = ids.filter((id) => !left.has(id));
				remember(changed.map((id) => ({ id, ...patch })));
				if (afterSave) for (const id of changed) sendOp({ kind: "update", entity: "annotation", id, data: patch });
				for (const id of failed) putBack({ kind: "update", entity: "annotation", id, data: patch }, storedRef.current.get(id), !afterSave);
				if (failed.length > 0) emit("annotations:updated:error", { count: failed.length });
				if (conflicts.length === 0) {
					if (failed.length === 0) emit("annotations:updated", { count: ids.length });
				} else {
					// Theirs is what's there - show it, and offer to put ours over it.
					remember(conflicts);
					const theirs = new Map(conflicts.map((c) => [c.id, c]));
					setAnnotations((current) =>
						current.map((a) => (theirs.has(a.id) ? { ...a, colour: theirs.get(a.id)!.colour, groupId: theirs.get(a.id)!.groupId } : a)),
					);
					addToast(bulkConflictMessage(conflicts, ids.length), "error", {
						duration: null,
						actions: [
							{ label: "Use mine for those", primary: true, onClick: () => updateMany([...left], patch) },
							{ label: "Keep theirs", onClick: () => {} },
						],
					});
				}
				if ("groupId" in patch) bumpRevision();
			}));
	};

	const deleteMany = (ids: string[]) => {
		if (!canEdit) {
			emit("collection:read-only");
			return null;
		}
		const wanted = new Set(ids);
		const removed = annotations.filter((a) => wanted.has(a.id));
		if (collectionId === null || removed.length === 0) return null;

		for (const a of removed) deletedIdsRef.current.add(a.id);
		setAnnotations((current) => current.filter((a) => !wanted.has(a.id)));
		setSelectedAnnotationId((current) => (current && wanted.has(current) ? null : current));
		setViewedAnnotationId((current) => (current && wanted.has(current) ? null : current));
		for (const a of removed) sendOp({ kind: "delete", entity: "annotation", id: a.id });

		const key = nextRemovalRef.current++;
		setRemovals((current) => [...current, { key, items: removed, settledAt: null }]);
		const { deleted, undo } = deleteAsOneChange(
			removed.map((a) => a.id),
			(batch, headers) =>
				saveFetch(`${baseUrl}/annotations/bulk-delete`, {
					method: "POST",
					headers,
					body: JSON.stringify({ collectionId, ids: batch }),
				}),
			(path) => saveFetch(`${baseUrl}${path}`, { method: "POST" }),
		);
		let undone = false;
		const undoDelete = (failed = false) => {
			if (undone) return;
			undone = true;
			undo()
				.then(() => {
					setRemovals((current) => current.filter((r) => r.key !== key));
					for (const a of removed) deletedIdsRef.current.delete(a.id);
					if (!isOpen(collectionId)) {
						if (failed) emit("annotations:deleted:error", { count: removed.length });
						else addToast("They're back in the collection you deleted them from", "success");
						return;
					}
					addRestored(removed);
					for (const a of removed) sendOp({ kind: "create", entity: "annotation", id: a.id, data: a });
					if (failed) emit("annotations:deleted:error", { count: removed.length });
				})
				// Stays up until it's tried again - they're off everyone's map, and
				// may still be saved.
				.catch(() => {
					undone = false;
					addToast(failed ? "Couldn't delete those annotations, or put them back" : "Couldn't bring those annotations back", "error", {
						duration: null,
						actions: [
							{ label: "Try again", primary: true, onClick: () => undoDelete(failed) },
							{ label: "Leave it", onClick: () => {} },
						],
					});
				});
		};
		deleted
			// Some batches may have gone in - restoring the change set puts those
			// back too, so it's all or nothing.
			.catch(() => undoDelete(true))
			.finally(() => {
				bumpRevision();
				const settledAt = revisionRef.current;
				setRemovals((current) => current.map((r) => (r.key === key ? { ...r, settledAt } : r)));
				// Every fetch made since has caught up well before this.
				setTimeout(() => setRemovals((current) => current.filter((r) => r.key !== key)), REMOVAL_KEEP_MS);
			});

		return () => undoDelete();
	};

	const markGrouped = (ids: string[], groupId: string) => {
		remember(ids.map((id) => ({ id, groupId })));
		const wanted = new Set(ids);
		setAnnotations((current) => current.map((a) => (wanted.has(a.id) ? { ...a, groupId } : a)));
		for (const id of ids) sendOp({ kind: "update", entity: "annotation", id, data: { groupId } });
	};

	const forgetGroup = useCallback((groupId: string) => {
		for (const [id, stored] of storedRef.current) if (stored.groupId === groupId) storedRef.current.set(id, { ...stored, groupId: null });
		setAnnotations((current) => current.map((a) => (a.groupId === groupId ? { ...a, groupId: null } : a)));
	}, []);

	// Text saves what its form has typed, worked out when its turn comes and
	// again if the store says it's behind (see ownText.ts). The colour goes with
	// what it was, so the store can tell a change of colour from one that's just
	// along for the ride - and, in a first change wins session, turn down one
	// that would replace someone else's (see editPolicy.ts). Everyone else is
	// told of the text once it's in, so what they've heard is always stored; a
	// colour goes out straight away under last change wins.
	const updateAnnotation = async (id: string, colour: string, text: TextEdit, changeSet?: string, options: SaveOptions = {}) => {
		let turnedDown = false;
		if (deletedIdsRef.current.has(id)) return { turnedDown };
		const afterSave = sendsAfterSave(editPolicy);
		const { label, notes } = text.next(options.everyones);
		const patch = { label, notes, colour };
		setAnnotations((current) => current.map((a) => (a.id === id ? { ...a, ...patch } : a)));
		emit("annotation:updated", { id, patch });
		const recolours = storedRef.current.get(id)?.colour !== colour;
		if (!afterSave && recolours) sendOp({ kind: "update", entity: "annotation", id, data: { colour } });
		await queueRef
			.current(id, () =>
				saveText(text, { ...options, always: recolours }, async (typed, typedIds) => {
					if (deletedIdsRef.current.has(id)) return { saved: null };
					const wasColour = storedRef.current.get(id)?.colour;
					const response = await saveFetch(`${baseUrl}/annotations/${id}`, {
						method: "PUT",
						headers: jsonHeaders(changeSet),
						body: JSON.stringify({ ...typed, colour, slideId, wasColour }),
					});
					if (response.status === 409) {
						const body: unknown = await response.json();
						const behind = readBehind(body);
						if (behind) {
							turnedDown = true;
							const at = textAt(response);
							remember([{ id, ...behind }], { at });
							return { behind, at };
						}
						const conflict = readConflict(body);
						if (conflict) showConflict(conflict, colour, text, changeSet);
						return { refused: true };
					}
					if (!response.ok) throw new Error(String(response.status));
					const saved = (await response.json()) as Annotation;
					const at = textAt(response);
					const now = { label: saved.label, notes: saved.notes ?? "" };
					const when = { at, ids: idsOf(now, typed, typedIds) };
					remember([saved], when);
					// What's there now - someone else's colour, if they got there
					// first and you weren't changing it.
					setAnnotations((current) => current.map((a) => (a.id === id ? { ...a, ...now, colour: saved.colour } : a)));
					const colourToo = afterSave ? { colour: saved.colour } : {};
					sendOp({ kind: "update", entity: "annotation", id, data: withWhen({ ...now, ...colourToo }, when) });
					return { saved, now, at };
				}),
			)
			.catch(() => {
				// The text stays as typed - the form still has it and its next save
				// tries again. A colour others were already sent goes back.
				if (recolours) putBack({ kind: "update", entity: "annotation", id, data: { colour } }, storedRef.current.get(id), !afterSave);
				if (!options.closing || !text.hasMore(options.everyones)) {
					emit("annotation:updated:error", { id, patch });
					return;
				}
				// Unless it's gone, when there isn't a next one. So what's shown is what's
				// stored, and the typing's kept for if they want to try again.
				const { wasLabel, wasNotes } = text.next(options.everyones);
				setAnnotations((current) => current.map((a) => (a.id === id ? { ...a, label: wasLabel, notes: wasNotes } : a)));
				emit("annotation:closing-save:error", { id, patch });
				addToast(`Couldn't save your last changes to "${wasLabel}"`, "error", {
					duration: null,
					actions: [
						{ label: "Try again", primary: true, onClick: () => void updateAnnotation(id, colour, text, changeSet, options) },
						{ label: "Discard" },
					],
				});
			});
		if (options.closing) bumpRevision();
		return { turnedDown };
	};

	// Like updateAnnotation, with the range it started from as its "was". Under
	// first come wins someone else's move first means theirs stays and the
	// toast offers to put it where you had it.
	const moveToSlices = (id: string, range: SliceRange, changeSet?: string) => {
		if (deletedIdsRef.current.has(id)) return;
		const afterSave = sendsAfterSave(editPolicy);
		setAnnotations((current) => current.map((a) => (a.id === id ? { ...a, ...range } : a)));
		if (!afterSave) sendOp({ kind: "update", entity: "annotation", id, data: range });
		queueRef
			.current(id, async () => {
				if (deletedIdsRef.current.has(id)) return;
				const stored = storedRef.current.get(id);
				const was = stored ? { sliceFrom: stored.sliceFrom ?? null, sliceTo: stored.sliceTo ?? null } : undefined;
				const response = await saveFetch(`${baseUrl}/annotations/${id}/slices`, {
					method: "PUT",
					headers: jsonHeaders(changeSet),
					body: JSON.stringify({ ...range, was }),
				});
				if (response.status === 409) {
					const conflict = readConflict(await response.json());
					if (conflict) showSlicesConflict(conflict, range, changeSet);
					return;
				}
				if (!response.ok) throw new Error(String(response.status));
				const saved = (await response.json()) as Annotation;
				remember([saved]);
				if (afterSave) sendOp({ kind: "update", entity: "annotation", id, data: { sliceFrom: saved.sliceFrom ?? null, sliceTo: saved.sliceTo ?? null } });
			})
			.catch(() => {
				putBack({ kind: "update", entity: "annotation", id, data: range }, storedRef.current.get(id), !afterSave);
				emit("annotation:updated:error", { id, patch: range });
			});
	};

	// Someone else moved it first: theirs is shown, and "Use mine" moves it again.
	const showSlicesConflict = (conflict: Conflict, range: SliceRange, changeSet?: string) => {
		const current = conflict.current as Partial<Annotation>;
		remember([{ ...current, id: conflict.id }]);
		const theirs = { sliceFrom: current.sliceFrom ?? null, sliceTo: current.sliceTo ?? null };
		setAnnotations((list) => list.map((a) => (a.id === conflict.id ? { ...a, ...theirs } : a)));
		const name = annotationsRef.current.find((a) => a.id === conflict.id)?.label || "this annotation";
		addToast(conflictMessage(conflict, name), "error", {
			duration: null,
			actions: [
				{ label: "Use mine", primary: true, onClick: () => moveToSlices(conflict.id, range, changeSet) },
				{ label: "Keep theirs", onClick: () => {} },
			],
		});
	};

	// Someone else changed the colour first. Theirs is what's there, so that's
	// what's shown; "Use mine" saves ours again over it. Any text that was with
	// it saves on its own.
	const showConflict = (conflict: Conflict, colour: string, text: TextEdit, changeSet?: string) => {
		const current = conflict.current as Partial<Annotation>;
		remember([{ ...current, id: conflict.id }]);
		setAnnotations((list) => list.map((a) => (a.id === conflict.id ? { ...a, colour: current.colour ?? a.colour } : a)));
		if (text.hasMore()) void updateAnnotation(conflict.id, current.colour ?? colour, text, changeSet);
		const name = annotationsRef.current.find((a) => a.id === conflict.id)?.label || "this annotation";
		addToast(conflictMessage(conflict, name), "error", {
			duration: null,
			actions: [
				{
					label: "Use mine",
					primary: true,
					onClick: () => {
						const now = annotationsRef.current.find((a) => a.id === conflict.id);
						if (now) void updateAnnotation(conflict.id, colour, new TextEdit({ label: now.label, notes: now.notes ?? "" }), changeSet);
					},
				},
				{ label: "Keep theirs", onClick: () => {} },
			],
		});
	};

	const deleteAnnotation = (id: string) => {
		const before = annotations.find((a) => a.id === id);
		deletedIdsRef.current.add(id);
		setAnnotations((current) => current.filter((a) => a.id !== id));
		setViewedAnnotationId((current) => (current === id ? null : current));
		emit("annotation:deleted", { id });
		sendOp({ kind: "delete", entity: "annotation", id });
		saveFetch(`${baseUrl}/annotations/${id}`, { method: "DELETE" })
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
			})
			.catch((error: unknown) => {
				// 404 is someone else deleting it first - gone either way, nothing to say.
				if (!deleteStillThere(failedStatus(error))) return;
				putBack({ kind: "delete", entity: "annotation", id }, before);
				emit("annotation:deleted:error", { id });
			})
			.finally(bumpRevision);
	};

	return (
		<AnnotationStoreContext.Provider
			value={{
				annotations,
				status,
				revision,
				baseUrl,
				total,
				mapFilter,
				savedClears,
				clearSaved,
				savedGoTo,
				goToSaved,
				setMapFilter,
				selectedAnnotationId,
				viewedAnnotationId,
				annotationsSource: annotationsSourceRef.current,
				addAnnotation,
				addImported,
				addRestored,
				reload,
				updateMany,
				deleteMany,
				markGrouped,
				forgetGroup,
				storedText,
				updateAnnotation,
				moveToSlices,
				deleteAnnotation,
				setSelectedAnnotationId,
				setViewedAnnotationId,
			}}
		>
			{children}
		</AnnotationStoreContext.Provider>
	);
}

function useAnnotationStoreContext(): AnnotationStoreContextValue {
	const context = useContext(AnnotationStoreContext);
	if (!context) {
		throw new Error("useAnnotationStoreContext must be used within an AnnotationStoreContextProvider");
	}
	return context;
}

export { AnnotationStoreContextProvider, useAnnotationStoreContext, UNDO_DELETE_MS };
export type { BulkPatch, MapFilter };
