import MarkdownIt, { type Token } from "markdown-it";
import { hrefTo, resolveLink } from "./address";

interface DocHeading {
	level: number;
	text: string;
	slug: string;
}

// A heading and what's under it, as plain text - what search looks through.
interface DocSection extends DocHeading {
	body: string;
}

interface RenderedDoc {
	html: string;
	sections: DocSection[];
}

interface DocFiles {
	paths: { has: (path: string) => boolean };
	images: ReadonlyMap<string, string>;
}

// Stands in for the theme in a demo's address until the page is shown.
const DEMO_THEME = "THEME";

// Raw HTML stays off (the default), so it comes out as text and nothing needs
// sanitising. markdown-it drops javascript: links itself.
const markdown = new MarkdownIt({ linkify: true });
// Only whole addresses - otherwise "guests.md" is a site in Moldova.
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

// The same ids GitHub gives headings, since that's what the files link to.
function slugOf(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
		.replace(/ /g, "-");
}

function plainText(token: Token): string {
	return (token.children ?? [])
		.map((child) => (child.type === "softbreak" || child.type === "hardbreak" ? " " : child.type === "image" ? plainText(child) : child.content))
		.join("");
}

const isDiagram = (token: Token) => token.type === "fence" && token.info.trim() === "mermaid";

const DEMOS = "image-viewer/public/";

// A link to a demo on a line of its own shows it running, with its size from the
// link's title. On GitHub it's still a link.
function demoIn(path: string, token: Token): string | null {
	const [open, , close, ...rest] = token.children ?? [];
	if (token.type !== "inline" || open?.type !== "link_open" || close?.type !== "link_close" || rest.length > 0) return null;
	const file = new URL(String(open.attrGet("href")), `file:///${path}`);
	const size = String(open.attrGet("title")).match(/^(\d+)x(\d+)$/);
	if (file.protocol !== "file:" || !file.pathname.startsWith(`/${DEMOS}demos/`) || !size) return null;
	const src = markdown.utils.escapeHtml(`${file.pathname.slice(DEMOS.length)}?theme=${DEMO_THEME}`);
	const name = markdown.utils.escapeHtml(plainText(token));
	// Sandboxed, so nothing in one can get at the viewer's sign-in.
	return `<figure class="docs-demo" style="max-width: ${size[1]}px"><iframe src="${src}" title="${name}" style="aspect-ratio: ${size[1]} / ${size[2]}" loading="lazy" sandbox="allow-scripts"></iframe><figcaption><a href="${src}" target="_blank" rel="noopener">Open full size</a></figcaption></figure>`;
}

markdown.renderer.rules.table_open = () => '<div class="docs-table"><table>';
markdown.renderer.rules.table_close = () => "</table></div>";
const fence = markdown.renderer.rules.fence!;
markdown.renderer.rules.fence = (tokens, index, ...rest) =>
	// Drawn once it's on the page - see diagrams.ts.
	isDiagram(tokens[index]) ? `<pre class="docs-diagram">${markdown.utils.escapeHtml(tokens[index].content)}</pre>` : fence(tokens, index, ...rest);
markdown.renderer.rules.heading_close = (tokens, index) => {
	const { tag, meta } = tokens[index];
	return ` <a class="docs-permalink" href="${markdown.utils.escapeHtml(String(meta?.href))}" aria-label="Link to this heading">#</a></${tag}>`;
};

function renderDoc(path: string, source: string, { paths, images }: DocFiles): RenderedDoc {
	const tokens = markdown.parse(source, {});
	const sections: DocSection[] = [{ level: 0, text: "", slug: "", body: "" }];
	const used = new Set<string>();
	tokens.forEach((token, index) => {
		if (token.type === "heading_open") {
			const text = plainText(tokens[index + 1]);
			const base = slugOf(text);
			let slug = base;
			for (let n = 1; used.has(slug); n++) slug = `${base}-${n}`;
			used.add(slug);
			token.attrSet("id", slug);
			tokens[index + 2].meta = { href: hrefTo(path, slug) };
			sections.push({ level: Number(token.tag.slice(1)), text, slug, body: "" });
			return;
		}
		const section = sections[sections.length - 1];
		if (token.type === "inline" && tokens[index - 1].type !== "heading_open") section.body += `${plainText(token)} `;
		if ((token.type === "fence" || token.type === "code_block") && !isDiagram(token)) section.body += `${token.content} `;
		const demo = demoIn(path, token);
		if (demo) {
			// Block level, so the paragraph round it goes.
			tokens[index - 1].hidden = tokens[index + 1].hidden = true;
			token.type = "html_block";
			token.content = demo;
			return;
		}
		for (const child of token.children ?? []) {
			if (child.type === "link_open") {
				const link = resolveLink(path, String(child.attrGet("href") ?? ""), paths);
				child.attrSet("href", link.href);
				if (link.onGitHub) child.attrSet("title", "Source file, on GitHub");
			}
			if (child.type === "image") {
				const src = String(child.attrGet("src") ?? "");
				const file = new URL(src, `file:///${path}`);
				child.attrSet("src", (file.protocol === "file:" && images.get(decodeURIComponent(file.pathname.slice(1)))) || src);
			}
		}
	});
	return { html: markdown.renderer.render(tokens, markdown.options, {}), sections: sections.filter(({ text, body }) => text || body) };
}

export { DEMO_THEME, renderDoc, slugOf };
export type { DocFiles, DocSection, RenderedDoc };
