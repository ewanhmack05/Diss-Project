import { useState } from "react";
import { useCollectionContext } from "../../../context/CollectionContext";
import MoreMenu from "../../panel/MoreMenu";
import { formatFullDate, timeAgo } from "../../saved/savedDates";
import ChangeIcon from "./ChangeIcon";
import ChangeList from "./ChangeList";
import type { DeletedView } from "./DeletedList";
import CollectionRollbackPanel from "./CollectionRollbackPanel";
import { canRestore, changeKind, changeLabel, initials, restoreNote, restoreStatus, shortId, wasPutBack, type ChangeSet } from "./history";
import type { Item } from "./itemVersions";
import { canRollBack } from "./rollback";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";

interface HistoryDetailProps {
	changeSet: ChangeSet;
	canEdit: boolean;
	restoring: boolean;
	// Put back since it was opened - the title keeps what it said then.
	putBack: boolean;
	onRestore: () => void;
	onBack: () => void;
	// One of the rows it deleted, opened on its own timeline.
	onOpenItem: (item: Item) => void;
	// Everything it deleted, opened up.
	allDeleted: DeletedView | null;
	onAllDeleted: (view: DeletedView | null) => void;
	// The whole collection's been put back to this change.
	onRolledBack: () => void;
}

// One change opened up - who, exactly when, what it changed from and to,
// and what's still deleted. This is the confirm too: Put back here does it
// straight away.
function HistoryDetail({
	changeSet,
	canEdit,
	restoring,
	putBack,
	onRestore,
	onBack,
	onOpenItem,
	allDeleted,
	onAllDeleted,
	onRolledBack,
}: HistoryDetailProps) {
	const current = putBack ? { ...changeSet, deleted: 0 } : changeSet;
	const kind = changeKind(changeSet.what);
	const status = restoreStatus(current);
	const restorable = canRestore(current, canEdit);
	const stillDeleted = kind === "delete" && !wasPutBack(current);
	const { collections, open } = useCollectionContext();
	// Putting the whole collection back to here, in place of the change.
	const [rollingBack, setRollingBack] = useState(false);
	const source = changeSet.source;
	// You can only go and look if you've access to where it came from - the
	// copy doesn't give you any.
	const original = source?.collectionId ? collections.find((c) => c.collectionId === source.collectionId) : null;

	if (rollingBack) return <CollectionRollbackPanel changeSet={changeSet} onCancel={() => setRollingBack(false)} onDone={onRolledBack} />;

	return (
		<div className="co-view">
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec">
					<div className="co-h-top">
						<button type="button" className="co-back" onClick={onBack}>
							<Icon svg={chevronLeftSvg} size={12} />
							History
						</button>
						{canRollBack(changeSet, canEdit) && (
							<MoreMenu
								label="More for this change"
								items={[{ label: "Put whole collection back to here…", danger: true, onSelect: () => setRollingBack(true) }]}
							/>
						)}
					</div>

					<h3 className="co-h-heading">
						<ChangeIcon kind={kind} className={`co-h-icon${stillDeleted ? " deleted" : ""}`} />
						{changeLabel(changeSet)}
					</h3>

					<dl className="co-facts">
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
						{source && (
							<>
								<dt>Sent by</dt>
								<dd>{source.fromName}</dd>
								<dt>Sent as</dt>
								<dd>{source.name}</dd>
								{original && original.collectionId !== changeSet.collectionId && (
									<>
										<dt>Copied from</dt>
										<dd>
											<button type="button" className="co-link" onClick={() => open(original.collectionId)}>
												{original.collectionName}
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
				</section>

				<section className="pn-col pn-sec co-h-changes">
					<ChangeList changeSetId={changeSet.id} onOpenItem={onOpenItem} allDeleted={allDeleted} onAllDeleted={onAllDeleted} />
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
