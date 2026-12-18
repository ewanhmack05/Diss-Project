import { useEffect, useRef, useState } from "react";
import { useAiRunsContext } from "../../context/AiRunsContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useToastContext } from "../../context/ToastContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import Icon from "../../icons/Icon";
import eyeSvg from "../../icons/eye.svg?raw";
import eyeOffSvg from "../../icons/eye-off.svg?raw";
import closeSvg from "../../icons/close.svg?raw";
import { parseImport } from "../collections/collectionGeoJson";
import { useCollectionFiles } from "../collections/useCollectionFiles";
import {
	cellsIn,
	groupName,
	latency,
	progress,
	runAsImport,
	timeLeft,
	timingsCsv,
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
	const { runs, version, shown, live, toggle, loadFile, remove } = useAiRunsContext();
	const { addToast } = useToastContext();
	const inputRef = useRef<HTMLInputElement>(null);
	const [reading, setReading] = useState(false);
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
			{numbered.length === 0 ? (
				<p className="pn-empty">No AI runs on this slide yet. Start CellViT++ with scripts/cellvit/detect.sh, or load a results file.</p>
			) : (
				<ul className="ai-runs" data-version={version}>
					{numbered.map(({ run, title }) => (
						<RunRow key={run.id} run={run} title={title} on={shown.has(run.id)} now={now} onToggle={() => toggle(run.id)} onRemove={() => remove(run.id)} />
					))}
				</ul>
			)}
		</div>
	);
}

interface RunRowProps {
	run: AiRun;
	title: string;
	on: boolean;
	now: number;
	onToggle: () => void;
	onRemove: () => void;
}

function RunRow({ run, title, on, now, onToggle, onRemove }: RunRowProps) {
	const { active, canEdit } = useCollectionContext();
	const { importInto } = useCollectionFiles();
	const { openGroup } = useToolbarContext();
	const { addToast } = useToastContext();
	const [saving, setSaving] = useState<"counts" | "outlines" | null>(null);

	const cells = cellsIn(run);
	const left = timeLeft(run, now);
	const { detectToHub, hubToScreen } = latency(run);
	const took = run.startedAt === null ? null : (run.finishedAt ?? (run.status === "running" ? now : null)) ?? null;
	const busy = run.status === "running";
	const tooManyOutlines = cells > MAX_OUTLINE_ANNOTATIONS;

	const open = (kind: "counts" | "outlines") => {
		if (!active) return;
		const name = groupName(run, title);
		setSaving(kind);
		importInto(active.collectionId, parseImport(runAsImport(run, kind, name)))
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

	const noSave = !active ? "Open a collection first" : !canEdit ? "You can only look at this collection" : busy ? "Wait for the run to finish" : null;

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
				{run.source === "file" && (
					<button type="button" className="pn-ib" aria-label={`Remove ${title}`} title="Remove from this list" onClick={onRemove}>
						<Icon svg={closeSvg} size={14} />
					</button>
				)}
			</div>
			<dl className="ai-facts">
				<dt>Model</dt>
				<dd>{run.model ?? "Not recorded"}</dd>
				<dt>Type</dt>
				<dd>{run.classifier ?? "Not recorded"}</dd>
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
				<div className="ai-progress" role="progressbar" aria-valuemin={0} aria-valuemax={run.totalBatches} aria-valuenow={run.seen.size} aria-label={`${title} progress`}>
					<span style={{ width: `${progress(run) * 100}%` }} />
				</div>
			)}
			<ul className="ai-classes">
				{run.classes.map((c, i) => (
					<li key={c.name}>
						<span className="ai-swatch" style={{ background: c.colour }} aria-hidden="true" />
						{c.name} <span className="pn-num">{run.cells[i].length.toLocaleString()}</span>
					</li>
				))}
			</ul>
			<p className="pn-meta ai-counts">
				{busy && run.totalBatches ? `${run.seen.size.toLocaleString()} of ${run.totalBatches.toLocaleString()} batches, ` : ""}
				{cells.toLocaleString()} cells
				{run.cleanedCells !== null && `, ${run.cleanedCells.toLocaleString()} after removing repeats`}
			</p>
			{run.truncated && <p className="pn-note warn">Started watching late: the hub only kept part of this run, so earlier cells are missing.</p>}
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
			<div className="ai-open">
				<button type="button" className="pn-btn" disabled={!!noSave || !!saving || cells === 0} title={noSave ?? `Save to ${active?.collectionName} as a cell count group`} onClick={() => open("counts")}>
					{saving === "counts" ? "Saving…" : "Open in Cell Count"}
				</button>
				<button
					type="button"
					className="pn-btn"
					disabled={!!noSave || !!saving || cells === 0 || tooManyOutlines}
					title={
						noSave ??
						(tooManyOutlines
							? `Too many outlines to save as annotations (over ${MAX_OUTLINE_ANNOTATIONS.toLocaleString()}). Cell Count takes any number.`
							: `Save to ${active?.collectionName} as an annotation group`)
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
