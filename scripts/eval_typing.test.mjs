import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs, table, wentRight } from "./eval_typing.mjs";

const RIGHT = "Not a fold. Beside a small vessel. Seen on sections 23 to 26. ";

test("everything there and the same for both is right, whichever order it's in", () => {
	assert.ok(wentRight(RIGHT, RIGHT));
	const together = "Beside a small vessel. Seen on sections 23 to 26. Not a fold. ";
	assert.ok(wentRight(together, together));
});

test("a lost letter, a sentence broken up, text twice or two different screens is wrong", () => {
	for (const text of ["Not a fod. Beside a small vessel. Seen on sections 23 to 26. ", "Not a fold. 23 to 26. Beside a small vessel. Seen on sections ", `${RIGHT}Not a fold. `]) {
		assert.ok(!wentRight(text, text), text);
	}
	assert.ok(!wentRight(RIGHT, "Beside a small vessel. "));
});

test("options", () => {
	assert.deepEqual(parseArgs([]), { tries: 20, json: null });
	assert.deepEqual(parseArgs(["--tries", "5", "--json", "typing.json"]), { tries: 5, json: "typing.json" });
	for (const bad of [["--tries", "0"], ["--tries"], ["--json"], ["--seeds", "5"]]) assert.throws(() => parseArgs(bad));
});

test("a row for each way of typing", () => {
	assert.match(table([{ name: "At once", tries: 20, right: 19 }]), /\| At once \| 20 \| 19 \|/);
});
