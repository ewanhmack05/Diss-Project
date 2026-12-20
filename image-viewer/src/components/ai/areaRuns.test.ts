import Polygon, { fromExtent } from "ol/geom/Polygon";
import { describe, expect, it } from "vitest";
import { areaOf, areaRing, hasRun, jobStatus, type DetectionJob } from "./areaRuns";

const job = (id: string, status: DetectionJob["status"], error: string | null = null): DetectionJob => ({
	id,
	slideId: "003",
	classifier: "lizard",
	area: [0, 0, 10, 0, 10, 10],
	requestedBy: "alice",
	requestedAt: 1,
	status,
	error,
});

describe("a drawn area", () => {
	it("goes to the hub in whole slide pixels with y down, not closed, and back again", () => {
		const shape = new Polygon([[[10.4, -20], [30, -20], [30, -40.6], [10.4, -20]]]);
		expect(areaOf(shape)).toEqual([10, 20, 30, 20, 30, 41]);
		expect(areaRing([10, 20, 30, 20, 30, 41])).toEqual([[10, -20], [30, -20], [30, -41], [10, -20]]);
	});

	it("is nothing when it was a click rather than a drag", () => {
		expect(areaOf(fromExtent([5, 5, 5, 5]))).toBeNull();
		expect(areaOf(fromExtent([5, 5, 5, 90]))).toBeNull();
	});
});

describe("hasRun", () => {
	const area = [0, 0, 10, 0, 10, 10];
	const run = { classifier: "lizard", area, status: "finished" as const };

	it("is only for the same model on the same area", () => {
		expect(hasRun("lizard", [...area], [run], [])).toBe(true);
		expect(hasRun("panoptils", area, [run], [])).toBe(false);
		expect(hasRun("lizard", [0, 0, 10, 0, 10, 11], [run], [])).toBe(false);
		expect(hasRun("lizard", area, [{ ...run, area: null }], [])).toBe(false);
	});

	it("counts ones still waiting, but not ones that failed", () => {
		expect(hasRun("lizard", area, [], [job("a", "queued")])).toBe(true);
		expect(hasRun("lizard", area, [{ ...run, status: "failed" }], [job("a", "failed", "Stopped")])).toBe(false);
	});
});

describe("jobStatus", () => {
	it("counts what's ahead on any slide, leaving out failed ones", () => {
		const jobs = [job("gone", "failed", "There's no tissue in that area"), job("a", "running"), job("b", "queued"), job("c", "queued")];
		expect(jobs.map((j) => jobStatus(j, jobs))).toEqual([
			"There's no tissue in that area",
			"Starting: loading the model…",
			"Waiting for 1 other run",
			"Waiting for 2 other runs",
		]);
		expect(jobStatus(job("b", "queued"), [job("b", "queued")])).toBe("Next to run");
		expect(jobStatus(job("b", "stopping"), [])).toBe("Stopping…");
	});
});
