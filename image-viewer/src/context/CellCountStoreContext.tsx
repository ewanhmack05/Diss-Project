import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CellCount } from "../interfaces/CellCount";
import { useImageViewerContext } from "./ImageViewerContext";
import { useEmitEvent } from "./EventContext";
import { useCollectionContext } from "./CollectionContext";
import { useRealtimeContext } from "./RealtimeContext";
import { useAuthContext } from "./AuthContext";
import { useToastContext } from "./ToastContext";
import { newId } from "../newId";
import { applyOp, isRollbackOp, type AnnotationOp } from "../components/realtime/realtime";
import { deleteStillThere, failedStatus, undoOp } from "../components/realtime/failedSave";
import { notStored } from "../components/realtime/quietLoad";
import { unsavedToast } from "../components/realtime/unsaved";
import { useOpenCollection } from "../components/realtime/useOpenCollection";
import { useQuietLoad } from "../components/realtime/useQuietLoad";
import { changedSince, mergeLoad } from "../components/annotation/freshLoad";
import { useSavedTotalAt } from "../components/saved/useSavedTotal";
import { jsonHeaders } from "../components/annotation/bulk";
import { oneAtATime } from "../components/realtime/editPolicy";
import { idsOf, readBehind, saveText, whatChanged, type SaveOptions, type TextEdit } from "../components/realtime/ownText";
import { StoredText, takeWhen, textAt, withWhen } from "../components/realtime/storedText";
import { NO_FILTERS } from "../components/saved/filters";
import { pageUrls } from "../components/saved/paging";
import { GroupPages } from "../components/cell-count-map/groupPages";
import { countsWantingDots, groupKey, limitTo } from "../components/cell-count-map/shownCounts";

type Status = "loading" | "ready" | "error";

// The counted facts a save also overwrites, besides the label and notes.
type CellCountFacts = Pick<CellCount, "withAnnotation" | "withRoi" | "count" | "dotSize">;

interface CellCountStoreContextValue {
	// Not every saved count - only the ones loaded so far: the newest, the
	// Saved list's pages as you go through them, your own new ones and
	// anything arriving live. Ones from annotation-store's list come without
	// their dots (dots: null) - those load only for the count viewed on the
	// map. A count's dots can run to megabytes.
	cellCounts: CellCount[];
	status: Status;
	// Same as AnnotationStoreContext's - the Saved list refetches its page on it.
	revision: number;
	// How many cell counts the collection has, from annotation-store - null until
	// it's known. For the Saved tab's label.
	total: number | null;
	// The Saved list's own unfiltered /total, so the label keeps up with
	// anything that wrote to annotation-store without telling realtime.
	seenTotal: (total: number, at: number, asked: number) => void;
	wasDeleted: (id: string) => boolean;
	// annotation-store's address, for the Saved list's own paged reads.
	baseUrl: string;
	// Adds a page's counts to cellCounts, so viewing or editing one finds it.
	rememberCellCounts: (cellCounts: CellCount[]) => void;
	selectedCellCountId: string | null;
	viewedCellCountId: string | null;
	addCellCount: (cellCount: CellCount) => void;
	// Already saved by a GeoJSON import - see collections/useCollectionFiles.
	addImported: (cellCounts: CellCount[]) => void;
	// Put back by a restore, without their dots - shown again, here only.
	// Whoever restored them tells everyone else.
	addRestored: (cellCounts: CellCount[], at?: number) => void;
	// Loads the lot again, after the whole collection's been put back.
	reload: () => void;
	// The same as AnnotationStoreContext's, with the facts in place of a colour.
	storedText: StoredText;
	updateCellCount: (id: string, facts: CellCountFacts, text: TextEdit, changeSet?: string, options?: SaveOptions) => Promise<{ turnedDown: boolean }>;
	// Local only, no request - for groups. markGrouped also tells everyone else,
	// after annotation-store has already moved them; forgetGroup is for a group
	// that's gone or was merged into another, which everyone hears about
	// themselves. theirGroups is what someone else moved them to first.
	markGrouped: (ids: string[], groupId: string | null) => void;
	forgetGroup: (groupId: string, into?: string | null) => void;
	theirGroups: (groups: { id: string; groupId: string | null }[]) => void;
	deleteCellCount: (id: string) => void;
	setSelectedCellCountId: (id: string | null) => void;
	setViewedCellCountId: (id: string | null) => void;
	// Groups whose counts are all on the map at once - a group id, or NO_GROUP
	// (components/saved/filters) for counts in none. Yours alone, and empty
	// again in another collection.
	shownGroups: ReadonlySet<string>;
	toggleShownGroup: (key: string) => void;
	// Shown groups still fetching their counts or their dots.
	loadingGroups: ReadonlySet<string>;
}

