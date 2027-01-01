import { useEffect, useRef, useState } from "react";
import { useCollectionContext, type Collection } from "../../context/CollectionContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useCellCountStoreContext } from "../../context/CellCountStoreContext";
import { useEmitEvent } from "../../context/EventContext";
import { useToastContext } from "../../context/ToastContext";
import { usePresenceContext } from "../../context/PresenceContext";
import { PanelActions, PanelLead, usePanelLayout } from "../panel/PanelContext";
import Icon from "../../icons/Icon";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import { parseImport, type ParsedImport } from "./collectionGeoJson";
import { useCollectionFiles } from "./useCollectionFiles";
import ImportPreview from "./ImportPreview";
import UserCollection from "./user-collection/UserCollection";
import SharedCollectionList from "./shared-collection/SharedCollectionList";
import HistoryList from "./history/HistoryList";
import OnTheMapTab from "./map/OnTheMapTab";
import { splitSessions } from "./shared-collection/sessions";
import { censorText } from "../../textFilter";
import "./CollectionsPanel.css";

type CollectionsTab = "map" | "collections" | "history";

const TAB_NAMES: Record<CollectionsTab, string> = { map: "On the map", collections: "Collections", history: "History" };

interface PendingImport {
	target: Collection;
	fileName: string;
	parsed: ParsedImport;
}

// Where you're looking, when it isn't your own.
function ShowingNote({ active }: { active: Collection }) {
	const { leaveSession, dormant, reopen } = useCollectionContext();
	const { busySessions } = usePresenceContext();
	const readOnly = active.myRole === "viewer" || !!active.ended || dormant;
	// Someone's gone back in since you opened it to look.
	const someoneIn = dormant && busySessions?.has(active.collectionId);
	return (
		<div className="co-showing">
			<p className="pn-note">
				<span>
					Showing <strong>{censorText(active.collectionName)}</strong>
					{dormant ? (someoneIn ? " - someone's in it." : " - nobody's in it, read-only.") : readOnly ? " - read-only." : ""}
				</span>
			</p>
			{dormant && (someoneIn || active.myRole === "owner") && (
				<button type="button" className="pn-btn pn-btn-primary" onClick={reopen}>
					{someoneIn ? "Rejoin" : "Reopen"}
				</button>
			)}
			<button type="button" className="pn-btn" onClick={leaveSession}>
				Back to mine
			</button>
		</div>
	);
}

