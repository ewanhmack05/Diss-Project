import type { DocPage } from "./contents";
import type { DocSection } from "./markdown";

interface SearchEntry {
	page: DocPage;
	section: DocSection;
}

interface SearchPart {
	text: string;
	match: boolean;
}

interface SearchHit extends SearchEntry {
	snippet: SearchPart[];
}

// How much of the text to show round the first match.
const BEFORE = 40;
const LENGTH = 140;

function termsIn(query: string): string[] {
	return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

function snippetOf(body: string, terms: string[]): SearchPart[] {
	const text = body.replace(/\s+/g, " ").trim();
	const found = terms.map((term) => text.toLowerCase().indexOf(term)).filter((at) => at >= 0);
	const start = Math.max(0, Math.min(...(found.length ? found : [0])) - BEFORE);
	const shown = `${start > 0 ? "…" : ""}${text.slice(start, start + LENGTH)}${start + LENGTH < text.length ? "…" : ""}`;
	const pattern = new RegExp(`(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
	// Splitting on a group keeps the matches, at the odd places.
	return shown
		.split(pattern)
		.map((part, index) => ({ text: part, match: index % 2 === 1 }))
		.filter((part) => part.text);
}

// Sections with every word in them somewhere, the ones with it in a heading first.
function searchDocs(entries: SearchEntry[], query: string): SearchHit[] {
	const terms = termsIn(query);
	if (terms.length === 0) return [];
	return entries
		.map((entry) => {
			const heading = entry.section.text.toLowerCase();
			const title = entry.page.title.toLowerCase();
			const body = entry.section.body.toLowerCase();
			const every = terms.every((term) => heading.includes(term) || title.includes(term) || body.includes(term));
			// A page's name alone would bring back every section it has.
			const here = terms.some((term) => heading.includes(term) || body.includes(term));
			const score = terms.reduce((sum, term) => sum + (heading.includes(term) ? 2 : 0) + (title.includes(term) ? 1 : 0), 0);
			return { entry, score: every && here ? score + 1 : 0 };
		})
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ entry }) => ({ ...entry, snippet: snippetOf(entry.section.body, terms) }));
}

export { searchDocs };
export type { SearchEntry, SearchHit };
