import { useCollectionContext } from "../../../context/CollectionContext";
import MoreMenu from "../../panel/MoreMenu";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { formatFullDate, timeAgo } from "../../saved/savedDates";
import ChangeIcon from "./ChangeIcon";
import ChangeList from "./ChangeList";
import type { DeletedView } from "./DeletedList";
import { changeItems } from "../collectionMenus";
import { canRestore, changeKind, changeLabel, initials, lastAddedAt, restoreNote, restoreStatus, shortId, wasPutBack, type ChangeSet } from "./history";
import type { Item } from "./itemVersions";
import Icon from "../../../icons/Icon";
import { censorText } from "../../../textFilter";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";

interface HistoryDetailProps {
	changeSet: ChangeSet;
	me: string;
	canEdit: boolean;
	restoring: boolean;
	// How much of it is still deleted now - the title keeps what it said when
	// it was opened.
	deletedNow: number;
	onRestore: () => void;
	onBack: () => void;
	// One of the rows it deleted, opened on its own timeline.
	onOpenItem: (item: Item) => void;
	// The same, opened on bringing it back.
	onBringBack: (item: Item) => void;
	// Everything it deleted, opened up.
	allDeleted: DeletedView | null;
	onAllDeleted: (view: DeletedView | null) => void;
	// Null with messages off.
	onMessage: ((userId: string) => void) | null;
	// Putting the whole collection back to here.
	onRollBack: () => void;
}

// One change opened up - who, exactly when, what it changed from and to,
// and what's still deleted. This is the confirm too: Put back here does it
// straight away.
function HistoryDetail({
	changeSet,
	me,
	canEdit,
	restoring,
	deletedNow,
	onRestore,
	onBack,
	onOpenItem,
	onBringBack,
	allDeleted,
	onAllDeleted,
	onMessage,
	onRollBack,
}: HistoryDetailProps) {
	const current = { ...changeSet, deleted: deletedNow };
	const kind = changeKind(changeSet.what);
	const status = restoreStatus(current);
	const restorable = canRestore(current, canEdit);
	const stillDeleted = kind === "delete" && !wasPutBack(current);
	const { collections, open } = useCollectionContext();
	const copyText = useCopyText();
	const menu = changeItems(current, { me, canEdit, onMessage, onRollBack, copy: copyText });
	const { onContextMenu, popup } = useRightClickMenu("Options for this change", menu);
	const source = changeSet.source;
	const lastAdded = lastAddedAt(changeSet, formatFullDate);
	// You can only go and look if you've access to where it came from - the
	// copy doesn't give you any.
	const original = source?.collectionId ? collections.find((c) => c.collectionId === source.collectionId) : null;

	return (
		<div className="co-view">
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec">
					<div className="co-h-top">
						<button type="button" className="co-back" onClick={onBack}>
							<Icon svg={chevronLeftSvg} size={12} />
							History
						</button>
						<MoreMenu label="More for this change" items={menu} />
					</div>

					<h3 className="co-h-heading" onContextMenu={onContextMenu}>
						<ChangeIcon kind={kind} className={`co-h-icon${stillDeleted ? " deleted" : ""}`} />
						{censorText(changeLabel(changeSet))}
					</h3>

					<dl className="co-facts" onContextMenu={onContextMenu}>
						<dt>Who</dt>
						<dd className="co-who">
							<span className="co-avatar">{initials(changeSet.userName)}</span>
							{changeSet.userName || "Someone"}
						</dd>
						<dt>When</dt>
						<dd>
							{formatFullDate(changeSet.created)}
							<span className="pn-meta co-fact-sub">{timeAgo(changeSet.created)}</span>
						</dd>
						{lastAdded && (
							<>
								<dt>Last added to</dt>
								<dd>{lastAdded}</dd>
							</>
						)}
						{source && (
							<>
								<dt>Sent by</dt>
								<dd>{source.fromName}</dd>
								<dt>Sent as</dt>
								<dd>{censorText(source.name)}</dd>
								{original && original.collectionId !== changeSet.collectionId && (
									<>
										<dt>Copied from</dt>
										<dd>
											<button type="button" className="co-link" onClick={() => open(original.collectionId)}>
												{censorText(original.collectionName)}
											</button>
										</dd>
									</>
								)}
							</>
						)}
						{status && (
							<>
								<dt>Deleted</dt>
								<dd>{status}</dd>
							</>
						)}
						<dt>Change</dt>
						<dd className="co-id" title={changeSet.id}>
							{shortId(changeSet.id)}
						</dd>
					</dl>
					{popup}
				</section>

				<section className="pn-col pn-sec co-h-changes">
					<ChangeList
						changeSetId={changeSet.id}
						onOpenItem={onOpenItem}
						onBringBack={restorable ? onBringBack : null}
						allDeleted={allDeleted}
						onAllDeleted={onAllDeleted}
					/>
					{restorable ? (
						<p className="pn-meta co-h-note">{restoreNote(changeSet)}</p>
					) : (
						current.deleted > 0 && !canEdit && <p className="pn-meta co-h-note">Only editors can put things back.</p>
					)}
				</section>
			</div>
			{restorable && (
				<div className="pn-foot co-foot">
					<button type="button" className="pn-btn" disabled={restoring} onClick={onBack}>
						Cancel
					</button>
					<button type="button" className="pn-btn pn-btn-primary" disabled={restoring} onClick={onRestore}>
						{restoring ? "Putting back…" : "Put back"}
					</button>
				</div>
			)}
		</div>
	);
}

export default HistoryDetail;
