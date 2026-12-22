/// <reference types="vite/client" />
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { SOURCES } from "./src/docs/files.ts";

// Here rather than in src/docs/ because it asks git, and src/ has no Node types.
it("has every .md file git does on the documentation page", () => {
	const tracked = execFileSync("git", ["ls-files", "*.md"], { cwd: "..", encoding: "utf8" }).trim().split("\n");
	expect(tracked.length).toBeGreaterThan(30);
	expect(tracked.filter((path) => path !== "CLAUDE.md" && !SOURCES.has(path))).toEqual([]);
});
