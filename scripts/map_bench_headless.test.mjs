// Tests for map_bench_headless.mjs's sums. test_eval_latency.py runs them with
// the Python ones.
//
//   node --test scripts/map_bench_headless.test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { median } from "./map_bench_headless.mjs";

test("the middle one, or halfway between the middle two", () => {
	assert.equal(median([3, 1, 2]), 2);
	// Taking the lower one would say neither of two runs had a long task.
	assert.equal(median([120, 0]), 60);
	assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("steps with no number in them are left out", () => {
	assert.equal(median([undefined, 5, null]), 5);
	assert.equal(median([]), null);
});
