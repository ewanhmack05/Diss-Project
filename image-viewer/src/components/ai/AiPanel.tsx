import { useEffect, useRef, useState } from "react";
import { useAiRunsContext, type LiveStatus } from "../../context/AiRunsContext";
import { useAuthContext } from "../../context/AuthContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useSliceContext } from "../../context/SliceContext";
import { useToastContext } from "../../context/ToastContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import Icon from "../../icons/Icon";
import eyeSvg from "../../icons/eye.svg?raw";
import eyeOffSvg from "../../icons/eye-off.svg?raw";
import closeSvg from "../../icons/close.svg?raw";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import { parseImport } from "../collections/collectionGeoJson";
import { useCollectionFiles } from "../collections/useCollectionFiles";
import AreaRunForm from "./AreaRunForm";
import { ALL_OUTLINES_MAX } from "./aiTiles";
import {
	byModel,
	cellsIn,
	cellsOn,
	countOf,
	groupName,
	latency,
	missing,
	progress,
	runAsImport,
	timeLeft,
	timingsCsv,
	MAX_COUNT_DOTS,
	MAX_OUTLINE_ANNOTATIONS,
	type AiRun,
} from "./aiRuns";
import "./AiPanel.css";

const STATUS: Record<AiRun["status"], string> = { running: "Detecting", finished: "Finished", failed: "Stopped", file: "From a file" };

