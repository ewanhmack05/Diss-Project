import { expect, it } from "vitest";
import { importChangeSet } from "./importChangeSet";

it("is the same each time one file's sent to one collection, and only then", () => {
	const file = {};
	const first = importChangeSet(file, "mine");
	expect(importChangeSet(file, "mine")).toBe(first);
	expect(importChangeSet(file, "session")).not.toBe(first);
	expect(importChangeSet({}, "mine")).not.toBe(first);
});
