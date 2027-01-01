import { useEffect, useMemo, useState } from "react";
import { useAnnotationGroupContext } from "../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useAuthContext } from "../../context/AuthContext";
import { useCellCountGroupContext } from "../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import type { Annotation } from "../../interfaces/Annotation";
import type { CellCount } from "../../interfaces/CellCount";
import Icon from "../../icons/Icon";
import chevronLeftSvg from "../../icons/chevron-left.svg?raw";
import useSavedPage from "../saved/useSavedPage";
import { slideTagApi, slidesText, type TagView } from "../gallery/slideTags";
import type { Staged } from "./messages";
import { LIST_TITLES, annotationText, cellCountText, matching, sendMenuItems, staged, type SendList } from "./attachable";
import { censorText } from "../../textFilter";

// How many of a list show at once - searching narrows the rest.
const SHOWN = 8;

interface SendMenuProps {
	// Sending this session's invite in its own chat would be asking people who
	// are already in it.
	offerInvite: boolean;
	onPick: (staged: Staged) => void;
	onClose: () => void;
}

interface Row {
	key: string;
	text: string;
	pick: Staged;
}

// Everything that can be sent: where you're looking, anything in the
// collection you're in - one annotation or count, a group of either, or all
// of it - slides with a tag, and an invite to a session you're hosting. The
// same things have Send where they're saved; this is for when you're already
// writing the message. What's in the collection is read when the message
// goes, not when it's picked.
function SendMenu({ offerInvite, onPick, onClose }: SendMenuProps) {
	const { session, collectionId, active } = useCollectionContext();
	const { source } = useImageViewerContext();
	const { currentViewport } = useRealtimeContext();
	const { groups: annotationGroups } = useAnnotationGroupContext();
	const { groups: cellCountGroups } = useCellCountGroupContext();
	const [list, setList] = useState<SendList | null>(null);
	const hosting = !!session && !session.ended && session.myRole === "owner";
	const chosen = (pick: Staged) => {
		onPick(pick);
		onClose();
	};

	const items = sendMenuItems({
		hasCollection: !!collectionId,
		canInvite: offerInvite && hosting,
		annotationGroups: annotationGroups.length,
		cellCountGroups: cellCountGroups.length,
	});

	if (list) return <PickList list={list} onPick={chosen} onBack={() => setList(null)} />;

	return (
		<div className="pn-menu ms-attach themed-scroll" role="menu" aria-label="Attach">
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					role="menuitem"
					className="ms-attach-item"
					disabled={!!item.off}
					onClick={() => {
						if (item.id === "area") {
							// Where you are now, not when it goes - you may move to write the message.
							const area = currentViewport();
							if (area) chosen({ label: "The area you're looking at", area, slideId: source.slideId });
						} else if (item.id === "invite" && session) {
							chosen({ label: `Invite to ${session.collectionName}`, invite: true });
						} else if (item.id === "collection") {
							chosen(staged.collection(active?.collectionName ?? null));
						} else if (item.id !== "invite") {
							setList(item.id);
						}
					}}
				>
					{item.label}
					{item.off && <span className="pn-meta ms-attach-why">{item.off}</span>}
				</button>
			))}
		</div>
	);
}

interface PickListProps {
	list: SendList;
	onPick: (pick: Staged) => void;
	onBack: () => void;
}

