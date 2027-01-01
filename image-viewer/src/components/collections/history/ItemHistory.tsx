import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthContext } from "../../../context/AuthContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useCollectionContext } from "../../../context/CollectionContext";
import { useToastContext } from "../../../context/ToastContext";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import SavedPager from "../../saved/SavedPager";
import { dayHeading, formatFullDate, formatTime, timeAgo } from "../../saved/savedDates";
import ChangeIcon from "./ChangeIcon";
import ChangeLineItem from "./ChangeLines";
import type { ChangeLine } from "./changes";
import { byDay, initials } from "./history";
import {
	asLines,
	canGoBack,
	deletedVersion,
	goBackNote,
	isNow,
	previewPath,
	timelinePath,
	versionKind,
	versionText,
	versionTitle,
	type Item,
	type ItemPreview,
	type ItemTimeline,
	type ItemVersion,
} from "./itemVersions";
import useGoBackItem from "./useGoBackItem";
import { censorText } from "../../../textFilter";
import "../CollectionsPanel.css";
import "./HistoryList.css";

const PAGE_SIZE = 20;

type Loaded<T> = { status: "loading" } | { status: "error" } | { status: "ready"; result: T };

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
	return (
		<button type="button" className="co-back" onClick={onClick}>
			<Icon svg={chevronLeftSvg} size={12} />
			{label}
		</button>
	);
}

function VersionRow({ version, lines, children }: { version: ItemVersion; lines: ChangeLine[]; children: ReactNode }) {
	const copyText = useCopyText();
	const { onContextMenu, popup, isOpen } = useRightClickMenu("Options for this version", [
		{ label: "Copy details", onSelect: () => copyText(versionText(version, lines), "the details") },
	]);
	return (
		<li className={`history-version${isOpen ? " menu-open" : ""}`} onContextMenu={onContextMenu}>
			{children}
			{popup}
		</li>
	);
}

