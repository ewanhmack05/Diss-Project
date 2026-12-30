// The sidebar's groups, in order. A file none of them take goes under More, so
// a new one always shows.
const GROUPS: { title: string; pages: string[] | RegExp }[] = [
	{ title: "Getting started", pages: ["README.md", "docs/using-the-viewer.md", "docs/overview.md", "SETUP.md", "docs/troubleshooting.md"] },
	{
		title: "Features",
		pages: [
			"docs/gallery.md",
			"docs/slide-tags.md",
			"docs/layers.md",
			"docs/shortcut-wheel.md",
			"docs/right-clicks.md",
			"docs/messaging.md",
			"docs/guests.md",
			"docs/auth.md",
			"docs/zstack.md",
			"docs/volume-live.md",
		],
	},
	{
		title: "Interactive demos",
		pages: [
			"docs/demos/two-pathologists.md",
			"docs/demos/tab-redesigns.md",
			"docs/demos/realtime-tab.md",
			"docs/demos/saved-list.md",
			"docs/demos/docked-toolbar.md",
			"docs/demos/hub-walkthrough.md",
		],
	},
	{ title: "How it works", pages: /^docs\/breakdown\// },
	{ title: "Services", pages: /^[^/]+\/README\.md$/ },
	{ title: "Performance and hosting", pages: ["docs/rendering.md", "docs/timing.md", "docs/multiple-tilers.md", "docs/azure.md"] },
	{
		title: "The project",
		pages: ["docs/background.md", "docs/comparison.md", "docs/thought-process.md", "docs/libraries.md", "docs/ethics.md", "docs/study.md", "docs/evaluation.md", "docs/accessibility.md", "docs/todo.md"],
	},
];

const HOME = "README.md";

interface DocPage {
	path: string;
	title: string;
	group: string;
}

interface DocGroup {
	title: string;
	pages: DocPage[];
}

function titleOf(path: string, source: string): string {
	return source.match(/^# +(.+)$/m)?.[1].trim() ?? path;
}

function contentsOf(sources: ReadonlyMap<string, string>): DocGroup[] {
	const left = new Set([...sources.keys()].sort());
	const group = (title: string, paths: string[]): DocGroup => {
		for (const path of paths) left.delete(path);
		return { title, pages: paths.map((path) => ({ path, title: titleOf(path, sources.get(path) ?? ""), group: title })) };
	};
	const groups = GROUPS.map(({ title, pages }) =>
		group(title, Array.isArray(pages) ? pages.filter((path) => left.has(path)) : [...left].filter((path) => pages.test(path))),
	);
	return [...groups, group("More", [...left])].filter(({ pages }) => pages.length > 0);
}

export { HOME, contentsOf, titleOf };
export type { DocGroup, DocPage };