// One of the lists, searchable, a few at a time.
function PickList({ list, onPick, onBack }: PickListProps) {
	const [search, setSearch] = useState("");
	const { rows, total, status } = useRows(list, search);
	return (
		<div className="pn-menu ms-attach themed-scroll" role="menu" aria-label={LIST_TITLES[list]}>
			<div className="ms-attach-head">
				<button type="button" className="pn-ib" onClick={onBack} aria-label="Back to everything you can send">
					<Icon svg={chevronLeftSvg} size={16} />
				</button>
				<span className="ms-attach-title">{LIST_TITLES[list]}</span>
			</div>
			<input
				type="search"
				className="pn-field ms-attach-search"
				placeholder="Search"
				aria-label={`Search ${LIST_TITLES[list].toLowerCase()}`}
				value={search}
				autoFocus
				onChange={(e) => setSearch(e.target.value)}
			/>
			{status === "loading" && <p className="pn-meta ms-attach-note">Loading…</p>}
			{status === "error" && <p className="pn-meta ms-attach-note">Couldn't load these - try again.</p>}
			{status === "ready" && rows.length === 0 && (
				<p className="pn-meta ms-attach-note">{search.trim() ? "Nothing matches." : "Nothing here yet."}</p>
			)}
			{rows.map((row) => (
				<button
					key={row.key}
					type="button"
					role="menuitem"
					className="ms-attach-item ms-attach-row"
					title={censorText(row.text)}
					onClick={() => onPick(row.pick)}
				>
					{censorText(row.text)}
				</button>
			))}
			{total > rows.length && <p className="pn-meta ms-attach-note">{(total - rows.length).toLocaleString("en-GB")} more - search</p>}
		</div>
	);
}

// The rows for a list. Annotations and counts are a page from the store,
// searched there, since a collection can have thousands. Groups are what's
// loaded already, and tags are read when the list opens.
function useRows(list: SendList, search: string): { rows: Row[]; total: number; status: "loading" | "ready" | "error" } {
	const { collectionId } = useCollectionContext();
	const { baseUrl, revision: annotationRevision } = useAnnotationStoreContext();
	const { revision: cellCountRevision } = useCellCountStoreContext();
	const { groups: annotationGroups } = useAnnotationGroupContext();
	const { groups: cellCountGroups } = useCellCountGroupContext();
	const { authFetch } = useAuthContext();

	const annotations = useSavedPage<Annotation>({
		baseUrl,
		path: "annotations",
		collectionId: list === "annotations" ? collectionId : null,
		page: 0,
		pageSize: SHOWN,
		search,
		revision: annotationRevision,
	});
	const cellCounts = useSavedPage<CellCount>({
		baseUrl,
		path: "cellcounts",
		collectionId: list === "cellCounts" ? collectionId : null,
		page: 0,
		pageSize: SHOWN,
		search,
		revision: cellCountRevision,
	});

	const [tags, setTags] = useState<TagView[] | "error" | null>(null);
	useEffect(() => {
		if (list !== "tags") return;
		let cancelled = false;
		slideTagApi(authFetch, baseUrl)
			.list()
			.then((found) => !cancelled && setTags(found))
			.catch(() => !cancelled && setTags("error"));
		return () => {
			cancelled = true;
		};
	}, [list, authFetch, baseUrl]);

	return useMemo(() => {
		const fromGroups = (groups: { id: string; name: string }[], pick: (group: { id: string; name: string }) => Staged) => {
			const found = matching(groups, search, (group) => group.name);
			return {
				rows: found.slice(0, SHOWN).map((group) => ({ key: group.id, text: group.name, pick: pick(group) })),
				total: found.length,
				status: "ready" as const,
			};
		};
		switch (list) {
			case "annotations":
				return {
					rows: annotations.fetched.map((a) => ({ key: a.id, text: annotationText(a), pick: staged.annotation(a) })),
					total: annotations.total,
					status: annotations.status,
				};
			case "cellCounts":
				return {
					rows: cellCounts.fetched.map((c) => ({ key: c.id, text: cellCountText(c), pick: staged.cellCount(c) })),
					total: cellCounts.total,
					status: cellCounts.status,
				};
			case "annotationGroups":
				return fromGroups(annotationGroups, staged.annotationGroup);
			case "cellCountGroups":
				return fromGroups(cellCountGroups, staged.cellCountGroup);
			case "tags": {
				if (tags === null) return { rows: [], total: 0, status: "loading" as const };
				if (tags === "error") return { rows: [], total: 0, status: "error" as const };
				const found = matching(tags, search, (tag) => tag.tag);
				return {
					rows: found
						.slice(0, SHOWN)
						.map((tag) => ({ key: tag.tag, text: `${tag.tag} (${slidesText(tag.slideIds.length)})`, pick: staged.tag(tag) })),
					total: found.length,
					status: "ready" as const,
				};
			}
		}
	}, [list, search, annotations, cellCounts, annotationGroups, cellCountGroups, tags]);
}

export default SendMenu;
