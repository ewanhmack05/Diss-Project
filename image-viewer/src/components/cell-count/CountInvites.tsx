import { useComparisonContext } from "../../context/ComparisonContext";
import { useSharedCountContext } from "../../context/SharedCountContext";
import { useCellCountDrawContext } from "../../context/CellCountDrawContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import Person from "../presence/Person";
import "./CellCountPanel.css";

interface CountInviteProps {
	title: string;
	host: { displayName: string; colour: string } | undefined;
	hostUserId: string | undefined;
	about: string;
	busy: boolean;
	onJoin: () => void;
	onDecline: () => void;
}

function CountInvite({ title, host, hostUserId, about, busy, onJoin, onDecline }: CountInviteProps) {
	return (
		<div className="cc-invite">
			<p className="cc-invite-line" title={about}>
				<span className="cc-dot" style={{ background: host?.colour }} />
				<span>
					<strong>{title}</strong> from{" "}
					{host ? (
						<Person as="span" userId={hostUserId} name={host.displayName}>
							{host.displayName}
						</Person>
					) : (
						"someone"
					)}
				</span>
			</p>
			{busy && <p className="pn-note warn">Finish or save your own count first</p>}
			<div className="cc-buttons">
				<button type="button" className="pn-btn" onClick={onDecline}>
					Decline
				</button>
				<button type="button" className="pn-btn pn-btn-primary" disabled={busy} onClick={onJoin}>
					Join
				</button>
			</div>
		</div>
	);
}

// Any comparison or shared count invite you haven't answered yet. Shown in
// the cell counter (col: one of its columns) and the RealTime panel.
function CountInvites({ col = false }: { col?: boolean }) {
	const comparison = useComparisonContext();
	const shared = useSharedCountContext();
	const { counting, pending } = useCellCountDrawContext();
	const { others } = useRealtimeContext();
	const busy = counting || pending !== null;

	const comparisonInvite = comparison.myCounter?.state === "invited";
	const sharedInvite = shared.myContributor?.state === "invited";
	if (!comparisonInvite && !sharedInvite) return null;

	const comparisonHost = comparison.comparison?.counters.find((c) => c.connectionId === comparison.comparison?.hostConnectionId);
	const sharedHost = shared.sharedCount?.contributors.find((c) => c.connectionId === shared.sharedCount?.hostConnectionId);

	return (
		<section className={`pn-sec cc-invites${col ? " pn-col" : ""}`}>
			<h3 className="pn-sec-h">Invites</h3>
			{comparisonInvite && (
				<CountInvite
					title="Comparison count"
					host={comparisonHost}
					// A comparison only knows people by connection.
					hostUserId={others.find((p) => p.connectionId === comparisonHost?.connectionId)?.userId}
					about="Everyone counts the same region, then compare"
					busy={busy}
					onJoin={comparison.join}
					onDecline={comparison.decline}
				/>
			)}
			{sharedInvite && (
				<CountInvite
					title="Shared count"
					host={sharedHost}
					hostUserId={sharedHost?.userId}
					about={`Everyone adds to the same tally${shared.sharedCount?.settings.roiGeoJson ? ", inside their box" : ""}`}
					busy={busy}
					onJoin={shared.join}
					onDecline={shared.decline}
				/>
			)}
		</section>
	);
}

export default CountInvites;
