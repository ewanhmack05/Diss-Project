import { describe, expect, it } from "vitest";
import { calibrationTargets, heldPoint, loadCalibration, saveCalibration, storageKey, type Sample } from "./calibration";

const FRAME_MS = 33;

function samples(points: [number, number][], start = 0): Sample[] {
	return points.map(([x, y], i) => ({ t: start + i * FRAME_MS, p: { x, y } }));
}

function memoryStorage() {
	const data: Record<string, string> = {};
	return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), data };
}

describe("calibrationTargets", () => {
	it("are inset from the corners, clockwise from top left", () => {
		expect(calibrationTargets(1000, 500)).toEqual([
			{ x: 100, y: 50 },
			{ x: 900, y: 50 },
			{ x: 900, y: 450 },
			{ x: 100, y: 450 },
		]);
	});
});

describe("heldPoint", () => {
	it("gives the median once the fingertip has been still for a second", () => {
		const jitter = Array.from({ length: 32 }, (_, i): [number, number] => [300 + (i % 3) - 1, 200 + (i % 2)]);
		const s = samples(jitter);
		const now = s.at(-1)!.t;
		const { point, progress } = heldPoint(s, now);
		expect(progress).toBe(1);
		expect(Math.abs(point!.x - 300)).toBeLessThanOrEqual(1);
		expect(Math.abs(point!.y - 200)).toBeLessThanOrEqual(1);
	});

	it("isn't held yet part way through, and says how far", () => {
		const s = samples(Array.from({ length: 16 }, (): [number, number] => [300, 200]));
		const { point, progress } = heldPoint(s, s.at(-1)!.t);
		expect(point).toBeNull();
		expect(progress).toBeCloseTo(0.495, 2);
	});

	it("starts the second again when the fingertip moves away", () => {
		const moving: [number, number][] = [
			...Array.from({ length: 25 }, (): [number, number] => [100, 100]),
			...Array.from({ length: 10 }, (): [number, number] => [160, 120]),
		];
		const s = samples(moving);
		const { point, progress } = heldPoint(s, s.at(-1)!.t);
		expect(point).toBeNull();
		expect(progress).toBeLessThan(0.35);
	});

	it("is nothing with no samples", () => {
		expect(heldPoint([], 1000)).toEqual({ point: null, progress: 0 });
	});
});

describe("saved calibration", () => {
	const saved = { homography: [1, 0, 0, 0, 1, 0, 0, 0, 1], width: 1920, height: 1080, at: "2026-12-12T15:00:00Z" };

	it("round trips, per camera", () => {
		const storage = memoryStorage();
		saveCalibration(storage, "cam-a", saved);
		expect(loadCalibration(storage, "cam-a")).toEqual(saved);
		expect(loadCalibration(storage, "cam-b")).toBeNull();
	});

	it("ignores anything broken", () => {
		const storage = memoryStorage();
		storage.data[storageKey("x")] = "{not json";
		expect(loadCalibration(storage, "x")).toBeNull();
		storage.data[storageKey("x")] = JSON.stringify({ ...saved, homography: [1, 2] });
		expect(loadCalibration(storage, "x")).toBeNull();
		storage.data[storageKey("x")] = JSON.stringify({ ...saved, width: 0 });
		expect(loadCalibration(storage, "x")).toBeNull();
	});

	it("keeps the camera points when they're whole, and drops them when not", () => {
		const storage = memoryStorage();
		const cameraPoints = [
			{ x: 100, y: 80 },
			{ x: 500, y: 90 },
			{ x: 520, y: 400 },
			{ x: 90, y: 380 },
		];
		saveCalibration(storage, "cam", { ...saved, cameraPoints });
		expect(loadCalibration(storage, "cam")?.cameraPoints).toEqual(cameraPoints);
		storage.data[storageKey("cam")] = JSON.stringify({ ...saved, cameraPoints: cameraPoints.slice(0, 3) });
		expect(loadCalibration(storage, "cam")).toEqual(saved);
	});

	it("keys a camera with no id as default", () => {
		expect(storageKey("")).toBe(storageKey("default"));
	});
});
