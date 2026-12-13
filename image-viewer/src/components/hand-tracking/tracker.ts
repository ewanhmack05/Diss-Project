import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { Landmark } from "./pinch";
import { createCropPlanner, toFrame, type Rect } from "./crops";
import { exposureConstraints, pickExposureControl, type ExposureCapabilities, type ExposureControl, type ExposureSettings } from "./exposure";

// The webcam and MediaPipe's hand landmarker. Everything runs in this page:
// the video never leaves the browser and nothing is recorded or sent.

interface TrackerFrame {
	// 21 landmarks in camera pixels, or null with no hand in view.
	hand: Landmark[] | null;
	width: number;
	height: number;
	// When the camera took the frame and when the landmarks were ready (performance.now() ms).
	capturedAt: number | null;
	t: number;
	// Following a hand with a crop round it, rather than searching tiles for one.
	following: boolean;
}

interface Tracker {
	video: HTMLVideoElement;
	cameraId: string;
	cameraLabel: string;
	// Narrows the search to part of the frame (camera pixels), e.g. the projected window. Null for all of it.
	setArea: (area: Rect | null) => void;
	// The camera's exposure control, if it has one. setExposure(null) puts it back on auto.
	exposure: ExposureControl | null;
	setExposure: (value: number | null) => Promise<void>;
	stop: () => void;
}

// Served from public/mediapipe by `npm run hand-assets`, not a CDN, so it works offline.
const ASSETS = `${import.meta.env.BASE_URL}mediapipe`;

class TrackerError extends Error {}

async function checkAssets() {
	const response = await fetch(`${ASSETS}/hand_landmarker.task`, { method: "HEAD" }).catch(() => null);
	const type = response?.headers.get("content-type") ?? "";
	// Vite answers a missing file with index.html.
	if (!response?.ok || type.includes("text/html")) {
		throw new TrackerError("The hand model isn't installed. Run `npm run hand-assets` in image-viewer, then try again.");
	}
}

async function openCamera(): Promise<MediaStream> {
	if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
		throw new TrackerError("The camera only works on localhost or https. Open the viewer on localhost on the machine with the webcam, or over https.");
	}
	try {
		return await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
	} catch (error) {
		const name = (error as DOMException)?.name;
		if (name === "NotAllowedError") throw new TrackerError("Camera access was refused. Allow it in the browser's site settings and turn hand tracking on again.");
		if (name === "NotFoundError" || name === "OverconstrainedError") throw new TrackerError("No camera found.");
		if (name === "NotReadableError") throw new TrackerError("The camera is in use by another program.");
		throw new TrackerError(`Couldn't open the camera: ${(error as Error)?.message ?? error}`);
	}
}

async function startTracker(onFrame: (frame: TrackerFrame) => void): Promise<Tracker> {
	await checkAssets();
	const stream = await openCamera();
	const video = document.createElement("video");
	let landmarker: HandLandmarker;
	try {
		const fileset = await FilesetResolver.forVisionTasks(`${ASSETS}/wasm`);
		landmarker = await HandLandmarker.createFromOptions(fileset, {
			baseOptions: { modelAssetPath: `${ASSETS}/hand_landmarker.task`, delegate: "GPU" },
			// Image mode: each call is a different crop (see crops.ts), so there's
			// nothing for video mode's own tracking to carry from one to the next.
			runningMode: "IMAGE",
			numHands: 1,
			// A hand at the wall is small and lit by the projector; the defaults (0.5) miss it more.
			minHandDetectionConfidence: 0.4,
			minHandPresenceConfidence: 0.4,
		});
		video.muted = true;
		video.playsInline = true;
		video.srcObject = stream;
		await video.play();
	} catch (error) {
		// Don't leave the camera light on.
		stream.getTracks().forEach((t) => t.stop());
		throw new TrackerError(`Hand tracking couldn't start: ${(error as Error)?.message ?? error}`);
	}

	const track = stream.getVideoTracks()[0];
	let stopped = false;
	let pending = 0;
	const width = video.videoWidth;
	const height = video.videoHeight;
	const planner = createCropPlanner({ w: width, h: height });
	const exposure = pickExposureControl(
		(track.getCapabilities?.() ?? {}) as ExposureCapabilities,
		track.getSettings() as ExposureSettings,
	);
	const canvas = new OffscreenCanvas(1, 1);
	const ctx = canvas.getContext("2d", { willReadFrequently: false })!;
	// The model shrinks its input anyway; past this, drawing a bigger crop only costs time.
	const MAX_CROP_PX = 512;

	const detectIn = (crop: Rect): Landmark[] | null => {
		const scale = Math.min(1, MAX_CROP_PX / Math.max(crop.w, crop.h));
		const w = Math.max(1, Math.round(crop.w * scale));
		const h = Math.max(1, Math.round(crop.h * scale));
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
		const raw = landmarker.detect(canvas).landmarks[0];
		return raw ? toFrame(raw, crop) : null;
	};

	const process = (capturedAt: number | null) => {
		if (stopped || video.readyState < 2) return;
		let hand: Landmark[] | null = null;
		for (const crop of planner.plan()) {
			hand = detectIn(crop);
			if (hand) break;
		}
		planner.found(hand);
		onFrame({ hand, width, height, capturedAt, t: performance.now(), following: planner.following });
	};

	// Once per new camera frame where the browser says so, otherwise once per screen frame.
	const hasFrameCallback = "requestVideoFrameCallback" in video;
	const onVideoFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
		if (stopped) return;
		process(meta.captureTime ?? null);
		pending = video.requestVideoFrameCallback(onVideoFrame);
	};
	const onAnimationFrame = () => {
		if (stopped) return;
		process(null);
		pending = requestAnimationFrame(onAnimationFrame);
	};
	if (hasFrameCallback) pending = video.requestVideoFrameCallback(onVideoFrame);
	else pending = requestAnimationFrame(onAnimationFrame);

	return {
		video,
		cameraId: track.getSettings().deviceId ?? "",
		cameraLabel: track.label,
		setArea: (area) => planner.setArea(area),
		exposure,
		setExposure: (value) => (exposure ? track.applyConstraints(exposureConstraints(exposure, value)) : Promise.resolve()),
		stop() {
			stopped = true;
			if (hasFrameCallback) video.cancelVideoFrameCallback(pending);
			else cancelAnimationFrame(pending);
			stream.getTracks().forEach((t) => t.stop());
			video.srcObject = null;
			landmarker.close();
		},
	};
}

export { startTracker, TrackerError };
export type { Tracker, TrackerFrame };
