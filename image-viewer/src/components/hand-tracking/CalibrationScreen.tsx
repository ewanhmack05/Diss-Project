import { useEffect, useRef, useState, type CSSProperties } from "react";
import { calibrationTargets, heldPoint, HOLD_MS, HOLD_RADIUS_SHARE, type Sample, type SavedCalibration } from "./calibration";
import { solveHomography, type Point } from "./homography";
import { INDEX_TIP } from "./pinch";
import type { TrackerFrame } from "./tracker";

interface CalibrationScreenProps {
	subscribe: (listener: (frame: TrackerFrame) => void) => () => void;
	onDone: (calibration: SavedCalibration) => void;
	onCancel: () => void;
}

// Full screen, four targets one at a time. Hold a fingertip on each for a
// second. Escape cancels.
function CalibrationScreen({ subscribe, onDone, onCancel }: CalibrationScreenProps) {
	const [started, setStarted] = useState(false);
	const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
	const [step, setStep] = useState(0);
	const [progress, setProgress] = useState(0);
	const [hand, setHand] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const found = useRef<Point[]>([]);
	// The parent re-renders every half second; a new onDone mustn't restart the hold.
	const onDoneRef = useRef(onDone);
	useEffect(() => {
		onDoneRef.current = onDone;
	}, [onDone]);
	const targets = calibrationTargets(size.width, size.height);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
		// Targets found at the old size no longer line up, so start over.
		const onResize = () => {
			setSize({ width: window.innerWidth, height: window.innerHeight });
			found.current = [];
			setStep(0);
		};
		window.addEventListener("keydown", onKey);
		window.addEventListener("resize", onResize);
		return () => {
			window.removeEventListener("keydown", onKey);
			window.removeEventListener("resize", onResize);
		};
	}, [onCancel]);

	useEffect(() => {
		if (!started || step >= 4) return;
		let samples: Sample[] = [];
		return subscribe((frame) => {
			setHand(frame.hand !== null);
			if (!frame.hand) {
				samples = [];
				setProgress(0);
				return;
			}
			samples.push({ t: frame.t, p: frame.hand[INDEX_TIP] });
			// A bit more than the hold, so the check stays cheap.
			samples = samples.filter((s) => frame.t - s.t <= HOLD_MS * 1.5);
			const held = heldPoint(samples, frame.t, HOLD_MS, frame.width * HOLD_RADIUS_SHARE);
			setProgress(held.progress);
			if (!held.point) return;
			found.current[step] = held.point;
			samples = [];
			setProgress(0);
			setStep(step + 1);
			if (step < 3) return;
			try {
				const homography = solveHomography(found.current, calibrationTargets(size.width, size.height));
				onDoneRef.current({ homography, width: size.width, height: size.height, at: new Date().toISOString(), cameraPoints: [...found.current] });
			} catch (e) {
				setError((e as Error).message);
			}
		});
	}, [started, step, size, subscribe]);

	const start = () => {
		// The window is calibrated at the size it's at, so do it full screen.
		document.documentElement.requestFullscreen?.().catch(() => {});
		found.current = [];
		setError(null);
		setStep(0);
		setStarted(true);
	};

	const target = targets[step];
	return (
		<div className="hand-overlay" role="dialog" aria-label="Calibrate hand tracking">
			{!started || error ? (
				<div className="hand-overlay-panel">
					<h2>Calibrate hand tracking</h2>
					{error ? (
						<p className="hand-tracking-error" role="alert">
							{error} Make sure the camera can see the whole projected image, and try again.
						</p>
					) : (
						<p>
							Four targets appear near the corners, one at a time. Hold the tip of your forefinger on each until its ring fills - about a
							second. The viewer goes full screen first. Do this again if the camera or projector moves.
						</p>
					)}
					<div className="hand-tracking-actions">
						<button type="button" onClick={start}>
							{error ? "Try again" : "Start"}
						</button>
						<button type="button" onClick={onCancel}>
							Cancel
						</button>
					</div>
				</div>
			) : (
				<>
					<p className="hand-overlay-hint">
						Target {Math.min(step + 1, 4)} of 4 · {hand ? "hold your fingertip on the target" : "no hand seen"} · Escape to cancel
					</p>
					{target && (
						<div
							className="hand-target"
							style={{ left: target.x, top: target.y, "--progress": progress } as CSSProperties}
							aria-hidden="true"
						/>
					)}
				</>
			)}
		</div>
	);
}

export default CalibrationScreen;