// On the map: the one you're in, how much of it is showing, and a chip per
// person and group to show or hide (see docs/layers.md). Collections: your
// own, the sessions you're in, and anyone else's they've shared - how much is
// in each, and moving between them. History: every change made in the one
// you're in, and putting back what a change deleted.
// Any of them can be exported as GeoJSON, and a file imported into any you
// can edit.
function CollectionsPanel() {
	const { status, collections, personalCollectionId, active, refresh } = useCollectionContext();
	const { revision: annotationRevision } = useAnnotationStoreContext();
	const { revision: cellCountRevision } = useCellCountStoreContext();
	const { exportCollection } = useCollectionFiles();
	const emit = useEmitEvent();
	const { addToast } = useToastContext();
	const [pending, setPending] = useState<PendingImport | null>(null);
	// Kept here rather than in the toolbar's context, like RealTime's - it's
	// your own, so Present doesn't follow the host's.
	const [tab, setTab] = useState<CollectionsTab>("map");
	// Ended sessions are folded away unless asked for.
	const [endedOpen, setEndedOpen] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const importTargetRef = useRef<Collection | null>(null);
	// Docked along the top or bottom, the tabs sit in the header to save height.
	const layout = usePanelLayout();
	const wide = layout.startsWith("wide");

	// Counts are kept up to date while it's open - as things are added or
	// deleted, and for anyone who's started sharing since.
	useEffect(() => {
		refresh();
	}, [refresh, annotationRevision, cellCountRevision]);

	const startExport = (collection: Collection) =>
		exportCollection(collection.collectionId)
			.then(() => emit("collection:exported", { collectionId: collection.collectionId }))
			.catch(() => emit("collection:export-error", { collectionId: collection.collectionId }));

	const startImport = (collection: Collection) => {
		importTargetRef.current = collection;
		fileInputRef.current?.click();
	};

	const readFile = async (file: File) => {
		const target = importTargetRef.current;
		if (!target) return;
		try {
			setPending({ target, fileName: file.name, parsed: parseImport(await file.text()) });
		} catch (error) {
			addToast(error instanceof Error ? error.message : "Couldn't read that file", "error");
		}
	};

	if (pending) return <ImportPreview {...pending} onDone={() => setPending(null)} />;

	const mine = collections.find((c) => c.collectionId === personalCollectionId);
	const { live, ended } = splitSessions(collections.filter((c) => c.kind === "session"));
	const others = collections.filter((c) => c.kind === "personal" && c.collectionId !== personalCollectionId);
	const activeId = active?.collectionId ?? null;
	// Open while you're looking at one, so its row's there to see.
	const showEnded = endedOpen || ended.some((c) => c.collectionId === activeId);

	let body;
	if (status !== "ready") {
		body = <p className="pn-empty">{status === "error" ? "Couldn't load collections." : "Loading…"}</p>;
	} else if (tab === "map") {
		body = <OnTheMapTab onSwitch={() => setTab("collections")} onExport={startExport} onImport={startImport} />;
	} else if (tab === "history") {
		// Keyed so moving collection starts back on the first page.
		body = active ? <HistoryList key={active.collectionId} collection={active} /> : null;
	} else {
		body = (
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec co-sec" aria-label="Your own">
					<h3 className="pn-sec-h">Your own</h3>
					{mine && (
						<UserCollection
							collection={mine}
							here={activeId === mine.collectionId}
							onExport={() => startExport(mine)}
							onImport={() => startImport(mine)}
						/>
					)}
				</section>

				<section className="pn-col pn-sec co-sec" aria-label="Sessions">
					<h3 className="pn-sec-h">
						Sessions <span className="pn-count">{live.length}</span>
					</h3>
					{live.length > 0 ? (
						<SharedCollectionList collections={live} activeId={activeId} onExport={startExport} onImport={startImport} />
					) : (
						<p className="pn-meta co-empty">{ended.length > 0 ? "None going." : "Start or join one in Collaboration."}</p>
					)}
					{ended.length > 0 && (
						<>
							<h3 className="pn-sec-h co-ended-h">
								<button type="button" className="pn-fold" aria-expanded={showEnded} onClick={() => setEndedOpen((open) => !open)}>
									<Icon svg={showEnded ? chevronDownSvg : chevronRightSvg} size={10} />
									Ended <span className="pn-count">{ended.length}</span>
								</button>
							</h3>
							{showEnded && <SharedCollectionList collections={ended} activeId={activeId} onExport={startExport} onImport={startImport} />}
						</>
					)}
				</section>

				<section className="pn-col pn-sec co-sec" aria-label="Shared with you">
					<h3 className="pn-sec-h">
						Shared with you <span className="pn-count">{others.length}</span>
					</h3>
					{others.length > 0 ? (
						<SharedCollectionList collections={others} activeId={activeId} onExport={startExport} onImport={startImport} />
					) : (
						<p className="pn-meta co-empty">Nobody's shared one yet.</p>
					)}
				</section>
			</div>
		);
	}

	const tabs = (
		<div className="pn-seg co-tabs" role="group" aria-label="Collections">
			{(["map", "collections", "history"] as const).map((option) => (
				<button key={option} type="button" aria-pressed={tab === option} onClick={() => setTab(option)}>
					{TAB_NAMES[option]}
				</button>
			))}
		</div>
	);

	// On the map says where you are itself, with Switch for the way back.
	const showing = status === "ready" && tab !== "map" && active && active.collectionId !== personalCollectionId && <ShowingNote active={active} />;

	return (
		<div className="co-panel">
			<input
				ref={fileInputRef}
				type="file"
				accept=".geojson,.json,application/geo+json,application/json"
				hidden
				onChange={(e) => {
					const file = e.target.files?.[0];
					// Cleared so picking the same file again still fires.
					e.target.value = "";
					if (file) readFile(file);
				}}
			/>
			{wide ? <PanelActions>{tabs}</PanelActions> : tabs}
			{showing && layout === "wide-full" ? <PanelLead>{showing}</PanelLead> : showing}
			{body}
		</div>
	);
}

export default CollectionsPanel;
