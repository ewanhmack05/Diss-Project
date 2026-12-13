// Camera exposure. A webcam left on auto exposes for a dark room, so the
// projected image - and a hand in it - clips to white and the model sees no
// fingers. Turning it down keeps both in range. Which control a camera offers
// varies, so this picks the best one it has.

type Range = { min: number; max: number; step?: number };

// The parts of MediaTrackCapabilities and MediaTrackSettings used here - not
// all of them are in TypeScript's DOM types yet.
interface ExposureCapabilities {
	exposureMode?: string[];
	exposureTime?: Range;
	exposureCompensation?: Range;
	brightness?: Range;
}
interface ExposureSettings {
	exposureTime?: number;
	exposureCompensation?: number;
	brightness?: number;
}

type ExposureKind = "exposureTime" | "exposureCompensation" | "brightness";

interface ExposureControl {
	kind: ExposureKind;
	min: number;
	max: number;
	step: number;
	value: number;
	// Exposure time spans a wide range, so the slider moves along it in steps of ratio, not difference.
	log: boolean;
	// Whether it has to be switched to manual for the value to take.
	manual: boolean;
}

function validRange(r: Range | undefined): r is Range {
	return !!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.max > r.min;
}

// Exposure time does the most, then compensation, then plain brightness. Null if none.
function pickExposureControl(caps: ExposureCapabilities, settings: ExposureSettings): ExposureControl | null {
	const canManual = caps.exposureMode?.includes("manual") ?? false;
	const make = (kind: ExposureKind, r: Range, log: boolean, manual: boolean): ExposureControl => ({
		kind,
		min: r.min,
		max: r.max,
		step: r.step && r.step > 0 ? r.step : (r.max - r.min) / 100,
		value: Math.min(r.max, Math.max(r.min, settings[kind] ?? (r.min + r.max) / 2)),
		log: log && r.min > 0,
		manual,
	});
	if (canManual && validRange(caps.exposureTime)) return make("exposureTime", caps.exposureTime, true, true);
	if (validRange(caps.exposureCompensation)) return make("exposureCompensation", caps.exposureCompensation, false, false);
	if (validRange(caps.brightness)) return make("brightness", caps.brightness, false, false);
	return null;
}

// Slider position (0 to 1) to a value the camera takes, snapped to its step, and back.
function sliderToValue(c: ExposureControl, t: number): number {
	const at = Math.min(1, Math.max(0, t));
	const raw = c.log ? c.min * (c.max / c.min) ** at : c.min + (c.max - c.min) * at;
	const snapped = c.min + Math.round((raw - c.min) / c.step) * c.step;
	return Math.min(c.max, Math.max(c.min, snapped));
}

function valueToSlider(c: ExposureControl, v: number): number {
	const clamped = Math.min(c.max, Math.max(c.min, v));
	return c.log ? Math.log(clamped / c.min) / Math.log(c.max / c.min) : (clamped - c.min) / (c.max - c.min);
}

// The constraints that set it, or put the camera back on auto.
function exposureConstraints(c: ExposureControl, value: number | null): MediaTrackConstraints {
	if (value === null) return { advanced: [{ exposureMode: "continuous" } as MediaTrackConstraintSet] };
	return { advanced: [{ ...(c.manual ? { exposureMode: "manual" } : {}), [c.kind]: value } as MediaTrackConstraintSet] };
}

const STORAGE_PREFIX = "hand-tracking-exposure:";

function loadExposure(storage: Pick<Storage, "getItem">, cameraId: string): number | null {
	const value = Number(storage.getItem(STORAGE_PREFIX + (cameraId || "default")));
	return storage.getItem(STORAGE_PREFIX + (cameraId || "default")) !== null && Number.isFinite(value) ? value : null;
}

function saveExposure(storage: Pick<Storage, "setItem" | "removeItem">, cameraId: string, value: number | null) {
	const key = STORAGE_PREFIX + (cameraId || "default");
	if (value === null) storage.removeItem(key);
	else storage.setItem(key, String(value));
}

export { pickExposureControl, sliderToValue, valueToSlider, exposureConstraints, loadExposure, saveExposure };
export type { ExposureControl, ExposureCapabilities, ExposureSettings };
