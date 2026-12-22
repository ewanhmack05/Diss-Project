import { describe, expect, it } from "vitest";
import { hrefTo, placeIn, resolveLink } from "./address";
import { contentsOf, HOME } from "./contents";
import { IMAGES, SOURCES } from "./files";
import { renderDoc, slugOf } from "./markdown";
import { searchDocs, type SearchEntry } from "./search";

const files = { paths: SOURCES, images: IMAGES };
const contents = contentsOf(SOURCES);
const pages = contents.flatMap((group) => group.pages);
const render = (source: string, path = "docs/a.md") => renderDoc(path, source, files);

describe("contents", () => {
	it("has every file once, starting with the root README", () => {
		expect(pages.map((page) => page.path).sort()).toEqual([...SOURCES.keys()].sort());
		expect(pages[0].path).toBe(HOME);
	});

	it("puts a file no group takes under More", () => {
		const groups = contentsOf(new Map([["README.md", "# Home"], ["docs/new/idea.md", "text\n\n# An idea"]]));
		expect(groups.map((group) => group.title)).toEqual(["Getting started", "More"]);
		expect(groups[1].pages).toEqual([{ path: "docs/new/idea.md", title: "An idea", group: "More" }]);
	});

	it("leaves the working instructions out", () => {
		expect(SOURCES.has("CLAUDE.md")).toBe(false);
	});
});

describe("addresses", () => {
	it("go there and back", () => {
		expect(placeIn(hrefTo("docs/guests.md", "not-done"))).toEqual({ path: "docs/guests.md", heading: "not-done" });
		expect(placeIn(hrefTo("README.md"))).toEqual({ path: "README.md", heading: null });
	});

	it("are nothing when there's no page in them", () => {
		for (const hash of ["", "#", "#nothing", "#%E0%A4%A"]) expect(placeIn(hash)).toBeNull();
	});
});

describe("links", () => {
	const to = (from: string, href: string) => resolveLink(from, href, SOURCES);

	it("go to another file's page and heading", () => {
		expect(to("docs/breakdown/tiler.md", "../todo.md#1-version-control").href).toBe("#docs/todo.md/1-version-control");
		expect(to("docs/todo.md", "guests.md").href).toBe("#docs/guests.md");
		expect(to("docs/guests.md", "#not-done").href).toBe("#docs/guests.md/not-done");
	});

	it("go to a folder's README when it has one", () => {
		expect(to("docs/auth.md", "../auth").href).toBe("#auth/README.md");
		expect(to("README.md", "tiler/").href).toBe("#tiler/README.md");
	});

	it("go to GitHub for anything else in the repo", () => {
		expect(to("docs/breakdown/auth.md", "../../docker-compose.yml")).toEqual({
			href: "https://github.com/ewanhmack05/Diss-Project/blob/HEAD/docker-compose.yml",
			onGitHub: true,
		});
	});

	it("leave other sites alone", () => {
		expect(to("README.md", "https://openslide.org/#a")).toEqual({ href: "https://openslide.org/#a", onGitHub: false });
	});
});

describe("renderDoc", () => {
	it("gives headings GitHub's ids, numbering repeats", () => {
		expect(slugOf("Less detail, zoomed out - 2026-10-25")).toBe("less-detail-zoomed-out---2026-10-25");
		expect(render("## `Same` thing\n\n## Same thing").sections.map((section) => section.slug)).toEqual(["same-thing", "same-thing-1"]);
	});

	it("shows raw HTML as text and drops script links", () => {
		const { html } = render('<img src=x onerror="alert(1)">\n\n[a](javascript:alert(1))\n\n```mermaid\n<script>\n```');
		expect(html).not.toMatch(/<img|<script|href="javascript/);
	});

	it("doesn't make a file name into a website", () => {
		expect(render("See guests.md and https://openslide.org").html).toBe(
			'<p>See guests.md and <a href="https://openslide.org">https://openslide.org</a></p>\n',
		);
	});

	it("points pictures at the built file", () => {
		expect(IMAGES.size).toBeGreaterThan(0);
		for (const [path, url] of IMAGES) expect(render(`![a](/${path})`).html).toContain(`src="${url.replaceAll("&", "&amp;")}"`);
	});
});

describe("demos", () => {
	const link = "[Rotate](../../image-viewer/public/demos/tab-redesigns/Rotate.html \"1440x900\")";

	it("run in the page, shut off from it", () => {
		const { html } = render(link, "docs/demos/a.md");
		expect(html).toContain('src="/demos/tab-redesigns/Rotate.html?theme=');
		expect(html).toContain('sandbox="allow-scripts"');
		expect(html).toContain("aspect-ratio: 1440 / 900");
		expect(html).not.toContain("<p>");
	});

	it("stay a link in a sentence, or from anywhere else", () => {
		for (const source of [`See ${link}`, '[a](https://example.com/image-viewer/public/demos/a.html "10x10")', '[a](other.html "10x10")']) {
			expect(render(source, "docs/demos/a.md").html).not.toContain("<iframe");
		}
	});

	it("are all shown, and all there", () => {
		const demos = Object.keys(import.meta.glob("../../public/demos/**/*.html")).map((file) => file.replace("../../public/demos/", ""));
		const shown = [...SOURCES].flatMap(([path, source]) => [...render(source, path).html.matchAll(/<iframe src="\/demos\/([^?]+)/g)].map(([, file]) => file));
		expect(shown.sort()).toEqual(demos.sort());
	});
});

// Every link between the real files, so renaming a heading or a file shows up here.
describe("the files' own links", () => {
	const rendered = new Map([...SOURCES].map(([path, source]) => [path, render(source, path)]));

	it.each([...SOURCES.keys()])("%s", (path) => {
		const broken = [...rendered.get(path)!.html.matchAll(/href="(#[^"]*)"/g)]
			.map(([, href]) => href)
			.filter((href) => {
				const place = placeIn(href);
				const target = place && rendered.get(place.path);
				return !target || (place.heading !== null && !target.sections.some((section) => section.slug === place.heading));
			});
		expect(broken).toEqual([]);
	});
});

describe("searchDocs", () => {
	const page = { path: "docs/a.md", title: "Guests", group: "Features" };
	const entry = (text: string, body: string): SearchEntry => ({ page, section: { level: 2, text, slug: slugOf(text), body } });
	const entries = [entry("Tokens", "How long the pass lasts, in a.b(c) minutes"), entry("The pass", "Signed by the hub"), entry("Names", "Never saved")];
	const headings = (query: string) => searchDocs(entries, query).map((hit) => hit.section.text);

	it("wants every word, headings first", () => {
		expect(headings("PASS")).toEqual(["The pass", "Tokens"]);
		expect(headings("pass hub")).toEqual(["The pass"]);
		expect(headings("guests saved")).toEqual(["Names"]);
	});

	it("doesn't bring back a whole page for its name", () => {
		expect(headings("guests")).toEqual([]);
		expect(headings("  ")).toEqual([]);
	});

	it("marks the match, symbols and all", () => {
		expect(searchDocs(entries, "a.b(c)")[0].snippet.filter((part) => part.match)).toEqual([{ text: "a.b(c)", match: true }]);
	});

	it("finds things in the real files", () => {
		const all = pages.flatMap((each) => render(SOURCES.get(each.path)!, each.path).sections.map((section) => ({ page: each, section })));
		expect(searchDocs(all, "shortcut wheel").map((hit) => hit.page.path)).toContain("docs/shortcut-wheel.md");
	});
});
