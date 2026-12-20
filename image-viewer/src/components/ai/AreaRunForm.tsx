import { useState } from "react";
import { useAiRunsContext } from "../../context/AiRunsContext";
import { useAuthContext } from "../../context/AuthContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useToastContext } from "../../context/ToastContext";
import { ShapeTools } from "../annotation/Tools";
import { AREA_TOOLS, hasRun, jobStatus } from "./areaRuns";

// Draw an area, or take an earlier run's, and run the detector on just that. It runs on the detection
// PC, one at a time whoever asks, so this also lists what's waiting.
function AreaRunForm() {
	const { runs, live, queue, areaTool, setAreaTool, area, setArea, requestRun, cancelRun } = useAiRunsContext();
	const { user } = useAuthContext();
	const { slideId } = useImageViewerContext().source;
	const { addToast } = useToastContext();
	const [picked, setPicked] = useState<string | null>(null);
	const [sending, setSending] = useState(false);

	if (live !== "connected") return null;
	const classifier = queue.classifiers.find((c) => c.name === picked) ?? queue.classifiers[0];
	// Once it's started it has a row of its own.
	const waiting = queue.jobs.filter((j) => j.slideId === slideId && (j.status === "failed" || !runs.some((r) => r.id === j.id)));
	const again = !!area && !!classifier && hasRun(classifier.name, area.points, runs, queue.jobs.filter((j) => j.slideId === slideId));
	const failed = (what: string) => (error: unknown) => {
		// SignalR puts its own words in front of the hub's.
		const why = error instanceof Error ? error.message.split("HubException: ")[1] : null;
		addToast(why ?? what, "error");
	};

	return (
		<>
			{!user.guest && (
				<section className="ai-area" aria-label="Run on an area">
					<strong>Run on an area</strong>
					{!classifier ? (
						<p className="pn-meta">The detection PC isn't connected, so runs can't be started from here.</p>
					) : (
						<>
							<div className="ai-area-shapes">
								{AREA_TOOLS.map((tool) => (
									<button key={tool} type="button" className="pn-chip" aria-pressed={areaTool === tool} onClick={() => setAreaTool(areaTool === tool ? null : tool)}>
										{ShapeTools[tool].label}
									</button>
								))}
							</div>
							<p className="pn-meta" role="status">
								{areaTool === "polygon" ? "Click each corner, and the last one twice. Esc stops." : areaTool ? "Drag across the slide. Esc stops." : area ? `Area: ${area.size}` : "Pick a shape, then draw on the slide."}
								{area && !areaTool && (
									<button type="button" className="ai-link" onClick={() => setArea(null)}>
										Clear
									</button>
								)}
							</p>
							<label className="ai-area-model">
								Model
								<select className="pn-field" value={classifier.name} onChange={(e) => setPicked(e.target.value)}>
									{queue.classifiers.map((c) => (
										<option key={c.name}>{c.name}</option>
									))}
								</select>
							</label>
							<p className="pn-meta">Finds: {classifier.classes.join(", ")}</p>
							{again && <p className="pn-meta">Already run here. Pick another model.</p>}
							<button
								type="button"
								className="pn-btn"
								disabled={!area || again || sending}
								title={area ? undefined : "Draw an area first"}
								onClick={() => {
									setSending(true);
									requestRun(classifier.name)
										.catch(failed("Couldn't start the run"))
										.finally(() => setSending(false));
								}}
							>
								Run detection
							</button>
						</>
					)}
				</section>
			)}
			{waiting.length > 0 && (
				<ul className="ai-jobs" aria-label="Runs waiting">
					{waiting.map((job) => (
						<li key={job.id}>
							<span>
								<strong>{job.classifier}</strong> on an area
								<span className={`pn-meta${job.status === "failed" ? " ai-status-failed" : ""}`}>{jobStatus(job, queue.jobs)}</span>
							</span>
							{job.requestedBy === user.id && job.status !== "stopping" && (
								<button type="button" className="ai-link" onClick={() => cancelRun(job.id).catch(failed("Couldn't cancel the run"))}>
									{job.status === "failed" ? "Dismiss" : "Cancel"}
								</button>
							)}
						</li>
					))}
				</ul>
			)}
		</>
	);
}

export default AreaRunForm;