// One version picked - what going back to it would do, and the button. This
// is the confirm, the same as a change opened in the History tab.
function GoBackPage({
	item,
	version,
	onCancel,
	onWentBack,
}: {
	item: Item;
	version: ItemVersion;
	onCancel: () => void;
	// Told it's gone back, or that someone's changed it since so it couldn't.
	onWentBack: (result: { status: "done"; name: string | null } | { status: "changed" }) => void;
}) {
	const { authFetch } = useAuthContext();
	const { baseUrl } = useAnnotationStoreContext();
	const goBack = useGoBackItem();
	const [loaded, setLoaded] = useState<Loaded<ItemPreview>>({ status: "loading" });
	const [going, setGoing] = useState(false);
	const { entity, id } = item;

	useEffect(() => {
		let cancelled = false;
		authFetch(`${baseUrl}${previewPath({ entity, id }, version.id)}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<ItemPreview>;
			})
			.then((result) => {
				if (!cancelled) setLoaded({ status: "ready", result });
			})
			.catch(() => {
				if (!cancelled) setLoaded({ status: "error" });
			});
		return () => {
			cancelled = true;
		};
	}, [authFetch, baseUrl, entity, id, version.id]);

	const preview = loaded.status === "ready" ? loaded.result : null;
	const lines = preview ? asLines(preview.changes, preview.groups) : [];

	return (
		<div className="co-view">
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec">
					<BackButton label="Timeline" onClick={onCancel} />
					<h3 className="co-h-heading">{preview?.gone ? "Bring it back as it was" : "Go back to how it was"}</h3>
					<dl className="co-facts">
						<dt>From</dt>
						<dd>
							{formatFullDate(version.created)}
							<span className="pn-meta co-fact-sub">
								{timeAgo(version.created)}, {version.userName || "someone"}
							</span>
						</dd>
					</dl>
				</section>
				<section className="pn-col pn-sec co-h-changes">
					{loaded.status === "loading" && <p className="pn-meta">Working out what would change…</p>}
					{loaded.status === "error" && <p className="pn-meta history-wrap">History doesn't say how it was then, so it can't go back to this.</p>}
					{preview && lines.length === 0 && !preview.gone && <p className="pn-meta">It's already how it was then.</p>}
					{preview && (lines.length > 0 || preview.gone) && (
						<>
							<section className="history-changes">
								<h4 className="pn-sec-h">{preview.gone ? "It comes back as" : "What would change"}</h4>
								<ul className="history-change-list">
									{lines.map((line, i) => (
										<ChangeLineItem key={i} line={line} toOnly={preview.gone} />
									))}
								</ul>
							</section>
							<p className="pn-meta co-h-note">{goBackNote(item.entity, preview)}</p>
						</>
					)}
				</section>
			</div>
			{preview && (lines.length > 0 || preview.gone) && (
				<div className="pn-foot co-foot">
					<button type="button" className="pn-btn" disabled={going} onClick={onCancel}>
						Cancel
					</button>
					<button
						type="button"
						className="pn-btn pn-btn-primary"
						disabled={going}
						onClick={() => {
							setGoing(true);
							goBack(item, version.id, preview)
								.then((result) => {
									if (result.status !== "failed") onWentBack(result);
								})
								.finally(() => setGoing(false));
						}}
					>
						{going ? "Putting back…" : preview.gone ? "Bring it back" : "Go back to this"}
					</button>
				</div>
			)}
		</div>
	);
}

interface ItemHistoryProps {
	item: Item;
	// What Back goes back to - "Saved", "Change".
	backLabel: string;
	onBack: () => void;
	// Opens on bringing it back, if it's still deleted.
	bringBack?: boolean;
	// Told once it's gone back, so a list behind it can load again.
	onWentBack?: () => void;
}

// Everything that's happened to one annotation or cell count, newest first,
// each change from and to. Editors can go back to any point on it - which
// undoes everything since, whoever did it. Anyone in the collection can look.
function ItemHistory({ item, backLabel, bringBack = false, onBack, onWentBack }: ItemHistoryProps) {
	const { authFetch } = useAuthContext();
	const { canEdit, collectionId } = useCollectionContext();
	const { baseUrl, revision: annotationRevision } = useAnnotationStoreContext();
	const { revision: cellCountRevision } = useCellCountStoreContext();
	const { addToast } = useToastContext();
	const bringBackRef = useRef(bringBack);
	const [page, setPage] = useState(0);
	const [wentBack, setWentBack] = useState(0);
	const [loaded, setLoaded] = useState<Loaded<ItemTimeline>>({ status: "loading" });
	const [going, setGoing] = useState<ItemVersion | null>(null);
	// Going back can change what it's called.
	const [name, setName] = useState(item.name);
	// Both only go up. A save or delete settling may be a new version.
	const revision = annotationRevision + cellCountRevision + wentBack;
	const { entity, id } = item;

	useEffect(() => {
		if (collectionId === null) return;
		let cancelled = false;
		authFetch(`${baseUrl}${timelinePath({ entity, id }, collectionId, page * PAGE_SIZE, PAGE_SIZE)}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<ItemTimeline>;
			})
			.then((result) => {
				if (cancelled) return;
				setLoaded({ status: "ready", result });
				// Only the first time, or Timeline would come straight back to it.
				if (!bringBackRef.current) return;
				bringBackRef.current = false;
				const deleted = deletedVersion(result);
				if (deleted) setGoing(deleted);
				else addToast("It's already back", "info");
			})
			.catch(() => {
				if (!cancelled) setLoaded({ status: "error" });
			});
		return () => {
			cancelled = true;
		};
	}, [authFetch, baseUrl, collectionId, entity, id, page, revision, addToast]);

	if (going) {
		return (
			<GoBackPage
				item={{ ...item, name }}
				version={going}
				onCancel={() => setGoing(null)}
				onWentBack={(result) => {
					setGoing(null);
					// Loaded again either way - what's showing is out of date.
					setPage(0);
					setWentBack((n) => n + 1);
					if (result.status === "done") {
						setName(result.name);
						onWentBack?.();
					}
				}}
			/>
		);
	}

	const now = new Date();
	const timeline = loaded.status === "ready" ? loaded.result : null;

	return (
		<section className="co-body pn-sec">
			<BackButton label={backLabel} onClick={onBack} />
			<h3 className="co-h-heading history-item-title">History of {name ? censorText(name) : "this one"}</h3>
			{loaded.status === "loading" && <p className="pn-meta">Loading…</p>}
			{loaded.status === "error" && <p className="pn-meta">Couldn't load its history.</p>}
			{timeline && timeline.versions.length === 0 && <p className="pn-meta">Nothing recorded for this one yet.</p>}
			{timeline &&
				byDay(timeline.versions, (iso) => dayHeading(iso, now)).map((day) => (
					<section key={day.heading} aria-label={day.heading}>
						<h4 className="pn-sec-h history-day">{day.heading}</h4>
						<ul className="co-list co-h-list">
							{day.items.map((version) => {
								const lines = asLines(version.changes, timeline.groups);
								return (
									<VersionRow key={version.id} version={version} lines={lines}>
										<div className="history-version-head" title={`${version.userName || "Someone"}, ${formatFullDate(version.created)}`}>
											<ChangeIcon kind={versionKind(version)} className="co-h-icon" />
											<span className="co-h-label">{versionTitle(version)}</span>
											{isNow(version, timeline.latest) && <span className="co-badge">Now</span>}
											<span className="co-avatar" aria-label={version.userName || "Someone"}>
												{initials(version.userName)}
											</span>
											<span className="pn-meta pn-num">{formatTime(version.created)}</span>
										</div>
										{lines.length > 0 && (
											<ul className="history-change-list history-version-changes">
												{lines.map((line, i) => (
													<ChangeLineItem key={i} line={line} />
												))}
											</ul>
										)}
										{canGoBack(version, timeline.latest, canEdit) && (
											<button type="button" className="co-link history-version-back" onClick={() => setGoing(version)}>
												{version.op === "delete" ? "Back to how it was when deleted" : "Go back to this"}
											</button>
										)}
									</VersionRow>
								);
							})}
						</ul>
					</section>
				))}
			{timeline && (
				<div className="history-pager">
					<SavedPager page={page} total={timeline.total} pageSize={PAGE_SIZE} loading={false} onPage={setPage} />
				</div>
			)}
		</section>
	);
}

export default ItemHistory;
