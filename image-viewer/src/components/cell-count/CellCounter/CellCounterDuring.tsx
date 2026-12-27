import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { useDialogContext } from "../../../context/DialogContext";
import { useSlideMapContext } from "../../../context/SlideMapContext";
import type { CellCountDot } from "../../../interfaces/CellCount";
import { lookAtPoint } from "../../navigation/navigation";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import Person from "../../presence/Person";
import { dotItems, positionText, tallyItems } from "../countMenus";
import { useComparisonContext } from "../../../context/ComparisonContext";
import { useSharedCountContext } from "../../../context/SharedCountContext";
import { useRealtimeContext } from "../../../context/RealtimeContext";
import { useSliceContext } from "../../../context/SliceContext";
import CountSection from "../CountSection";
import DotSettings from "./DotSettings";
import "./CellCounter.css";

// One click in the History list. onGo gets the map onto the dot.
function DotRow({ dot, onGo }: { dot: CellCountDot; onGo: () => void }) {
	const { onContextMenu, popup } = useRightClickMenu("Options for this dot", dotItems(dot, onGo, useCopyText()));
	return (
		<li className="cc-list-row" onContextMenu={onContextMenu}>
			<span className="cc-dot" style={{ background: dot.colour }} />
			<span className="cc-list-name pn-num">{positionText(dot)}</span>
			{popup}
		</li>
	);
}