const EMPTY: ReadonlySet<string> = new Set();
// annotation-store's MaxTake.
const GROUP_PAGE = 500;
// Dots can be megabytes each - a shown group fetches them a few at a time.
const DOTS_AT_ONCE = 4;

const CellCountStoreContext = createContext<CellCountStoreContextValue | null>(null);

interface CellCountStoreContextProviderProps {
	baseUrl: string;
	children: ReactNode;
}

// Mirrors AnnotationStoreContext - same slide-scoped optimistic-write
// pattern against the same annotation-store service, just a different
// endpoint. Unlike annotations it doesn't load everything up front - only
// the newest count, then whatever's paged through or asked for. No OL
// feature source here (unlike annotations, cell counts aren't drawn on the
// map), so there's nothing to keep in sync beyond this state itself.
function CellCountStoreContextProvider({ baseUrl, children }: CellCountStoreContextProviderProps) {
	const { source } = useImageViewerContext();
	const { slideId } = source;
	const emit = useEmitEvent();
	const { collectionId, personalCollectionId, status: collectionStatus, canEdit, reopened } = useCollectionContext();
	const { onOp } = useRealtimeContext();
	const { isOpen, sendOp, sendOpFor } = useOpenCollection();
	const { authFetch, user } = useAuthContext();
	const { addToast } = useToastContext();

	const [cellCounts, setCellCounts] = useState<CellCount[]>([]);
	const [status, setStatus] = useState<Status>("loading");
	const [selectedCellCountId, setSelectedCellCountId] = useState<string | null>(null);
	const [viewedCellCountId, setViewedCellCountId] = useState<string | null>(null);
	const [revision, setRevision] = useState(0);
	const { total, seen: seenTotal } = useSavedTotalAt(baseUrl, "cellcounts", collectionId, revision);
	const bumpRevision = () => setRevision((current) => current + 1);
	const wasDeleted = useCallback((id: string) => deletedIdsRef.current.has(id), []);
	// Ids being fetched by ensureCellCountDots, so asking twice fetches once.
	const ensuringRef = useRef(new Map<string, Promise<boolean>>());
	// Same as AnnotationStoreContext - a form closing because its count was
	// deleted mustn't then PUT its last autosave to something that's gone.
	const deletedIdsRef = useRef(new Set<string>());
	const loadedForRef = useRef<string | null>(null);
	// What's loaded right now, for what runs later or shouldn't change
	// identity every time a count is added.
	const cellCountsRef = useRef(cellCounts);
	const collectionIdRef = useRef(collectionId);
	useEffect(() => {
		collectionIdRef.current = collectionId;
	}, [collectionId]);
	useEffect(() => {
		cellCountsRef.current = cellCounts;
	}, [cellCounts]);
	const [storedText] = useState(() => new StoredText());
	// Saves to one count one at a time - see oneAtATime.
	const queueRef = useRef(oneAtATime());
	// Same as AnnotationStoreContext - the whole collection was put back. The
	// Saved list loads its own pages again from the revision.
	const [reloads, setReloads] = useState(0);
	// Every page of the groups shown on the map - see where it's used below.
	const [groupPages] = useState(() => new GroupPages());
	const reload = useCallback(() => {
		storedText.collectionPutBack();
		deletedIdsRef.current.clear();
		loadedForRef.current = null;
		groupPages.forget();
		setSelectedCellCountId(null);
		setViewedCellCountId(null);
		setReloads((current) => current + 1);
		setRevision((current) => current + 1);
	}, [storedText, groupPages]);

	// Anything changed while it was dormant - see CollectionContext's reopened.
	useEffect(() => {
		if (reopened) reload();
	}, [reopened, reload]);

	useEffect(() => {
		let cancelled = false;

		if (collectionId === null) {
			setStatus(collectionStatus === "error" ? "error" : "loading");
			setCellCounts([]);
			loadedForRef.current = null;
			return;
		}

		// Another collection's counts don't carry over. Only on an actual
		// change - this also reruns when sign-in hands out a new authFetch.
		if (loadedForRef.current !== collectionId) {
			setCellCounts([]);
			loadedForRef.current = collectionId;
		}
		setStatus("loading");

		// Just the newest, for the counter's "Recent" card. The Saved list loads
		// its own pages.
		authFetch(`${baseUrl}/cellcounts?collectionId=${encodeURIComponent(collectionId)}&take=1`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<CellCount[]>;
			})
			.then((data) => {
				if (cancelled) return;
				// Merged rather than set - the Saved list may have loaded a page
				// already.
				setCellCounts((current) => [...current, ...data.filter((c) => !current.some((known) => known.id === c.id))]);
				setStatus("ready");
			})
			.catch(() => {
				if (!cancelled) {
					setStatus("error");
					emit("cellcounts:load-error", { slideId });
				}
			});

		return () => {
			cancelled = true;
		};
	}, [baseUrl, slideId, collectionId, collectionStatus, emit, authFetch, reloads]);

	// Same as AnnotationStoreContext's. The list has no dots in it, so a count
	// keeps the ones it has - they and the box never change once it's saved.
	const saveFetch = useQuietLoad<CellCount>({
		url: `${baseUrl}/cellcounts`,
		collectionId,
		rowsRef: cellCountsRef,
		loadedIdRef: loadedForRef,
		onLoaded: (loaded, started) => {
			const changed = changedSince(started, cellCountsRef.current);
			const stored = loaded.filter((c) => !changed.has(c.id));
			const gone = new Set(notStored(loaded, started, cellCountsRef.current));
			storedText.remember(stored);
			for (const { id } of stored) deletedIdsRef.current.delete(id);
			for (const id of gone) deletedIdsRef.current.add(id);
			const was = new Map(started.map((c) => [c.id, c]));
			const withDots = loaded.map((c) => {
				const old = was.get(c.id);
				return old ? { ...c, dots: old.dots, regionOfInterest: old.regionOfInterest } : c;
			});
			setCellCounts((current) => mergeLoad(withDots, started, current));
			setSelectedCellCountId((current) => (current && gone.has(current) ? null : current));
			setViewedCellCountId((current) => (current && gone.has(current) ? null : current));
			setRevision((current) => current + 1);
		},
	});

	// Same as AnnotationStoreContext - mirror someone else's change.
	useEffect(
		() =>
			onOp(({ op: sent }) => {
				const { op, when } = takeWhen(sent);
				if (isRollbackOp(op)) reload();
				if (op.entity !== "cellCount") return;
				if (op.kind === "delete") deletedIdsRef.current.add(op.id);
				// Put back by someone else.
				if (op.kind === "create") deletedIdsRef.current.delete(op.id);
				const data =
					op.data && typeof op.data === "object" ? storedText.remember([{ ...(op.data as Partial<CellCount>), id: op.id }], when)[0] : op.data;
				setCellCounts((current) => applyOp(current, { ...op, data }));
				if (op.kind === "delete") {
					setSelectedCellCountId((current) => (current === op.id ? null : current));
					setViewedCellCountId((current) => (current === op.id ? null : current));
				}
				if (op.kind !== "update") setRevision((current) => current + 1);
			}),
		[onOp, reload, storedText],
	);

	// The same as AnnotationStoreContext's putBack - a turned down save, put
	// back here and for everyone else.
	const putBack = (op: AnnotationOp, before?: object | null, from = collectionId) => {
		const back = undoOp(op, before);
		if (!back) return;
		if (back.kind === "create") deletedIdsRef.current.delete(back.id);
		if (!isOpen(from)) return;
		if (back.kind === "delete") {
			deletedIdsRef.current.add(back.id);
			setSelectedCellCountId((current) => (current === back.id ? null : current));
			setViewedCellCountId((current) => (current === back.id ? null : current));
		}
		setCellCounts((current) => applyOp(current, back));
		sendOpFor(from)(back);
	};

	const addCellCount = (unstamped: CellCount) => {
		// Shows who saved it straight away - annotation-store sets the same from the token.
		const cellCount = { ...unstamped, createdById: user.id, createdByName: user.name };
		// Same reasoning as AnnotationStoreContext.addAnnotation - counting can
		// start and finish before collectionId resolves, or after you've been made
		// view only.
		if (collectionId === null || !canEdit) keepUnsaved(cellCount, collectionId, collectionId !== null);
		else saveNew(cellCount, collectionId);
	};

	// The same as AnnotationStoreContext's.
	const keepUnsaved = (cellCount: CellCount, into: string | null, viewOnly: boolean) => {
		emit("cellcount:created:error", cellCount);
		const { message, options } = unsavedToast({
			name: `"${cellCount.label}" and its count of ${cellCount.count}`,
			viewOnly,
			retry: () => {
				const to = into ?? collectionIdRef.current;
				if (to === null) keepUnsaved(cellCount, null, false);
				else saveNew(cellCount, to);
			},
			saveToOwn:
				personalCollectionId !== null && into !== null && into !== personalCollectionId
					? () =>
							saveNew(
								{ ...cellCount, id: newId(), groupId: null, regionOfInterest: cellCount.regionOfInterest && { ...cellCount.regionOfInterest, id: newId() } },
								personalCollectionId,
							)
					: undefined,
		});
		addToast(message, "error", options);
	};

	const saveNew = (cellCount: CellCount, into: string) => {
		if (isOpen(into)) {
			deletedIdsRef.current.delete(cellCount.id);
			setCellCounts((current) => [...current, cellCount]);
			emit("cellcount:created", cellCount);
			sendOpFor(into)({ kind: "create", entity: "cellCount", id: cellCount.id, data: cellCount });
		}
		saveFetch(`${baseUrl}/cellcounts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...cellCount, collectionId: into }),
		})
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				if (!isOpen(into)) addToast(into === personalCollectionId ? `"${cellCount.label}" is in your own collection` : `"${cellCount.label}" is saved`, "success");
			})
			.catch((error: unknown) => {
				putBack({ kind: "create", entity: "cellCount", id: cellCount.id }, null, into);
				keepUnsaved(cellCount, into, failedStatus(error) === 403);
			})
			.finally(bumpRevision);
	};

	// Already saved, all together, by an import - same as
	// AnnotationStoreContext's addImported.
	const addImported = (imported: CellCount[]) => {
		if (imported.length === 0) return;
		setCellCounts((current) => [...current, ...imported]);
		for (const cellCount of imported) sendOp({ kind: "create", entity: "cellCount", id: cellCount.id, data: cellCount });
		bumpRevision();
	};

	const addRestored = (restored: CellCount[], at?: number) => {
		if (restored.length === 0) return;
		storedText.remember(restored, { at, putBack: true });
		for (const c of restored) deletedIdsRef.current.delete(c.id);
		const byId = new Map(restored.map((c) => [c.id, c]));
		setCellCounts((current) => [
			// One already here keeps the dots it has - the store's answer leaves them out.
			...current.map((c) => {
				const back = byId.get(c.id);
				return back ? { ...c, ...back, dots: c.dots } : c;
			}),
			...restored.filter((c) => !current.some((known) => known.id === c.id)),
		]);
		bumpRevision();
	};

	const markGrouped = (ids: string[], groupId: string | null) => {
		if (ids.length === 0) return;
		const wanted = new Set(ids);
		setCellCounts((current) => current.map((c) => (wanted.has(c.id) ? { ...c, groupId } : c)));
		for (const id of ids) sendOp({ kind: "update", entity: "cellCount", id, data: { groupId } });
		bumpRevision();
	};

	const forgetGroup = useCallback((groupId: string, into: string | null = null) => {
		setCellCounts((current) => current.map((c) => (c.groupId === groupId ? { ...c, groupId: into } : c)));
		setRevision((current) => current + 1);
	}, []);

	const theirGroups = useCallback((groups: { id: string; groupId: string | null }[]) => {
		const byId = new Map(groups.map((g) => [g.id, g.groupId]));
		setCellCounts((current) => current.map((c) => (byId.has(c.id) ? { ...c, groupId: byId.get(c.id) } : c)));
	}, []);

	// The same as AnnotationStoreContext's updateAnnotation. annotation-store's PUT
	// replaces the facts too, so they go as they are.
	const updateCellCount = async (id: string, facts: CellCountFacts, text: TextEdit, changeSet?: string, options: SaveOptions = {}) => {
		let turnedDown = false;
		if (deletedIdsRef.current.has(id)) return { turnedDown };
		const { label, notes } = text.next(options.everyones);
		const patch = { ...facts, label, notes };
		setCellCounts((current) => current.map((c) => (c.id === id ? { ...c, ...patch } : c)));
		emit("cellcount:updated", { id, patch });
		await queueRef
			.current(id, () =>
				saveText(text, options, async (typed, typedIds) => {
					if (deletedIdsRef.current.has(id)) return { saved: null };
					const response = await saveFetch(`${baseUrl}/cellcounts/${id}`, {
						method: "PUT",
						headers: jsonHeaders(changeSet),
						body: JSON.stringify({ ...facts, ...typed, slideId }),
					});
					if (response.status === 409) {
						const behind = readBehind(await response.json());
						if (!behind) throw new Error("409");
						turnedDown = true;
						const at = textAt(response);
						storedText.remember([{ id, ...behind }], { at });
						return { behind, at };
					}
					if (!response.ok) throw new Error(String(response.status));
					// Not read back - the answer has the dots in it.
					const now = whatChanged(typed);
					const at = textAt(response);
					const when = { at, ids: idsOf(now, typed, typedIds) };
					storedText.remember([{ id, ...now }], when);
					setCellCounts((current) => current.map((c) => (c.id === id ? { ...c, ...now } : c)));
					sendOp({ kind: "update", entity: "cellCount", id, data: withWhen(now, when) });
					return { saved: null, now, at };
				}),
			)
			// Nobody else was told yet, and the form still has it - its next save
			// tries again.
			.catch(() => {
				if (!options.closing || !text.hasMore(options.everyones)) {
					emit("cellcount:updated:error", { id, patch });
					return;
				}
				// Unless it's gone - see AnnotationStoreContext's.
				const { wasLabel, wasNotes } = text.next(options.everyones);
				setCellCounts((current) => current.map((c) => (c.id === id ? { ...c, label: wasLabel, notes: wasNotes } : c)));
				emit("cellcount:closing-save:error", { id, patch });
				addToast(`Couldn't save your last changes to "${wasLabel}"`, "error", {
					duration: null,
					actions: [
						{ label: "Try again", primary: true, onClick: () => void updateCellCount(id, facts, text, changeSet, options) },
						{ label: "Discard" },
					],
				});
			});
		// For a timeline opened from the form.
		if (options.closing) bumpRevision();
		return { turnedDown };
	};

	const deleteCellCount = (id: string) => {
		const before = cellCounts.find((c) => c.id === id);
		deletedIdsRef.current.add(id);
		setCellCounts((current) => current.filter((c) => c.id !== id));
		emit("cellcount:deleted", { id });
		sendOp({ kind: "delete", entity: "cellCount", id });
		saveFetch(`${baseUrl}/cellcounts/${id}`, { method: "DELETE" })
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
			})
			.catch((error: unknown) => {
				// 404 is someone else deleting it first - gone either way, nothing to say.
				if (!deleteStillThere(failedStatus(error))) return;
				putBack({ kind: "delete", entity: "cellCount", id }, before);
				emit("cellcount:deleted:error", { id });
			})
			.finally(bumpRevision);
	};

	// Counts already here keep their own copy - it has any edit made since
	// the page was fetched.
	const rememberCellCounts = useCallback((fetched: CellCount[]) => {
		setCellCounts((current) => {
			const known = new Set(current.map((c) => c.id));
			const fresh = fetched.filter((c) => !known.has(c.id) && !deletedIdsRef.current.has(c.id));
			return fresh.length === 0 ? current : [...current, ...fresh];
		});
	}, []);

	// A count's dots, fetched by id if they aren't here - the whole count,
	// if you've never paged to it, e.g. following a host who's viewing it.
	// The fetched count takes the place of the dot-less one from the list,
	// keeping any edit made since.
	// False if the fetch failed.
	const ensureCellCountDots = useCallback(
		(id: string): Promise<boolean> => {
			const known = cellCountsRef.current.find((c) => c.id === id);
			if (known && known.dots !== null) return Promise.resolve(true);
			if (deletedIdsRef.current.has(id)) return Promise.resolve(true);
			const already = ensuringRef.current.get(id);
			if (already) return already;
			const fetching = authFetch(`${baseUrl}/cellcounts/${encodeURIComponent(id)}`)
				.then((response) => {
					if (!response.ok) throw new Error(String(response.status));
					return response.json() as Promise<CellCount>;
				})
				.then((full) => {
					if (deletedIdsRef.current.has(id)) return true;
					setCellCounts((current) =>
						current.some((c) => c.id === id) ? current.map((c) => (c.id === id ? { ...full, ...c, dots: full.dots } : c)) : [...current, full],
					);
					return true;
				})
				.catch(() => {
					emit("cellcount:load-error", { id });
					return false;
				})
				.finally(() => ensuringRef.current.delete(id));
			ensuringRef.current.set(id, fetching);
			return fetching;
		},
		[authFetch, baseUrl, emit],
	);

	// Only counts on the map need their dots - the list and the edit form
	// make do with the summary. Whoever picked it: following a host can land
	// on a count you've never paged to.
	useEffect(() => {
		if (viewedCellCountId) ensureCellCountDots(viewedCellCountId);
	}, [viewedCellCountId, ensureCellCountDots]);

	// Reset while rendering, same as LayersContext - another collection's
	// groups don't carry over.
	const [shown, setShown] = useState<{ collectionId: string | null; keys: ReadonlySet<string> }>({ collectionId, keys: EMPTY });
	if (shown.collectionId !== collectionId) setShown({ collectionId, keys: EMPTY });
	const shownGroups = shown.collectionId === collectionId ? shown.keys : EMPTY;
	// Ids whose dots wouldn't load for a shown group - not asked for again
	// until a group is shown or hidden.
	const [failedDots, setFailedDots] = useState<ReadonlySet<string>>(EMPTY);
	const toggleShownGroup = useCallback(
		(key: string) => {
			setShown((current) => {
				const keys = new Set(current.collectionId === collectionId ? current.keys : EMPTY);
				if (!keys.delete(key)) keys.add(key);
				return { collectionId, keys };
			});
			setFailedDots(EMPTY);
		},
		[collectionId],
	);

	// A shown group's counts, every page of them. Most won't have been paged
	// to in the Saved list. Kept per key so showing another group doesn't
	// fetch this one again; hiding it stops it.
	const [pagesLoading, setPagesLoading] = useState<ReadonlySet<string>>(EMPTY);
	useEffect(() => {
		for (const [key, run] of groupPages.show(collectionId === null ? EMPTY : shownGroups)) {
			setPagesLoading((current) => new Set(current).add(key));
			const groups = { ...NO_FILTERS, groups: [key] };
			(async () => {
				for (let page = 0; ; page++) {
					const response = await authFetch(pageUrls(baseUrl, "cellcounts", collectionId!, page, GROUP_PAGE, "", groups).page);
					if (!response.ok) throw new Error(String(response.status));
					const counts = (await response.json()) as CellCount[];
					if (run.cancelled) return;
					rememberCellCounts(counts);
					if (counts.length < GROUP_PAGE) return;
				}
			})()
				.catch(() => {
					if (!run.cancelled) emit("cellcounts:load-error", { slideId });
				})
				.finally(() => {
					if (groupPages.replaced(key, run)) return;
					setPagesLoading((current) => {
						const next = new Set(current);
						next.delete(key);
						return next;
					});
				});
		}
	}, [shownGroups, collectionId, authFetch, baseUrl, rememberCellCounts, emit, slideId, groupPages, reloads]);

	// Dots for every count in a shown group - fetched pages, but also a count
	// moved into the group, a new save or one arriving live.
	const shownGroupsRef = useRef(shownGroups);
	useEffect(() => {
		shownGroupsRef.current = shownGroups;
	}, [shownGroups]);
	const [queueDots] = useState(() => limitTo(DOTS_AT_ONCE));
	const queuedRef = useRef(new Set<string>());
	const wantingDots = useMemo(() => countsWantingDots(cellCounts, shownGroups, failedDots), [cellCounts, shownGroups, failedDots]);
	useEffect(() => {
		for (const { id } of wantingDots) {
			if (queuedRef.current.has(id)) continue;
			queuedRef.current.add(id);
			queueDots(async () => {
				// Hidden again, moved out or loaded some other way while it waited.
				const now = cellCountsRef.current.find((c) => c.id === id);
				const wanted = !!now && now.dots === null && shownGroupsRef.current.has(groupKey(now));
				const got = !wanted || (await ensureCellCountDots(id));
				queuedRef.current.delete(id);
				if (!got) setFailedDots((current) => new Set(current).add(id));
			});
		}
	}, [wantingDots, queueDots, ensureCellCountDots]);

	const loadingGroups = useMemo(() => {
		const keys = new Set([...pagesLoading].filter((key) => shownGroups.has(key)));
		for (const c of wantingDots) keys.add(groupKey(c));
		return keys.size === 0 ? EMPTY : keys;
	}, [pagesLoading, shownGroups, wantingDots]);

	return (
		<CellCountStoreContext.Provider
			value={{
				cellCounts,
				status,
				revision,
				wasDeleted,
				baseUrl,
				total,
				seenTotal,
				rememberCellCounts,
				selectedCellCountId,
				viewedCellCountId,
				addCellCount,
				addImported,
				addRestored,
				reload,
				storedText,
				updateCellCount,
				markGrouped,
				forgetGroup,
				theirGroups,
				deleteCellCount,
				setSelectedCellCountId,
				setViewedCellCountId,
				shownGroups,
				toggleShownGroup,
				loadingGroups,
			}}
		>
			{children}
		</CellCountStoreContext.Provider>
	);
}

function useCellCountStoreContext(): CellCountStoreContextValue {
	const context = useContext(CellCountStoreContext);
	if (!context) {
		throw new Error("useCellCountStoreContext must be used within a CellCountStoreContextProvider");
	}
	return context;
}

export { CellCountStoreContextProvider, useCellCountStoreContext };
export type { CellCountFacts };
