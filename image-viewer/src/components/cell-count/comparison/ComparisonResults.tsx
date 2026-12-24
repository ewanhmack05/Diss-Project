import { useMemo } from "react";
import { useComparisonContext } from "../../../context/ComparisonContext";
import { useRealtimeContext } from "../../../context/RealtimeContext";
import { compareCounts } from "./compare";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import CountSection from "../CountSection";
import { agreementPercent, resultsItems } from "../countMenus";
import "./Comparison.css";

// The reveal. The map shows everyone's dots with a ring round each cell
// someone missed (see MapNode) - this is the numbers side of it.
function ComparisonResults() {
	const { results, closeResults } = useComparisonContext();
	const { me } = useRealtimeContext();

	const summary = useMemo(
		() =>
			results
				? compareCounts(
						results.counters.map((c) => ({ connectionId: c.connectionId, dots: c.dots ?? [] })),
						results.settings.matchRadius,
					)
				: null,
		[results],
	);
	const copyText = useCopyText();
	const { onContextMenu, popup } = useRightClickMenu(
		"Copy the results",
		results && summary
			? resultsItems(
					results.counters.map((c) => c.displayName),
					summary,
					copyText,
				)
			: undefined,
	);
	if (!results || !summary) return null;

	return (
		<>
			<div className="pn-cols cc-cols themed-scroll">
				<CountSection title="Agreement">
					<p className="cc-text" onContextMenu={onContextMenu}>
						<span className="cc-big pn-num">{agreementPercent(summary)}</span> agreement
					</p>
					<p className="pn-meta" onContextMenu={onContextMenu}>
						{summary.agreed} of {summary.cells.length} cells found by everyone
					</p>
					{popup}
				</CountSection>
				<CountSection title="Counts" className="cmp-counts">
					<table className="cmp-table pn-num" onContextMenu={onContextMenu}>
						<thead>
							<tr>
								<th />
								<th>Count</th>
								<th title="Cells someone else found that they didn't">Missed</th>
								<th title="Cells nobody else found">Only them</th>
							</tr>
						</thead>
						<tbody>
							{results.counters.map((counter, index) => {
								const row = summary.counters[index];
								return (
									<tr key={counter.connectionId}>
										<td className="cmp-name">
											<span className="cc-dot" style={{ background: counter.colour }} />
											{counter.displayName}
											{counter.connectionId === me?.connectionId && " (you)"}
										</td>
										<td>{row.count}</td>
										<td>{row.missed}</td>
										<td>{row.onlyThem}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
					<p className="pn-meta cmp-key">
						<span className="cmp-ring" /> not everyone found this cell
					</p>
				</CountSection>
			</div>
			<div className="pn-foot cc-foot">
				<button type="button" className="pn-btn" onClick={() => closeResults(true)}>
					Save my count
				</button>
				<button type="button" className="pn-btn pn-btn-primary" onClick={() => closeResults(false)}>
					Done
				</button>
			</div>
		</>
	);
}

export default ComparisonResults;
