// A page's address is docs.html#docs/guests.md/not-done - the file, then the
// heading. After the # so any static host serves it, with no routes to set up.
interface DocPlace {
	path: string;
	heading: string | null;
}

function hrefTo(path: string, heading?: string | null): string {
	return `#${encodeURI(path)}${heading ? `/${encodeURIComponent(heading)}` : ""}`;
}

// Null when there's no page in it.
function placeIn(hash: string): DocPlace | null {
	let text: string;
	try {
		text = decodeURIComponent(hash.replace(/^#/, ""));
	} catch {
		return null;
	}
	const match = text.match(/^(.+?\.md)(?:\/(.*))?$/);
	return match && { path: match[1], heading: match[2] || null };
}

const REPO = "https://github.com/ewanhmack05/Diss-Project";

function sourceUrl(path: string): string {
	return `${REPO}/blob/HEAD/${encodeURI(path)}`;
}

// Where a link in one of the files goes from here. Another .md file is its
// page, a folder with a README is that README, and anything else in the repo
// is on GitHub, since it isn't part of the build.
function resolveLink(from: string, href: string, paths: { has: (path: string) => boolean }): { href: string; onGitHub: boolean } {
	if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return { href, onGitHub: false };
	const url = new URL(href, `file:///${encodeURI(from)}`);
	const path = decodeURIComponent(url.pathname).replace(/^\/|\/$/g, "");
	const heading = decodeURIComponent(url.hash.slice(1));
	const page = [path, `${path}/README.md`].find((candidate) => paths.has(candidate));
	if (page) return { href: hrefTo(page, heading), onGitHub: false };
	return { href: sourceUrl(path) + url.hash, onGitHub: true };
}

export { hrefTo, placeIn, resolveLink, sourceUrl };
export type { DocPlace };
