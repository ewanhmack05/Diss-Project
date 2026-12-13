import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type Map from "ol/Map";
import type { ShapeTool } from "../annotation/Tools";
import { setHandTracking } from "./handTrackingSwitch";
import { startTracker, type Tracker, type TrackerFrame } from "./tracker";
import { loadCalibration, saveCalibration, type SavedCalibration } from "./calibration";
import { createPen } from "./pen";
import { createPenBridge, penMode, type PenMode } from "./penBridge";
import { summarise } from "./accuracy";
import { bounds, grow } from "./crops";
import { loadExposure, saveExposure, sliderToValue, valueToSlider } from "./exposure";
import CalibrationScreen from "./CalibrationScreen";
import AccuracyTest, { type HarnessLink } from "./AccuracyTest";
import "./HandTracking.css";

type FrameListener = (frame: TrackerFrame) => void;

// How many frames the fps and lag numbers are taken over.
const STATS_FRAMES = 60;

interface HandTrackingProps {
	map: Map | null;
	activeTool: ShapeTool | null;
}

// The camera, calibration, cursor and card while hand tracking is on. Loaded
// only then (see HandTracking.tsx), so MediaPipe isn't in everyone's bundle.
function HandTrackingSession({ map, activeTool }: HandTrackingProps) {
	const [tracker, setTracker] = useState<Tracker | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [calibration, setCalibration] = useState<SavedCalibration | null>(null);
	const [calibrating, setCalibrating] = useState(false);
	const [measuring, setMeasuring] = useState(false);
	const [stats, setStats] = useState<{ fps: number; lagMs: number | null; ratio: number | null; hand: boolean; handPx: number | null }>({
		fps: 0,
		lagMs: null,
		ratio: null,
		hand: false,
		handPx: null,
	});
	// Slider position 0 to 1, or null for the camera's own auto exposure.
	const [exposure, setExposure] = useState<number | null>(null);
	const [windowSize, setWindowSize] = useState({ width: window.innerWidth, height: window.innerHeight });

	const listeners = useRef(new Set<FrameListener>());
	const subscribe = useCallback((listener: FrameListener) => {
		listeners.current.add(listener);
		return () => void listeners.current.delete(listener);
	}, []);
	const previewRef = useRef<HTMLDivElement>(null);
	const cursorRef = useRef<HTMLDivElement>(null);
	const activeToolRef = useRef(activeTool);
	useEffect(() => {
		activeToolRef.current = activeTool;
	}, [activeTool]);
	const harness = useRef<HarnessLink>({ element: null, mode: null, onFrame: null });
	const linkHarness = useCallback((patch: Partial<HarnessLink>) => Object.assign(harness.current, patch), []);
	const lagRef = useRef<number[]>([]);
	const medianLag = useCallback(() => summarise(lagRef.current), []);
	const penRatio = useRef<number | null>(null);

	useEffect(() => {
		let cancelled = false;
		let started: Tracker | null = null;
		startTracker((frame) => listeners.current.forEach((listener) => listener(frame)))
			.then((t) => {
				if (cancelled) return t.stop();
				started = t;
				setTracker(t);
				const savedExposure = t.exposure && loadExposure(localStorage, t.cameraId);
				if (t.exposure && savedExposure !== null) {
					setExposure(valueToSlider(t.exposure, savedExposure));
					t.setExposure(savedExposure).catch(() => {});
				}
				const saved = loadCalibration(localStorage, t.cameraId);
				setCalibration(saved);
				if (!saved) setCalibrating(true);
			})
			.catch((e: Error) => !cancelled && setError(e.message));
		return () => {
			cancelled = true;
			started?.stop();
		};
	}, []);

	useEffect(() => {
		const onResize = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight });
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	useEffect(() => {
		const preview = previewRef.current;
		if (!tracker || !preview) return;
		preview.appendChild(tracker.video);
		return () => tracker.video.remove();
	}, [tracker]);

	// fps and lag, every half second rather than every frame.
	useEffect(() => {
		if (!tracker) return;
		const times: number[] = [];
		let hand = false;
		let handPx: number | null = null;
		const unsubscribe = subscribe((frame) => {
			times.push(frame.t);
			if (times.length > STATS_FRAMES) times.shift();
			hand = frame.hand !== null;
			if (frame.hand) {
				const box = bounds(frame.hand);
				handPx = Math.round(Math.max(box.w, box.h));
			}
		});
		const timer = setInterval(() => {
			const span = times.length > 1 ? (times[times.length - 1] - times[0]) / 1000 : 0;
			setStats({
				fps: span > 0 ? Math.round((times.length - 1) / span) : 0,
				lagMs: summarise(lagRef.current)?.median ?? null,
				ratio: hand ? penRatio.current : null,
				hand,
				handPx,
			});
		}, 500);
		return () => {
			unsubscribe();
			clearInterval(timer);
		};
	}, [tracker, subscribe]);

	// Once calibrated, only search the projected window and a margin round it
	// for the hand - a hand reaching in from the side is caught at the edge.
	useEffect(() => {
		if (!tracker) return;
		const points = calibration?.cameraPoints;
		const frame = { w: tracker.video.videoWidth, h: tracker.video.videoHeight };
		tracker.setArea(points ? grow(bounds(points), 0.15, frame) : null);
	}, [tracker, calibration]);

	// The pen: camera frame to cursor and pointer events.
	const pen = useMemo(() => (calibration ? createPen(calibration.homography) : null), [calibration]);
	useEffect(() => {
		if (!pen || calibrating || !map) return;
		let bridge: { element: HTMLElement; pen: ReturnType<typeof createPenBridge> } | null = null;
		const cursor = cursorRef.current;
		const lift = () => {
			bridge?.pen.lift();
			bridge = null;
		};
		const unsubscribe = subscribe((frame) => {
			const state = pen.step(frame.hand, frame.t);
			penRatio.current = state?.ratio ?? null;
			harness.current.onFrame?.(state, frame.t);
			if (!state) {
				lift();
				if (cursor) cursor.hidden = true;
				return;
			}
			const { x, y } = state.point;
			if (cursor) {
				cursor.hidden = false;
				cursor.style.transform = `translate(${x}px, ${y}px)`;
				cursor.classList.toggle("hand-cursor-down", state.down);
			}
			const element = harness.current.element ?? map.getViewport();
			const mode: PenMode | null = harness.current.element ? harness.current.mode : penMode(activeToolRef.current);
			if (bridge && bridge.element !== element) lift();
			if (!mode) return;
			bridge ??= { element, pen: createPenBridge(element) };
			bridge.pen.update(x, y, state.down, mode, frame.t);
			// Camera to pointer event, where the browser says when the frame was taken.
			if (frame.capturedAt !== null) {
				lagRef.current.push(performance.now() - frame.capturedAt);
				if (lagRef.current.length > STATS_FRAMES) lagRef.current.shift();
			}
		});
		return () => {
			unsubscribe();
			lift();
			if (cursor) cursor.hidden = true;
		};
	}, [pen, calibrating, map, subscribe]);

	const changeExposure = (position: number | null) => {
		if (!tracker?.exposure) return;
		const value = position === null ? null : sliderToValue(tracker.exposure, position);
		setExposure(position);
		saveExposure(localStorage, tracker.cameraId, value);
		tracker.setExposure(value).catch(() => {});
	};

	const onCalibrated = (saved: SavedCalibration) => {
		if (tracker) saveCalibration(localStorage, tracker.cameraId, saved);
		setCalibration(saved);
		setCalibrating(false);
	};

	const sizeChanged = calibration && (calibration.width !== windowSize.width || calibration.height !== windowSize.height);

	return (
		<>
			<div ref={cursorRef} className="hand-cursor" hidden aria-hidden="true" />
			<section className="hand-tracking-card" aria-label="Hand tracking">
				<div className="hand-tracking-header">
					<strong>Hand tracking</strong>
					<button type="button" className="hand-tracking-link" onClick={() => setHandTracking(false)}>
						Turn off
					</button>
				</div>
				{error ? (
					<p className="hand-tracking-error" role="alert">
						{error}
					</p>
				) : (
					<>
						<p className="hand-tracking-privacy">The camera video stays in this browser. Nothing is recorded or sent.</p>
						<div ref={previewRef} className="hand-tracking-preview">
							{!tracker && <span>Starting the camera…</span>}
						</div>
						{tracker && (
							<p className="hand-tracking-stats" aria-live="off">
								{stats.hand ? "Hand seen" : "Looking for a hand"} · {stats.fps} fps
								{stats.handPx !== null && ` · hand ${stats.handPx}px`}
								{stats.lagMs !== null && ` · ${Math.round(stats.lagMs)} ms camera to pen`}
								{stats.ratio !== null && ` · pinch ${stats.ratio.toFixed(2)}`}
							</p>
						)}
						{tracker?.exposure && (
							<div className="hand-tracking-exposure">
								<label>
									Camera exposure
									<input
										type="range"
										min={0}
										max={1}
										step={0.01}
										value={exposure ?? valueToSlider(tracker.exposure, tracker.exposure.value)}
										onChange={(e) => changeExposure(Number(e.target.value))}
									/>
								</label>
								<button type="button" className="hand-tracking-link" disabled={exposure === null} onClick={() => changeExposure(null)}>
									{exposure === null ? "Auto" : "Back to auto"}
								</button>
							</div>
						)}
						{sizeChanged && (
							<p className="hand-tracking-warning" role="status">
								The window is a different size from when it was calibrated ({calibration.width}×{calibration.height}). Go full screen or recalibrate.
							</p>
						)}
						{tracker && (
							<div className="hand-tracking-actions">
								<button type="button" onClick={() => setCalibrating(true)}>
									{calibration ? "Recalibrate" : "Calibrate"}
								</button>
								<button type="button" disabled={!calibration} onClick={() => setMeasuring(true)}>
									Measure accuracy
								</button>
							</div>
						)}
					</>
				)}
			</section>
			{calibrating && tracker && (
				<CalibrationScreen
					subscribe={subscribe}
					onDone={onCalibrated}
					onCancel={() => (calibration ? setCalibrating(false) : setHandTracking(false))}
				/>
			)}
			{measuring && calibration && (
				<AccuracyTest
					link={linkHarness}
					camera={tracker?.cameraLabel ?? ""}
					calibratedAt={calibration.at}
					lagMs={medianLag}
					onClose={() => setMeasuring(false)}
				/>
			)}
		</>
	);
}

export default HandTrackingSession;
export type { HandTrackingProps };
