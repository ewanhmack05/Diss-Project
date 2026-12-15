import { useComparisonContext } from "../../../context/ComparisonContext";
import { useRealtimeContext } from "../../../context/RealtimeContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import type { CounterState } from "../../realtime/realtime";
import CountSection from "../CountSection";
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
	const { me } = useRealtimeContext();
	const { pending } = useCellCountDrawContext();
	if (!comparison) return null;

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection title="Waiting on">
					<ul className="cc-list">
						{comparison.counters.map((counter) => (
							<li key={counter.connectionId} className="cc-list-row">
								<span className="cc-dot" style={{ background: counter.colour }} />
								<span className="cc-list-name">
									{counter.displayName}
									{counter.connectionId === me?.connectionId && " (you)"}
								</span>
								<span className={`pn-meta cmp-state ${counter.state}`}>{STATE_TEXT[counter.state]}</span>
							</li>
						))}
					</ul>
				</CountSection>
				<CountSection title="Your count">
					<p className="cc-text">
						<span className="cc-big pn-num">{pending?.count ?? 0}</span> handed in
					</p>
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
