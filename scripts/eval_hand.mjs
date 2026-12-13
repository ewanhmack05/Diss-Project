// Adds up the hand tracking harness's results (image-viewer's Measure accuracy,
// saved as hand-accuracy-*.json in docs/evaluation-data) into the table for
// docs/evaluation.md, hand against mouse, and checks them against the bar in
// docs/hand-tracking.md: median error under 15mm on the wall, no pinch firing
// on its own in the minute, a rectangle no more than twice as slow as the mouse.
//
// With no files given it takes the newest hand run and the newest mouse run.
//
//   node scripts/eval_hand.mjs
//   node scripts/eval_hand.mjs docs/evaluation-data/hand-accuracy-hand-20261214-1030.json docs/evaluation-data/hand-accuracy-mouse-20261214-1045.json

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_MEDIAN_MM = 15;
const MAX_UNWANTED_PINCHES = 0;
const MAX_RECTANGLE_RATIO = 2;

// The newest run of each input. at is an ISO time, so it sorts as text.
function newestPair(runs) {
	const newest = (input) =>
		runs
			.filter((run) => run.input === input)
			.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] ?? null;
	return { hand: newest("hand"), mouse: newest("mouse") };
}

function checks(hand, mouse) {
	const median = hand?.targets?.mm?.median;
	const pinches = hand?.idle?.unwantedPinches;
	const handRect = hand?.rectangle?.ms?.median;
	const mouseRect = mouse?.rectangle?.ms?.median;
	const ratio = handRect != null && mouseRect ? handRect / mouseRect : null;
	return [
		{
			name: `Median error under ${MAX_MEDIAN_MM}mm on the wall`,
			value: median == null ? "no hand run" : `${median}mm`,
			pass: median == null ? null : median < MAX_MEDIAN_MM,
		},
		{
			name: "No pinch firing on its own in a minute",
			value: pinches == null ? "no hand run" : `${pinches}`,
			pass: pinches == null ? null : pinches <= MAX_UNWANTED_PINCHES,
		},
		{
			name: `Rectangle no more than ${MAX_RECTANGLE_RATIO}x the mouse's time`,
			value: ratio == null ? "needs a hand and a mouse run" : `${ratio.toFixed(2)}x`,
			pass: ratio == null ? null : ratio <= MAX_RECTANGLE_RATIO,
		},
	];
}

const cell = (value, unit = "") => (value == null ? "-" : `${value}${unit}`);

function table(hand, mouse) {
	const rows = [
		["Target error, median", (r) => cell(r?.targets?.mm?.median, "mm")],
		["Target error, 90th percentile", (r) => cell(r?.targets?.mm?.p90, "mm")],
		["Target error, median (px)", (r) => cell(r?.targets?.px?.median, "px")],
		["Time to hit a target, median", (r) => cell(r?.targets?.ms?.median, "ms")],
		["Rectangle time, median", (r) => cell(r?.rectangle?.ms?.median, "ms")],
		["Rectangle corner error, median", (r) => cell(r?.rectangle?.cornerErrorMm?.median, "mm")],
		["Freehand circle time, median", (r) => cell(r?.freehand?.ms?.median, "ms")],
		["Freehand distance from the circle, median", (r) => cell(r?.freehand?.deviationMm?.median, "mm")],
		["Unwanted pinches in a minute", (r) => cell(r?.idle?.unwantedPinches)],
		["Camera to pen, median", (r) => cell(r?.cameraToPenMs?.median, "ms")],
	];
	const lines = ["| | Hand | Mouse |", "| --- | --- | --- |"];
	for (const [label, get] of rows) lines.push(`| ${label} | ${get(hand)} | ${get(mouse)} |`);
	return lines.join("\n");
}

function conditions(run) {
	if (!run) return "";
	const c = run.conditions ?? {};
	return [
		`- When: ${run.at}`,
		`- Window: ${run.window?.width}x${run.window?.height}, ${c.projectedWidthMm}mm wide on the wall (${run.mmPerPx}mm a pixel)`,
		`- Room light: ${c.roomLight || "-"}`,
		`- Projector: ${c.projector || "-"}`,
		`- Camera: ${c.camera || "-"}`,
		`- Distance: ${c.distance || "-"}`,
		...(c.notes ? [`- Notes: ${c.notes}`] : []),
	].join("\n");
}

function report(hand, mouse) {
	const verdict = checks(hand, mouse)
		.map((check) => `- ${check.pass === null ? "?" : check.pass ? "PASS" : "FAIL"} ${check.name}: ${check.value}`)
		.join("\n");
	return [table(hand, mouse), "", "Against the bar:", "", verdict, "", "Hand run:", "", conditions(hand) || "- none", "", "Mouse run:", "", conditions(mouse) || "- none", ""].join("\n");
}

function main(args) {
	const here = dirname(fileURLToPath(import.meta.url));
	const dataDir = join(here, "..", "docs", "evaluation-data");
	const files = args.length
		? args
		: readdirSync(dataDir)
				.filter((name) => /^hand-accuracy-.*\.json$/.test(name))
				.map((name) => join(dataDir, name));
	if (files.length === 0) {
		console.error(`No hand-accuracy-*.json in ${dataDir}. Run Measure accuracy in the viewer and save the file there.`);
		process.exit(1);
	}
	const runs = files.map((file) => JSON.parse(readFileSync(file, "utf8")));
	const { hand, mouse } = newestPair(runs);
	process.stdout.write(report(hand, mouse));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));

export { newestPair, checks, table, report, MAX_MEDIAN_MM, MAX_RECTANGLE_RATIO };
