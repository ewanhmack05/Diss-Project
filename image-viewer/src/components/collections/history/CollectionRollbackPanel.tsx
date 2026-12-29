import { useCallback, useEffect, useState } from "react";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import { useAuthContext } from "../../../context/AuthContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useCellCountGroupContext } from "../../../context/CellCountGroupContext";
import { useCellCountStoreContext } from "../../../context/CellCountStoreContext";
import { useToastContext } from "../../../context/ToastContext";
import { rollbackOp } from "../../realtime/realtime";
import { useOpenCollection } from "../../realtime/useOpenCollection";
import type { ChangeSet } from "./history";
import { nothingToDo, previewPath, ROLLBACK_NOTE, rollbackLines, rollbackPath, type RollbackView } from "./rollback";

type Step = { step: "loading" } | { step: "error" } | { step: "ready"; view: RollbackView } | { step: "going"; view: RollbackView };

// Picked from a change in the History tab, opened or not, for editors: what putting
// the whole collection back to here would do, and that's the confirm. There
// can be too many rows to send to everyone, so everyone's told once and loads
// again.
function CollectionRollbackPanel({
	changeSet,
	backLabel,
	onCancel,
	onDone,
}: {
	changeSet: ChangeSet;
	// Where Back goes.
	backLabel: string;
	onCancel: () => void;
	onDone: () => void;
}) {
	const { authFetch } = useAuthContext();
	const annotationStore = useAnnotationStoreContext();
	const cellCountStore = useCellCountStoreContext();
	const groups = useAnnotationGroupContext();
	const countGroups = useCellCountGroupContext();
	const { isOpen, sendOpFor } = useOpenCollection();
	const { addToast } = useToastContext();
	const [step, setStep] = useState<Step>({ step: "loading" });
	const { baseUrl } = annotationStore;

	const fetchPreview = useCallback(() => {
		authFetch(`${baseUrl}${previewPath(changeSet.id)}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<RollbackView>;
			})
			.then((view) => setStep({ step: "ready", view }))
			.catch(() => setStep({ step: "error" }));
	}, [authFetch, baseUrl, changeSet.id]);

	useEffect(fetchPreview, [fetchPreview]);

	const load = () => {
		setStep({ step: "loading" });
		fetchPreview();
	};

	const go = (view: RollbackView) => {
		setStep({ step: "going", view });
		authFetch(`${baseUrl}${rollbackPath(changeSet.id, view)}`, { method: "POST" })
			.then((response) => {
				if (response.status === 409) {
					addToast("It's changed since you looked - here's what it would do now", "info");
					load();
					return;
				}
				if (!response.ok) throw new Error(String(response.status));
				// Moved to another one since - it loads when you're next in there.
				if (isOpen(changeSet.collectionId)) {
					annotationStore.reload();
					cellCountStore.reload();
					groups.reload();
					countGroups.reload();
					sendOpFor(changeSet.collectionId)(rollbackOp(changeSet.collectionId));
				}
				addToast("Put the collection back to that point", "success");
				onDone();
			})
			.catch(() => {
				addToast("Couldn't put the collection back - nothing's changed", "error");
				setStep({ step: "ready", view });
			});
	};

	const view = step.step === "ready" || step.step === "going" ? step.view : null;
	const going = step.step === "going";
	const todo = view && !nothingToDo(view);

	return (
		<div className="co-view">
			<section className="co-body pn-sec">
				<button type="button" className="co-back" onClick={onCancel}>
					<Icon svg={chevronLeftSvg} size={12} />
					{backLabel}
				</button>
				<h3 className="co-h-heading">Put the whole collection back to here</h3>
				{step.step === "loading" && <p className="pn-meta">Working out what would change…</p>}
				{step.step === "error" && <p className="pn-meta">Couldn't work out what would change.</p>}
				{view && !todo && <p className="pn-meta">It's already how it was then.</p>}
				{todo && (
					<>
						<ul className="co-h-lines">
							{rollbackLines(view).map((line) => (
								<li key={line}>{line}</li>
							))}
						</ul>
						<p className="pn-meta co-h-note">{ROLLBACK_NOTE}</p>
					</>
				)}
			</section>
			{todo && (
				<div className="pn-foot co-foot">
					<button type="button" className="pn-btn" disabled={going} onClick={onCancel}>
						Cancel
					</button>
					<button type="button" className="pn-btn pn-btn-primary" disabled={going} onClick={() => go(view)}>
						{going ? "Putting back…" : "Put it all back"}
					</button>
				</div>
			)}
		</div>
	);
}

export default CollectionRollbackPanel;
