// Tests for eval_hand.mjs. test_eval_latency.py runs them with the Python ones.
//
//   node --test scripts/eval_hand.test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { checks, newestPair, report, table } from "./eval_hand.mjs";

// Shaped like the harness's JSON (AccuracyTest.tsx), cut down to what's read.
function run(input, at, { mm = 10, pinches = 0, rectMs = 3000 } = {}) {
	return {
		input,
		at,
		conditions: { projectedWidthMm: 2400, roomLight: "blinds down", projector: "Epson", camera: "C920", distance: "2m", notes: "" },
		window: { width: 1920, height: 1080 },
		mmPerPx: 1.25,
		cameraToPenMs: input === "hand" ? { median: 85 } : null,
		targets: { mm: { median: mm, p90: mm * 2 }, px: { median: mm / 1.25 }, ms: { median: 1500 } },
		idle: input === "hand" ? { unwantedPinches: pinches } : null,
		rectangle: { ms: { median: rectMs }, cornerErrorMm: { median: 12 } },
		freehand: { ms: { median: 4000 }, deviationMm: { median: 9 } },
	};
}

test("takes the newest run of each input", () => {
	const runs = [run("hand", "2026-12-14T10:00:00Z"), run("mouse", "2026-12-14T09:00:00Z"), run("hand", "2026-12-14T11:00:00Z", { mm: 20 }), run("mouse", "2026-12-13T09:00:00Z")];
	const { hand, mouse } = newestPair(runs);
	assert.equal(hand.at, "2026-12-14T11:00:00Z");
	assert.equal(mouse.at, "2026-12-14T09:00:00Z");
	assert.deepEqual(newestPair([run("mouse", "x")]).hand, null);
});

test("passes a run that clears every bar", () => {
	const result = checks(run("hand", "a", { mm: 14.9, pinches: 0, rectMs: 2000 }), run("mouse", "b", { rectMs: 1000 }));
	assert.deepEqual(
		result.map((c) => c.pass),
		[true, true, true],
	);
	assert.equal(result[2].value, "2.00x");
});

test("fails each bar on its own", () => {
	const mouse = run("mouse", "b", { rectMs: 1000 });
	assert.equal(checks(run("hand", "a", { mm: 15 }), mouse)[0].pass, false);
	assert.equal(checks(run("hand", "a", { pinches: 1 }), mouse)[1].pass, false);
	assert.equal(checks(run("hand", "a", { rectMs: 2001 }), mouse)[2].pass, false);
});

test("says what's missing rather than guessing", () => {
	const onlyMouse = checks(null, run("mouse", "b"));
	assert.deepEqual(
		onlyMouse.map((c) => c.pass),
		[null, null, null],
	);
	assert.equal(checks(run("hand", "a"), null)[2].value, "needs a hand and a mouse run");
});

test("the table has a row per measure, with a dash where a run has none", () => {
	const text = table(run("hand", "a"), run("mouse", "b"));
	assert.match(text, /\| Target error, median \| 10mm \| 10mm \|/);
	assert.match(text, /\| Unwanted pinches in a minute \| 0 \| - \|/);
	assert.match(text, /\| Camera to pen, median \| 85ms \| - \|/);
});

test("the report has the verdict and the conditions", () => {
	const text = report(run("hand", "2026-12-14T10:00:00Z", { mm: 22 }), run("mouse", "2026-12-14T11:00:00Z"));
	assert.match(text, /FAIL Median error under 15mm on the wall: 22mm/);
	assert.match(text, /PASS No pinch firing on its own/);
	assert.match(text, /Projector: Epson/);
	assert.match(text, /2400mm wide on the wall/);
});
