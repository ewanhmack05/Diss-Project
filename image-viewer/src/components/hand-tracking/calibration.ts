import { isHomography, type Homography, type Point } from "./homography";

// Calibration: four targets near the corners of the window, the user holds a
// fingertip on each for a second, and the camera points they were held at
// give the homography. Saved per camera, with the window size it was taken
// at - the mapping is to window pixels, so a different size needs a redo.

type Sample = { t: number; p: Point };

// How long to hold still on a target, and how still: camera pixels, or a share
// of the frame's width (about 12px at 1920).
const HOLD_MS = 1000;
const HOLD_RADIUS_PX = 8;
const HOLD_RADIUS_SHARE = 0.006;
// How far in from the window's corners the targets sit, as a share of its size.
const TARGET_INSET = 0.1;

// Top left, top right, bottom right, bottom left.
function calibrationTargets(width: number, height: number, inset = TARGET_INSET): Point[] {
	const x0 = width * inset;
	const y0 = height * inset;
	const x1 = width * (1 - inset);
	const y1 = height * (1 - inset);
	return [
		{ x: x0, y: y0 },
		{ x: x1, y: y0 },
		{ x: x1, y: y1 },
		{ x: x0, y: y1 },
	];
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// If the fingertip has stayed within radius of its median for the last
// holdMs, that median - otherwise null. samples are oldest first; how far
// through the hold it is comes back too, for a progress ring.
function heldPoint(samples: Sample[], now: number, holdMs = HOLD_MS, radius = HOLD_RADIUS_PX): { point: Point | null; progress: number } {
	const recent: Sample[] = [];
	for (let i = samples.length - 1; i >= 0; i--) {
		recent.unshift(samples[i]);
		const centre = { x: median(recent.map((s) => s.p.x)), y: median(recent.map((s) => s.p.y)) };
		if (recent.some((s) => Math.hypot(s.p.x - centre.x, s.p.y - centre.y) > radius)) {
			recent.shift();
			break;
		}
	}
	if (recent.length === 0) return { point: null, progress: 0 };
	const span = now - recent[0].t;
	if (span < holdMs) return { point: null, progress: Math.max(0, span / holdMs) };
	return { point: { x: median(recent.map((s) => s.p.x)), y: median(recent.map((s) => s.p.y)) }, progress: 1 };
}

interface SavedCalibration {
	homography: Homography;
	width: number;
	height: number;
	at: string;
	// Where the four targets were in the camera, so the hand search can stick to the projected window.
	cameraPoints?: Point[];
}

const STORAGE_PREFIX = "hand-tracking-calibration:";

function storageKey(cameraId: string) {
	return STORAGE_PREFIX + (cameraId || "default");
}

function parseCalibration(text: string | null): SavedCalibration | null {
	if (!text) return null;
	try {
		const value = JSON.parse(text);
		if (!isHomography(value?.homography) || !(value.width > 0) || !(value.height > 0)) return null;
		const points = Array.isArray(value.cameraPoints) && value.cameraPoints.length === 4 && value.cameraPoints.every((p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
			? (value.cameraPoints as Point[]).map((p) => ({ x: p.x, y: p.y }))
			: undefined;
		return { homography: value.homography, width: value.width, height: value.height, at: String(value.at ?? ""), ...(points ? { cameraPoints: points } : {}) };
	} catch {
		return null;
	}
}

function loadCalibration(storage: Pick<Storage, "getItem">, cameraId: string): SavedCalibration | null {
	return parseCalibration(storage.getItem(storageKey(cameraId)));
}

function saveCalibration(storage: Pick<Storage, "setItem">, cameraId: string, calibration: SavedCalibration) {
	storage.setItem(storageKey(cameraId), JSON.stringify(calibration));
}

export { calibrationTargets, heldPoint, loadCalibration, saveCalibration, parseCalibration, storageKey, HOLD_MS, HOLD_RADIUS_PX, HOLD_RADIUS_SHARE };
export type { Sample, SavedCalibration };
