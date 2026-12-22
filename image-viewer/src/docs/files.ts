// The repo's own .md files, by their path from its root ("docs/guests.md"), so
// there's no copy to keep in step. docs.test.ts fails if git has one these
// patterns miss. CLAUDE.md is working instructions, not documentation.
function byRepoPath(files: Record<string, string>): Map<string, string> {
	return new Map(Object.entries(files).map(([path, value]) => [new URL(path, "file:///image-viewer/src/docs/").pathname.slice(1), value]));
}

const SOURCES = byRepoPath(
	import.meta.glob(["../../../*.md", "../../../*/README.md", "../../../docs/**/*.md", "!../../../CLAUDE.md"], {
		query: "?raw",
		import: "default",
		eager: true,
	}),
);

// Path to the address it's served at.
const IMAGES = byRepoPath(import.meta.glob("../../../docs/**/*.{svg,png,jpg,jpeg,gif,webp}", { query: "?url", import: "default", eager: true }));

export { IMAGES, SOURCES };
