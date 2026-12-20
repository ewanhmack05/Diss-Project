import type Polygon from "ol/geom/Polygon";
import type { ShapeTool } from "../annotation/Tools";
import type { AiRun } from "./aiRuns";

// Running the detector on part of a slide - see docs/live-detection.md.

// The annotation shapes that enclose something.
const AREA_TOOLS = ["rectangle", "circle", "polygon"] as const satisfies ShapeTool[];
type AreaTool = (typeof AREA_TOOLS)[number];

interface Classifier {
	name: string;
	classes: string[];
}

type JobStatus = "queued" | "running" | "stopping" | "failed";

// A run someone asked for. Its id is the run's id once it starts.
interface DetectionJob {
	id: string;
	slideId: string;
	classifier: string;
	area: number[];
	requestedBy: string;
	requestedAt: number;
	status: JobStatus;
	error: string | null;
}

interface DetectionQueue {
	// None when the detection PC isn't connected.
	classifiers: Classifier[];
	jobs: DetectionJob[];
}

// A drawn shape as the hub takes it: flat, whole slide pixels, y down, open.
// Null for one too thin to have anything in it.
function areaOf(shape: Polygon): number[] | null {
	const ring = shape.getCoordinates()[0] ?? [];
	const flat = ring.slice(0, -1).flatMap(([x, y]) => [Math.round(x), Math.round(-y)]);
	const [minX, minY, maxX, maxY] = shape.getExtent();
	return flat.length >= 6 && maxX - minX >= 1 && maxY - minY >= 1 ? flat : null;
}

// An area as a closed ring in map space (y up).
function areaRing(area: number[]): number[][] {
	const ring: number[][] = [];
	for (let i = 0; i < area.length; i += 2) ring.push([area[i], -area[i + 1]]);
	ring.push(ring[0]);
	return ring;
}

// What a job that has no run to show yet is doing. Jobs run in the order
// they're listed, across every slide.
function jobStatus(job: DetectionJob, jobs: DetectionJob[]): string {
	if (job.status === "failed") return job.error ?? "Detection failed";
	if (job.status === "stopping") return "Stopping…";
	if (job.status === "running") return "Starting: loading the model…";
	const ahead = jobs.filter((j) => j.status !== "failed").findIndex((j) => j.id === job.id);
	return ahead <= 0 ? "Next to run" : `Waiting for ${ahead} other ${ahead === 1 ? "run" : "runs"}`;
}

// Whether a model has run on exactly this area, or is about to. One that was
// stopped or failed can go again.
function hasRun(classifier: string, area: number[], runs: Pick<AiRun, "classifier" | "area" | "status">[], jobs: Pick<DetectionJob, "classifier" | "area" | "status">[]): boolean {
	const key = String(area);
	return [...runs, ...jobs].some((r) => r.classifier === classifier && r.status !== "failed" && String(r.area) === key);
}

export { AREA_TOOLS, areaOf, areaRing, hasRun, jobStatus };
export type { AreaTool, Classifier, DetectionJob, DetectionQueue };