// The whole time counting is on (see CellCounter) - first placing the ROI
// box if withRoi is on and not yet confirmed, then the live tally.
function CellCounterDuring() {
	const { count, withAnnotation, withRoi, roiConfirmed, boxSizeMicrons, dotHistory, setCounting, cancelCounting, setRoiConfirmed, resetCount, requestUndo, requestRedo, slice } =
		useCellCountDrawContext();
	// The map hides the count's dots on any other slice - this says where it is.
	const { volume, current, showSlice } = useSliceContext();
	const elsewhere = volume && slice !== null && slice !== current ? slice : null;
	const { stage, submit, quit } = useComparisonContext();
	// Hosting still, once the box is confirmed, means the hub hasn't answered
	// yet - hand in waits for that.
	const comparing = stage === "counting" || stage === "hosting";
	const shared = useSharedCountContext();
	const sharing = shared.stage !== null;
	const { me } = useRealtimeContext();
	// Anyone who's been in it, in the order they came.
	const sharedContributors = shared.sharedCount?.contributors.filter((c) => c.state !== "invited") ?? [];

	const { slideMap } = useSlideMapContext();
	const { showDialog } = useDialogContext();
	const tally = sharing ? (shared.sharedCount?.dots.length ?? 0) : count;
	const discard = () => {
		if (count === 0) return cancelCounting();
		showDialog({
			title: "Discard this count?",
			message: `The ${count.toLocaleString()} counted so far won't be saved, and can't be put back.`,
			actions: [{ label: "Discard", variant: "danger", onClick: cancelCounting }, { label: "Cancel" }],
		});
	};
	// The others have Leave at the bottom.
	const tallyMenu = useRightClickMenu("Options for this count", tallyItems(tally, sharing || comparing ? null : discard, useCopyText()));
	const goToDot = ({ x, y }: CellCountDot) => {
		// It isn't drawn on any other slice.
		if (elsewhere !== null) showSlice(elsewhere);
		if (slideMap) lookAtPoint(slideMap.map, [x, y]);
	};

	// Just flips `counting` off - MapNode assembles `pending` off that change.
	const handleStop = () => setCounting(false);

	// MapNode sees counting go off with roiConfirmed still false and treats
	// it as a discard, so this never reaches the save screen.
	const handleCancelPlacement = () => {
		resetCount();
		setCounting(false);
	};

	if (withRoi && !roiConfirmed) {
		const hosting = stage === "hosting" || shared.stage === "hosting";
		return (
			<>
				<div className="pn-cols cc-cols themed-scroll">
					<CountSection title="Region of interest">
						<p className="cc-text">{hosting ? "Drag the box into place, then confirm. Others get invited" : "Drag the box into place, then confirm"}</p>
						<p className="pn-meta">{boxSizeMicrons} µm box</p>
					</CountSection>
				</div>
				<div className="pn-foot cc-foot">
					<button type="button" className="pn-btn" onClick={handleCancelPlacement}>
						Cancel
					</button>
					<button type="button" className="pn-btn pn-btn-primary" onClick={() => setRoiConfirmed(true)}>
						Confirm placement
					</button>
				</div>
			</>
		);
	}

	const tallyLabel = sharing ? `total · yours ${count}` : comparing ? "counted, hidden from others" : "counted";
	const hint = sharing
		? shared.stage === "hosting"
			? "Starting the shared count…"
			: shared.doubleCounts.size > 0
				? `${shared.doubleCounts.size} dots look like double counts (ringed red)`
				: "Undo only takes back your own dots"
		: comparing
			? "Nobody sees anyone's dots until all hand in"
			: null;

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection className="cc-tally-sec">
					<div className="cc-tally" onContextMenu={tallyMenu.onContextMenu}>
						<span className="cc-big pn-num">{tally}</span>
						<span className="pn-meta cc-tally-label">{tallyLabel}</span>
						<button type="button" className="pn-btn cc-small" onClick={requestUndo}>
							Undo
						</button>
						<button type="button" className="pn-btn cc-small" onClick={requestRedo}>
							Redo
						</button>
						{tallyMenu.popup}
					</div>
					{elsewhere !== null && (
						<p className="pn-note warn cc-elsewhere">
							This count is on slice {elsewhere + 1}
							<button type="button" className="pn-btn cc-small" onClick={() => showSlice(elsewhere)}>
								Go back to it
							</button>
						</p>
					)}
					{hint && <p className="pn-meta cc-wrap">{hint}</p>}
				</CountSection>
				<DotSettings />
				{/* Without withAnnotation there's no per-click record (MapNode only
				    makes a dot feature when it's on), so just the tally above. */}
				{sharing ? (
					<CountSection title="Counting" fold>
						{sharedContributors.length === 0 ? (
							<p className="pn-meta">Starting…</p>
						) : (
							<ul className="cc-list">
								{sharedContributors.map((contributor) => (
									<Person
										key={contributor.connectionId}
										userId={contributor.userId}
										connectionId={contributor.connectionId}
										name={contributor.displayName}
										className="cc-list-row"
									>
										<span className="cc-dot" style={{ background: contributor.colour }} />
										<span className="cc-list-name">
											{contributor.displayName}
											{contributor.connectionId === me?.connectionId && " (you)"}
											{contributor.connectionId === shared.sharedCount?.hostConnectionId && " - host"}
										</span>
										<span className="pn-meta pn-num">
											{contributor.state === "left" && "left · "}
											{shared.tally.get(contributor.connectionId) ?? 0}
										</span>
									</Person>
								))}
							</ul>
						)}
					</CountSection>
				) : (
					withAnnotation && (
						<CountSection title="History" fold>
							{dotHistory.length === 0 ? (
								<p className="pn-meta">No clicks yet</p>
							) : (
								<ul className="cc-list">
									{dotHistory
										.map((dot, index) => (
											<DotRow key={index} dot={dot} onGo={() => goToDot(dot)} />
										))
										.reverse()}
								</ul>
							)}
						</CountSection>
					)
				)}
			</div>
			<div className="pn-foot cc-foot">
				{sharing ? (
					<>
						<button type="button" className="pn-btn" onClick={shared.leave}>
							Leave
						</button>
						{shared.isHost && (
							<button type="button" className="pn-btn pn-btn-primary" onClick={shared.finish}>
								Finish and save
							</button>
						)}
					</>
				) : comparing ? (
					<>
						<button type="button" className="pn-btn" onClick={quit}>
							Leave comparison
						</button>
						<button type="button" className="pn-btn pn-btn-primary" disabled={stage !== "counting"} onClick={submit}>
							Hand in count
						</button>
					</>
				) : (
					<button type="button" className="pn-btn pn-btn-primary" disabled={count < 1} title={count < 1 ? "Count a cell first" : undefined} onClick={handleStop}>
						Stop counting
					</button>
				)}
			</div>
		</>
	);
}

export default CellCounterDuring;
