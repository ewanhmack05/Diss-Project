import { useComparisonContext } from "../../../context/ComparisonContext";
import { useRealtimeContext } from "../../../context/RealtimeContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import type { CounterState } from "../../realtime/realtime";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import Person from "../../presence/Person";
import CountSection from "../CountSection";
import { tallyItems } from "../countMenus";
import "./Comparison.css";

const STATE_TEXT: Record<CounterState, string> = {
	invited: "Invited",
	counting: "Counting…",
	submitted: "Handed in",
};

// After handing in, until everyone else has. Only states come through -
// nobody's count or dots are sent until the reveal.
function ComparisonWaiting() {
	const { comparison, quit } = useComparisonContext();
	const { me, others } = useRealtimeContext();
	const { pending } = useCellCountDrawContext();
	const count = pending?.count ?? 0;
	const { onContextMenu, popup } = useRightClickMenu("Options for this count", tallyItems(count, null, useCopyText()));
	if (!comparison) return null;

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection title="Waiting on">
					<ul className="cc-list">
						{comparison.counters.map((counter) => (
							<Person
								key={counter.connectionId}
								// A comparison only knows people by connection.
								userId={others.find((p) => p.connectionId === counter.connectionId)?.userId}
								connectionId={counter.connectionId}
								name={counter.displayName}
								className="cc-list-row"
							>
								<span className="cc-dot" style={{ background: counter.colour }} />
								<span className="cc-list-name">
									{counter.displayName}
									{counter.connectionId === me?.connectionId && " (you)"}
								</span>
								<span className={`pn-meta cmp-state ${counter.state}`}>{STATE_TEXT[counter.state]}</span>
							</Person>
						))}
					</ul>
				</CountSection>
				<CountSection title="Your count">
					<p className="cc-text" onContextMenu={onContextMenu}>
						<span className="cc-big pn-num">{count}</span> handed in
					</p>
					{popup}
					<p className="pn-meta cc-wrap">Results once nobody's still counting. Anyone not joined by then misses out</p>
				</CountSection>
			</div>
			<div className="pn-foot cc-foot">
				<button type="button" className="pn-btn" onClick={quit}>
					Leave comparison
				</button>
			</div>
		</>
	);
}

export default ComparisonWaiting;
