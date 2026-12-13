import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
	circleFit,
	distance,
	mmPerPx,
	rectangleError,
	rectangleGesture,
	rectangleTarget,
	strokeGesture,
	summarise,
	targetPoints,
	type PenEvent,
	type Summary,
} from "./accuracy";
import type { Point } from "./homography";
import type { PenState } from "./pen";
import { PEN_POINTER_ID, type PenMode } from "./penBridge";

// The accuracy and timing harness: 20 targets to pinch (or click) on, a
// minute of moving the hand without pinching, three rectangles and three
// freehand circles. Run it with the hand and again with the mouse, then
// download the JSON into docs/evaluation-data/. See docs/hand-tracking.md.

// HandTracking reads this to send the pen here instead of to the map. The
// harness sets it through the link prop.
interface HarnessLink {
	element: HTMLElement | null;
	mode: PenMode | null;
	onFrame: ((state: PenState | null, t: number) => void) | null;
}

type Input = "hand" | "mouse";
type Step = "setup" | "targets" | "idle" | "rectangle" | "freehand" | "results";

const TRIALS = 3;
const IDLE_SECONDS = 60;

interface Conditions {
	projectedWidthMm: number;
	roomLight: string;
	projector: string;
	camera: string;
	distance: string;
	notes: string;
}

type RatioSample = { t: number; ratio: number | null; down: boolean };

interface TargetHit {
	target: Point;
	hit: Point;
	errorPx: number;
	ms: number;
}

interface RectangleTrial {
	target: { left: number; top: number; right: number; bottom: number };
	start: Point;
	end: Point;
	ms: number;
	cornerErrorPx: number;
}

interface FreehandTrial {
	centre: Point;
	radius: number;
	ms: number;
	points: number;
	meanDeviationPx: number;
	coverage: number;
}

interface AccuracyTestProps {
	link: (patch: Partial<HarnessLink>) => void;
	camera: string;
	calibratedAt: string;
	lagMs: () => Summary | null;
	onClose: () => void;
}

const MODE_FOR_STEP: Record<Step, PenMode | null> = {
	setup: null,
	targets: "click",
	idle: "click",
	rectangle: "press-release",
	freehand: "drag",
	results: null,
};