function duration(ms: number): string {
	const minutes = Math.round(ms / 60000);
	if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))}s`;
	return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const ms = (n: number | null) => (n === null ? "-" : `${Math.round(n)} ms`);

// Every detector run on this slide: live from the hub as it works, or loaded
// from its results file. Each is a layer to turn on and off, and can be put
// in the collection you're in as a group to open in Cell Count or Annotations.
function AiPanel() {
	const { runs, version, shown, live, toggle, picked, pick, loadFile, remove, queue, cancelRun, setArea, setAreaTool } = useAiRunsContext();
	const { user } = useAuthContext();
	const { addToast } = useToastContext();
	const inputRef = useRef<HTMLInputElement>(null);
	const [reading, setReading] = useState(false);
	const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
	// Time left and how long it's taken move on their own between batches.
	const [now, setNow] = useState(() => Date.now());
	const running = runs.some((r) => r.status === "running");
	useEffect(() => {
		if (!running) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [running]);

	const read = async (file: File) => {
		setReading(true);
		try {
			loadFile(file.name, await file.text());
		} catch (error) {
			addToast(error instanceof Error ? error.message : "Couldn't read that file", "error");
		} finally {
			setReading(false);
		}
	};

	// Run 1 is the first on this slide; the newest is listed first.
	const numbered = runs.map((run, i) => ({ run, title: `Run ${i + 1}` })).reverse();

	const fold = (model: string) => {
		const next = new Set(folded);
		if (!next.delete(model)) next.add(model);
		setFolded(next);
	};

	return (
		<div className="ai-panel">
			<div className="ai-head">
				<p className="pn-meta" role="status">
					{live === "connected" ? "Live: new runs show here as they work" : live === "off" ? "Live detection is off" : "Live: not connected"}
				</p>
				<input
					ref={inputRef}
					type="file"
					accept=".geojson,.json,application/geo+json,application/json"
					hidden
					onChange={(e) => {
						const file = e.target.files?.[0];
						// Cleared so picking the same file again still fires.
						e.target.value = "";
						if (file) read(file);
					}}
				/>
				<button type="button" className="pn-btn" disabled={reading} onClick={() => inputRef.current?.click()}>
					{reading ? "Reading…" : "Load results file…"}
				</button>
			</div>
			<AreaRunForm />
			{numbered.length === 0 ? (
				<p className="pn-empty">No AI runs on this slide yet.</p>
			) : (
				<div className="ai-runs" data-version={version}>
					{byModel(numbered).map(([model, rows]) => (
						<section key={model} aria-label={`${model} runs`}>
							<h3 className="pn-sec-h ai-model">
								<button type="button" className="pn-fold" aria-expanded={!folded.has(model)} onClick={() => fold(model)}>
									<Icon svg={folded.has(model) ? chevronRightSvg : chevronDownSvg} size={10} />
									{model}
								</button>
								<span className="pn-num">{rows.length}</span>
							</h3>
							{!folded.has(model) && (
								<ul>
									{rows.map(({ run, title }) => (
										<RunRow
											key={run.id}
											run={run}
											title={title}
											on={shown.has(run.id)}
											live={live}
											now={now}
											picked={picked.get(run.id)}
											onToggle={() => toggle(run.id)}
											onPick={(index) => pick(run.id, index)}
											onRemove={() => remove(run.id)}
											// Only a run you asked for, while it's going.
											onStop={
												run.status === "running" && queue.jobs.some((j) => j.id === run.id && j.status === "running" && j.requestedBy === user.id)
													? () => cancelRun(run.id).catch(() => addToast("Couldn't stop the run", "error"))
													: undefined
											}
											onReuse={
												run.area && live === "connected" && !user.guest
													? () => {
															setAreaTool(null);
															setArea({ points: run.area!, size: `same as ${title}` });
														}
													: undefined
											}
										/>
									))}
								</ul>
							)}
						</section>
					))}
				</div>
			)}
		</div>
	);
}

interface RunRowProps {
	run: AiRun;
	title: string;
	on: boolean;
	live: LiveStatus;
	now: number;
	picked?: ReadonlySet<number>;
	onToggle: () => void;
	// null shows every type again.
	onPick: (classIndex: number | null) => void;
	onRemove: () => void;
	onStop?: () => void;
	// Picks its area, to run something else on.
	onReuse?: () => void;
}

function RunRow({ run, title, on, live, now, picked, onToggle, onPick, onRemove, onStop, onReuse }: RunRowProps) {
	const { active, canEdit } = useCollectionContext();
	const { importInto } = useCollectionFiles();
	const { openGroup } = useToolbarContext();
	const { addToast } = useToastContext();
	const [saving, setSaving] = useState<"counts" | "outlines" | null>(null);

	const { current: slice } = useSliceContext();
	const cells = cellsIn(run);
	const left = timeLeft(run, now);
	const gap = missing(run);
	const { detectToHub, hubToScreen } = latency(run);
	const took = run.startedAt === null ? null : (run.finishedAt ?? (run.status === "running" ? now : null)) ?? null;
	const busy = run.status === "running";
	// Open in saves only the picked types, if any are.
	const toSave = cellsIn(run, picked);
	const tooManyOutlines = toSave > MAX_OUTLINE_ANNOTATIONS;
	const tooManyDots = toSave > MAX_COUNT_DOTS;
	const fewest = run.classes.map((c, i) => ({ name: c.name, n: run.cells[i].length })).sort((a, b) => a.n - b.n)[0]?.name;
	const pickHint = `${on ? "Click" : "Show the run and click"} ${fewest ?? "a type"} above to save only that.`;

	const open = (kind: "counts" | "outlines") => {
		if (!active) return;
		const name = groupName(run, title);
		setSaving(kind);
		importInto(active.collectionId, parseImport(runAsImport(run, kind, name, picked)))
			.then((saved) => {
				const groups = kind === "counts" ? (saved.cellCountGroups ?? []) : saved.groups;
				const group = groups.find((g) => g.name === name) ?? groups[0];
				if (group) openGroup(kind === "counts" ? "cellcount" : "annotations", group.id);
			})
			.catch(() => addToast(`Couldn't save ${title} to ${active.collectionName}`, "error"))
			.finally(() => setSaving(null));
	};

	const downloadTimings = () => {
		const url = URL.createObjectURL(new Blob([timingsCsv(run)], { type: "text/csv" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = `${run.slideId}-${title.replace(/\s+/g, "-").toLowerCase()}-timings.csv`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const noSave = !active ? "Open a collection first" : !canEdit ? "You can only look at this collection" : busy ? "Wait for the run to finish" : run.fetching ? "Wait for its earlier cells" : null;

	return (
		<li className={`ai-run${on ? " on" : ""}`}>
			<div className="ai-run-top">
				<button
					type="button"
					className={`pn-ib${on ? " on" : ""}`}
					aria-pressed={on}
					aria-label={`${on ? "Hide" : "Show"} ${title}`}
					title={on ? "Hide on the slide" : "Show on the slide"}
					onClick={onToggle}
				>
					<Icon svg={on ? eyeSvg : eyeOffSvg} size={16} />
				</button>
				<div className="ai-run-name">
					<strong>{title}</strong>
					<span className={`ai-status ai-status-${run.status}`}>{STATUS[run.status]}</span>
				</div>
				{onStop && (
					<button type="button" className="ai-link" aria-label={`Stop ${title}`} onClick={onStop}>
						Stop
					</button>
				)}
				{run.source === "file" && (
					<button type="button" className="pn-ib" aria-label={`Remove ${title}`} title="Remove from this list" onClick={onRemove}>
						<Icon svg={closeSvg} size={14} />
					</button>
				)}
			</div>
			<dl className="ai-facts">
				<dt>Detector</dt>
				<dd>{run.model ?? "Not recorded"}</dd>
				<dt>Covers</dt>
				<dd>
					{run.area ? "A drawn area" : run.bySlice ? `All ${run.bySlice.length} slices` : "The whole slide"}
					{onReuse && (
						<button type="button" className="ai-link" aria-label={`Use the area of ${title}`} title="Pick this area, to run another model on it" onClick={onReuse}>
							Use this area
						</button>
					)}
				</dd>
				<dt>Time</dt>
				<dd>
					{run.startedAt === null ? "Not recorded" : `${clock(run.startedAt)}${took === null ? "" : `, ${busy ? "running " : "took "}${duration(took - run.startedAt)}`}`}
					{left !== null && `, about ${duration(left)} left`}
				</dd>
				{run.fileName && (
					<>
						<dt>File</dt>
						<dd className="ai-file" title={run.fileName}>
							{run.fileName}
						</dd>
					</>
				)}
			</dl>
			{busy && run.totalBatches && (
				<div className="ai-progress" role="progressbar" aria-valuemin={0} aria-valuemax={run.totalBatches} aria-valuenow={run.done} aria-label={`${title} progress`}>
					<span style={{ width: `${progress(run) * 100}%` }} />
				</div>
			)}
			<ul className={`ai-classes${picked ? " some" : ""}`} aria-label="Cell types">
				{run.classes.map((c, i) => (
					<li key={c.name}>
						<button type="button" aria-pressed={picked?.has(i) ?? false} disabled={!on} title={on ? (picked?.has(i) ? "Stop showing only this" : "Show only this") : "Show the run first"} onClick={() => onPick(i)}>
							<span className="ai-swatch" style={{ background: c.colour }} aria-hidden="true" />
							{c.name} <span className="pn-num">{run.cells[i].length.toLocaleString()}</span>
						</button>
					</li>
				))}
			</ul>
			{on && (
				<p className="pn-meta ai-counts">
					{picked ? (
						<button type="button" className="ai-link" onClick={() => onPick(null)}>
							Show every type
						</button>
					) : (
						`Click a type to show only that.${cells > ALL_OUTLINES_MAX ? " Zoomed out, colours are the most common type in each spot." : ""}`
					)}
				</p>
			)}
			<p className="pn-meta ai-counts">
				{busy && run.totalBatches ? `${run.done.toLocaleString()} of ${run.totalBatches.toLocaleString()} batches, ` : ""}
				{cells.toLocaleString()} cells
				{run.bySlice && `, ${countOf(cellsOn(run, slice)).toLocaleString()} on slice ${slice + 1}`}
				{run.cleanedCells !== null && `, ${run.cleanedCells.toLocaleString()} after removing repeats`}
			</p>
			{gap > 0 && run.fetching && <p className="pn-note">Getting {gap.toLocaleString()} earlier batches…</p>}
			{gap > 0 && !run.fetching && !on && <p className="pn-note">{gap.toLocaleString()} batches aren't loaded here. Show it on the slide to get them.</p>}
			{gap > 0 && !run.fetching && on && live === "connected" && (
				<p className="pn-note warn">{gap.toLocaleString()} batches are missing here and the hub doesn't have them. The run's final file has every cell.</p>
			)}
			{run.skipped > 0 && <p className="pn-note warn">{run.skipped} in the file weren't outlines, or had broken rings.</p>}
			{run.source === "live" && (
				<p className="pn-meta ai-latency" title="Median time from a batch being detected to reaching the hub, and from the hub to being drawn here">
					Detect to hub {ms(detectToHub)}, hub to screen {ms(hubToScreen)}
					{run.timings.length > 0 && (
						<button type="button" className="ai-link" onClick={downloadTimings}>
							Timings CSV
						</button>
					)}
				</p>
			)}
			{tooManyDots && !busy && (
				<p className="pn-note">
					{toSave.toLocaleString()} cells is too many to open. {pickHint}
				</p>
			)}
			<div className="ai-open">
				<button
					type="button"
					className="pn-btn"
					disabled={!!noSave || !!saving || toSave === 0 || tooManyDots}
					title={
						noSave ??
						(tooManyDots
							? `Too many cells for a cell count (over ${MAX_COUNT_DOTS.toLocaleString()}). ${pickHint}`
							: `Save ${toSave.toLocaleString()} cells to ${active?.collectionName} as a cell count group`)
					}
					onClick={() => open("counts")}
				>
					{saving === "counts" ? "Saving…" : "Open in Cell Count"}
				</button>
				<button
					type="button"
					className="pn-btn"
					disabled={!!noSave || !!saving || toSave === 0 || tooManyOutlines}
					title={
						noSave ??
						(tooManyOutlines
							? `Too many outlines to save as annotations (over ${MAX_OUTLINE_ANNOTATIONS.toLocaleString()}). ${pickHint}`
							: `Save ${toSave.toLocaleString()} outlines to ${active?.collectionName} as an annotation group`)
					}
					onClick={() => open("outlines")}
				>
					{saving === "outlines" ? "Saving…" : "Open in Annotations"}
				</button>
			</div>
		</li>
	);
}

export default AiPanel;