function stamp(date: Date) {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function round(n: number, places = 1) {
	const f = 10 ** places;
	return Math.round(n * f) / f;
}

const roundPoint = (p: Point) => ({ x: round(p.x), y: round(p.y) });

function roundSummary(s: Summary | null, scale = 1) {
	return s && { count: s.count, median: round(s.median * scale), mean: round(s.mean * scale), p90: round(s.p90 * scale), max: round(s.max * scale) };
}

function AccuracyTest({ link, camera, calibratedAt, lagMs, onClose }: AccuracyTestProps) {
	const overlayRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [size] = useState({ width: window.innerWidth, height: window.innerHeight });
	const [input, setInput] = useState<Input>("hand");
	const [conditions, setConditions] = useState<Conditions>({ projectedWidthMm: 0, roomLight: "", projector: "", camera, distance: "", notes: "" });
	const [step, setStep] = useState<Step>("setup");
	const [trial, setTrial] = useState(0);
	const [hits, setHits] = useState<TargetHit[]>([]);
	const [rectangles, setRectangles] = useState<RectangleTrial[]>([]);
	const [freehand, setFreehand] = useState<FreehandTrial[]>([]);
	const [idle, setIdle] = useState<{ startedAt: number | null; left: number; downs: number }>({ startedAt: null, left: IDLE_SECONDS, downs: 0 });
	const [preview, setPreview] = useState<{ start: Point; end: Point } | null>(null);
	const ratios = useRef<RatioSample[]>([]);
	// Taken when the last trial ends, so the results don't read refs while rendering.
	const [finished, setFinished] = useState<{ at: Date; lag: Summary | null; ratios: RatioSample[] } | null>(null);

	const targets = useMemo(() => targetPoints(size.width, size.height), [size]);
	const circle = useMemo(() => ({ centre: { x: size.width / 2, y: size.height / 2 }, radius: Math.min(size.width, size.height) * 0.25 }), [size]);
	const shownAt = useRef(0);

	// Point the pen here while open, back at the map when closed.
	useEffect(() => {
		link({ element: overlayRef.current });
		return () => link({ element: null, mode: null, onFrame: null });
	}, [link]);
	useEffect(() => {
		link({ mode: input === "hand" ? MODE_FOR_STEP[step] : null });
	}, [link, input, step]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	useEffect(() => {
		shownAt.current = performance.now();
	}, [step, hits.length]);

	// The minute of not pinching: a pinch ratio trace too, for tuning the thresholds.
	useEffect(() => {
		if (step !== "idle" || idle.startedAt === null) return;
		const startedAt = idle.startedAt;
		link({
			onFrame: (state, t) =>
				ratios.current.push({ t: round(t - startedAt, 0), ratio: state?.ratio == null ? null : round(state.ratio, 3), down: state?.down ?? false }),
		});
		const timer = setInterval(() => {
			const left = Math.max(0, IDLE_SECONDS - Math.floor((performance.now() - startedAt) / 1000));
			setIdle((current) => ({ ...current, left }));
			if (left === 0) {
				setStep("rectangle");
				setTrial(0);
			}
		}, 250);
		return () => {
			link({ onFrame: null });
			clearInterval(timer);
		};
	}, [link, step, idle.startedAt]);

	// Pointer events, from the mouse or the bridged pen, whichever this run is.
	useEffect(() => {
		const overlay = overlayRef.current;
		if (!overlay) return;
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d");
		const rect = rectangleGesture();
		const stroke = strokeGesture();
		let drawing = false;
		let rectStart: Point | null = null;

		const handle = (e: PointerEvent) => {
			const fromPen = e.pointerId === PEN_POINTER_ID;
			if ((input === "hand") !== fromPen) return;
			if ((e.target as HTMLElement).closest("button, input, textarea, label")) return;
			const ev: PenEvent = { type: e.type as PenEvent["type"], x: e.clientX, y: e.clientY, t: performance.now() };
			const p = { x: ev.x, y: ev.y };

			if (step === "targets" && ev.type === "pointerdown") {
				const target = targets[hits.length];
				const next = [...hits, { target, hit: p, errorPx: distance(target, p), ms: ev.t - shownAt.current }];
				setHits(next);
				if (next.length === targets.length) setStep(input === "hand" ? "idle" : "rectangle");
			} else if (step === "idle" && ev.type === "pointerdown" && idle.startedAt !== null) {
				setIdle((current) => ({ ...current, downs: current.downs + 1 }));
			} else if (step === "rectangle") {
				if (ev.type === "pointerdown" && !rectStart) rectStart = p;
				if (rectStart && ev.type === "pointermove") setPreview({ start: rectStart, end: p });
				const done = rect(ev);
				if (!done) return;
				const target = rectangleTarget(size.width, size.height, trial);
				setRectangles((current) => [...current, { target, ...done, ms: round(done.ms, 0), cornerErrorPx: rectangleError(done.start, done.end, target) }]);
				setPreview(null);
				if (trial + 1 < TRIALS) setTrial(trial + 1);
				else {
					setStep("freehand");
					setTrial(0);
				}
			} else if (step === "freehand") {
				if (ctx && canvas) {
					if (ev.type === "pointerdown") {
						ctx.clearRect(0, 0, canvas.width, canvas.height);
						ctx.beginPath();
						ctx.moveTo(p.x, p.y);
						drawing = true;
					} else if (drawing) {
						ctx.lineTo(p.x, p.y);
						ctx.stroke();
						if (ev.type === "pointerup") drawing = false;
					}
				}
				const done = stroke(ev);
				if (!done) return;
				const fit = circleFit(done.points, circle.centre, circle.radius);
				setFreehand((current) => [...current, { ...circle, ms: round(done.ms, 0), points: done.points.length, ...fit }]);
				ctx?.clearRect(0, 0, canvas!.width, canvas!.height);
				if (trial + 1 < TRIALS) setTrial(trial + 1);
				else {
					setStep("results");
					setFinished({ at: new Date(), lag: lagMs(), ratios: ratios.current });
				}
			}
		};
		const types = ["pointerdown", "pointermove", "pointerup"] as const;
		types.forEach((type) => overlay.addEventListener(type, handle));
		return () => types.forEach((type) => overlay.removeEventListener(type, handle));
	}, [step, trial, hits, input, idle.startedAt, targets, circle, size, lagMs]);

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx) return;
		canvas.width = size.width;
		canvas.height = size.height;
		ctx.lineWidth = 3;
		ctx.strokeStyle = getComputedStyle(canvas).color;
		ctx.lineJoin = "round";
		ctx.lineCap = "round";
	}, [size]);

	const begin = (e: FormEvent) => {
		e.preventDefault();
		if (!(conditions.projectedWidthMm > 0)) return;
		setHits([]);
		setRectangles([]);
		setFreehand([]);
		ratios.current = [];
		setFinished(null);
		setTrial(0);
		setPreview(null);
		setIdle({ startedAt: null, left: IDLE_SECONDS, downs: 0 });
		setStep("targets");
	};

	const scale = mmPerPx(conditions.projectedWidthMm || 1, size.width);
	const report = () => ({
		version: 1,
		input,
		at: finished?.at.toISOString() ?? null,
		conditions,
		window: size,
		mmPerPx: round(scale, 4),
		calibratedAt: input === "hand" ? calibratedAt : null,
		cameraToPenMs: input === "hand" ? roundSummary(finished?.lag ?? null) : null,
		targets: {
			px: roundSummary(summarise(hits.map((h) => h.errorPx))),
			mm: roundSummary(summarise(hits.map((h) => h.errorPx)), scale),
			ms: roundSummary(summarise(hits.map((h) => h.ms))),
			hits: hits.map((h) => ({
				target: roundPoint(h.target),
				hit: roundPoint(h.hit),
				errorPx: round(h.errorPx),
				errorMm: round(h.errorPx * scale),
				ms: round(h.ms, 0),
			})),
		},
		idle: input === "hand" ? { seconds: IDLE_SECONDS, unwantedPinches: idle.downs, ratios: finished?.ratios ?? [] } : null,
		rectangle: {
			ms: roundSummary(summarise(rectangles.map((r) => r.ms))),
			cornerErrorMm: roundSummary(summarise(rectangles.map((r) => r.cornerErrorPx)), scale),
			trials: rectangles.map((r) => ({
				target: { left: round(r.target.left), top: round(r.target.top), right: round(r.target.right), bottom: round(r.target.bottom) },
				start: roundPoint(r.start),
				end: roundPoint(r.end),
				ms: r.ms,
				cornerErrorPx: round(r.cornerErrorPx),
			})),
		},
		freehand: {
			ms: roundSummary(summarise(freehand.map((f) => f.ms))),
			deviationMm: roundSummary(summarise(freehand.map((f) => f.meanDeviationPx)), scale),
			trials: freehand.map((f) => ({
				...f,
				centre: roundPoint(f.centre),
				radius: round(f.radius),
				meanDeviationPx: round(f.meanDeviationPx),
				coverage: round(f.coverage, 2),
			})),
		},
	});

	const download = () => {
		const blob = new Blob([JSON.stringify(report(), null, "\t") + "\n"], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `hand-accuracy-${input}-${stamp(finished?.at ?? new Date())}.json`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const field = (key: Exclude<keyof Conditions, "projectedWidthMm">, label: string, placeholder: string) => (
		<label>
			{label}
			<input value={conditions[key]} placeholder={placeholder} onChange={(e) => setConditions({ ...conditions, [key]: e.target.value })} />
		</label>
	);

	const target = step === "targets" ? targets[hits.length] : null;
	const rectTarget = step === "rectangle" ? rectangleTarget(size.width, size.height, trial) : null;
	const verb = input === "hand" ? "Pinch" : "Click";
	const summary = step === "results" && finished ? report() : null;

	return (
		<div ref={overlayRef} className="hand-overlay hand-overlay-measure" role="dialog" aria-label="Measure hand tracking accuracy">
			<canvas ref={canvasRef} className="hand-measure-canvas" />
			{step === "setup" && (
				<form className="hand-overlay-panel" onSubmit={begin}>
					<h2>Measure accuracy</h2>
					<p>
						20 targets, then {input === "hand" ? "a minute of moving your hand without pinching, then " : ""}3 rectangles and 3 circles. Run it
						once with the hand and once with the mouse. Escape stops at any point.
					</p>
					<fieldset className="hand-measure-input">
						<legend>Input</legend>
						{(["hand", "mouse"] as Input[]).map((value) => (
							<label key={value}>
								<input type="radio" name="input" checked={input === value} onChange={() => setInput(value)} /> {value === "hand" ? "Hand" : "Mouse"}
							</label>
						))}
					</fieldset>
					<label>
						Projected width of this window on the wall (mm)
						<input
							type="number"
							min={1}
							required
							value={conditions.projectedWidthMm || ""}
							onChange={(e) => setConditions({ ...conditions, projectedWidthMm: Number(e.target.value) })}
						/>
					</label>
					{field("roomLight", "Room light", "e.g. blinds down, ceiling lights on")}
					{field("projector", "Projector", "make, model, brightness")}
					{field("camera", "Camera", "make, model, where it is")}
					{field("distance", "Distance", "camera to wall, person to wall")}
					{field("notes", "Notes", "anything else")}
					<div className="hand-tracking-actions">
						<button type="submit">Start</button>
						<button type="button" onClick={onClose}>
							Cancel
						</button>
					</div>
				</form>
			)}
			{target && (
				<>
					<p className="hand-overlay-hint">
						{verb} on the target · {hits.length + 1} of {targets.length}
					</p>
					<div className="hand-target hand-target-aim" style={{ left: target.x, top: target.y }} aria-hidden="true" />
				</>
			)}
			{step === "idle" && (
				<div className="hand-overlay-panel">
					<h2>A minute without pinching</h2>
					<p>Move your hand around in front of the wall as you would while talking - point, wave, turn it - but don't pinch.</p>
					{idle.startedAt === null ? (
						<div className="hand-tracking-actions">
							<button type="button" onClick={() => setIdle({ startedAt: performance.now(), left: IDLE_SECONDS, downs: 0 })}>
								Start the minute
							</button>
						</div>
					) : (
						<p className="hand-measure-count">
							{idle.left}s left · {idle.downs} unwanted pinch{idle.downs === 1 ? "" : "es"}
						</p>
					)}
				</div>
			)}
			{rectTarget && (
				<>
					<p className="hand-overlay-hint">
						Draw a rectangle over the dashed one - {input === "hand" ? "pinch on one corner, move, let go on the opposite one" : "drag, or click two corners"} ·{" "}
						{trial + 1} of {TRIALS}
					</p>
					<div className="hand-measure-rect" style={{ left: rectTarget.left, top: rectTarget.top, width: rectTarget.right - rectTarget.left, height: rectTarget.bottom - rectTarget.top }} />
					{preview && (
						<div
							className="hand-measure-rect hand-measure-drawn"
							style={{
								left: Math.min(preview.start.x, preview.end.x),
								top: Math.min(preview.start.y, preview.end.y),
								width: Math.abs(preview.end.x - preview.start.x),
								height: Math.abs(preview.end.y - preview.start.y),
							}}
						/>
					)}
				</>
			)}
			{step === "freehand" && (
				<>
					<p className="hand-overlay-hint">
						Trace the circle in one stroke - {input === "hand" ? "pinch, go round, let go" : "hold the button, go round, let go"} · {trial + 1} of {TRIALS}
					</p>
					<div
						className="hand-measure-circle"
						style={{ left: circle.centre.x - circle.radius, top: circle.centre.y - circle.radius, width: circle.radius * 2, height: circle.radius * 2 }}
					/>
				</>
			)}
			{summary && (
				<div className="hand-overlay-panel">
					<h2>Results - {input}</h2>
					<table className="hand-measure-results">
						<tbody>
							<tr>
								<th>Target error, median</th>
								<td>
									{summary.targets.mm?.median} mm ({summary.targets.px?.median} px)
								</td>
							</tr>
							<tr>
								<th>Target error, 90th percentile</th>
								<td>{summary.targets.mm?.p90} mm</td>
							</tr>
							{summary.idle && (
								<tr>
									<th>Unwanted pinches in a minute</th>
									<td>{summary.idle.unwantedPinches}</td>
								</tr>
							)}
							<tr>
								<th>Rectangle time, median</th>
								<td>{summary.rectangle.ms?.median} ms</td>
							</tr>
							<tr>
								<th>Freehand circle time, median</th>
								<td>{summary.freehand.ms?.median} ms</td>
							</tr>
							{summary.cameraToPenMs && (
								<tr>
									<th>Camera to pen, median</th>
									<td>{summary.cameraToPenMs.median} ms</td>
								</tr>
							)}
						</tbody>
					</table>
					<p>Save the file into docs/evaluation-data/ and write it up in docs/evaluation.md.</p>
					<div className="hand-tracking-actions">
						<button type="button" onClick={download}>
							Download JSON
						</button>
						<button type="button" onClick={() => setStep("setup")}>
							Run again
						</button>
						<button type="button" onClick={onClose}>
							Close
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

export default AccuracyTest;
export type { HarnessLink };
