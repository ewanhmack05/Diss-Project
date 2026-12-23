import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { browserStorage } from "../choicePreference";
import { applyTheme, lastTheme } from "../components/theme/theme";
import Icon from "../icons/Icon";
import bookSvg from "../icons/book.svg?raw";
import { hrefTo, placeIn, sourceUrl, type DocPlace } from "./address";
import type { MenuItem } from "../components/panel/menuItems";
import { useRightClickMenu } from "../components/panel/RightClickMenu";
import { useCopyText } from "../components/panel/useCopyText";
import { contentsOf, HOME, type DocPage } from "./contents";
import { drawDiagrams } from "./diagrams";
import { IMAGES, SOURCES } from "./files";
import { DEMO_THEME, renderDoc } from "./markdown";
import { searchDocs, type SearchEntry } from "./search";
import "./DocsPage.css";

const CONTENTS = contentsOf(SOURCES);
const PAGES = CONTENTS.flatMap((group) => group.pages);
const FILES = { paths: SOURCES, images: IMAGES };
const MOST_HITS = 50;

// Everything search looks through. Reading every file takes a moment, so it
// waits for the first search.
let entries: SearchEntry[] | null = null;
function searchEntries(): SearchEntry[] {
	entries ??= PAGES.flatMap((page) => renderDoc(page.path, SOURCES.get(page.path)!, FILES).sections.map((section) => ({ page, section })));
	return entries;
}

// Where to be, and how far down it was left - kept in the browser's history so
// Back goes to the same spot.
interface Visit extends DocPlace {
	top: number | null;
}

function currentVisit(): Visit {
	const place = window.location.hash.length > 1 ? placeIn(window.location.hash) : { path: HOME, heading: null };
	const top: unknown = window.history.state?.top;
	return { path: place?.path ?? "", heading: place?.heading ?? null, top: typeof top === "number" ? top : null };
}

function useVisit(): [Visit, revisit: () => void] {
	const [visit, setVisit] = useState(currentVisit);
	useEffect(() => {
		const onMove = () => setVisit(currentVisit());
		window.addEventListener("popstate", onMove);
		return () => window.removeEventListener("popstate", onMove);
	}, []);
	const revisit = () => {
		window.history.replaceState(null, "");
		setVisit(currentVisit());
	};
	return [visit, revisit];
}

// The viewer's theme, changing along with it if that's open in another tab.
function useTheme(): "dark" | "light" {
	const [choice, setChoice] = useState(() => lastTheme(browserStorage(false)));
	const [shown, setShown] = useState<"dark" | "light">("dark");
	useEffect(() => {
		const onStorage = () => setChoice(lastTheme(browserStorage(false)));
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, []);
	useLayoutEffect(() => applyTheme(choice, setShown), [choice]);
	return shown;
}

function DocsPage() {
	const [visit, revisit] = useVisit();
	const theme = useTheme();
	const [query, setQuery] = useState("");
	// Only on a narrow screen, where the contents take the article's place. Kept
	// as the visit it was opened on, so going anywhere closes it.
	const [menuAt, setMenuAt] = useState<Visit | null>(null);
	const menuOpen = menuAt === visit;
	const scroller = useRef<HTMLElement>(null);
	const article = useRef<HTMLElement>(null);

	const index = PAGES.findIndex((page) => page.path === visit.path);
	const page = index >= 0 ? PAGES[index] : null;
	const doc = useMemo(() => page && renderDoc(page.path, SOURCES.get(page.path)!, FILES), [page]);
	// The same object each render, or React would write the page again and lose the drawn diagrams.
	const html = useMemo(() => ({ __html: (doc?.html ?? "").replaceAll(`?theme=${DEMO_THEME}`, `?theme=${theme}`) }), [doc, theme]);
	const hits = useMemo(() => (query.trim() ? searchDocs(searchEntries(), query) : null), [query]);

	useEffect(() => {
		document.title = page ? `${page.title} - Documentation` : "Documentation";
	}, [page]);

	// Where the last move left the scroll, to tell whether it's been scrolled since.
	const settled = useRef(0);
	const goToVisit = useRef(() => {});
	useLayoutEffect(() => {
		goToVisit.current = () => {
			const box = scroller.current!;
			const heading = visit.heading && article.current?.querySelector(`[id="${CSS.escape(visit.heading)}"]`);
			if (visit.top !== null) box.scrollTop = visit.top;
			else if (heading) heading.scrollIntoView();
			else box.scrollTop = 0;
			settled.current = box.scrollTop;
		};
		goToVisit.current();
	}, [visit]);

	const firstPath = useRef(visit.path);
	useEffect(() => {
		if (firstPath.current === visit.path) return;
		firstPath.current = "";
		scroller.current?.focus({ preventScroll: true });
	}, [visit.path]);

	useEffect(() => {
		const stop = new AbortController();
		drawDiagrams(article.current!, theme === "dark", stop.signal)
			.then(() => {
				// They're taller than their text was, so go again unless it's been scrolled.
				if (!stop.signal.aborted && scroller.current?.scrollTop === settled.current) goToVisit.current();
			})
			.catch((error) => console.warn("Couldn't load the diagrams", error));
		return () => stop.abort();
	}, [doc, theme]);

	const keepScroll = () => window.history.replaceState({ top: scroller.current?.scrollTop }, "");

	// A link to where you already are keeps the scroll it was left at, but you want
	// the heading back.
	const onClick = (event: MouseEvent) => {
		if ((event.target as Element).closest("a")?.href === window.location.href) revisit();
	};

	const copyText = useCopyText();
	// The article is written in as HTML, so its menus go by what was pointed at.
	const menuFor = (target: Element): MenuItem[] => {
		const link = target.closest("a");
		if (link) {
			return [
				// One that opens in a new tab anyway only needs copying.
				...(link.target ? [] : [{ label: "Open in new tab", onSelect: () => void window.open(link.href, "_blank", "noopener") }]),
				{ label: "Copy link", onSelect: () => copyText(link.href, "the link") },
			];
		}
		const code = target.closest(".docs-article pre:not(.docs-diagram)");
		if (code) return [{ label: "Copy code", onSelect: () => copyText((code.textContent ?? "").trimEnd(), "the code") }];
		const permalink = target.closest(".docs-article :is(h1, h2, h3, h4, h5, h6)")?.querySelector<HTMLAnchorElement>(".docs-permalink");
		return permalink ? [{ label: "Copy link to this section", onSelect: () => copyText(permalink.href, "the link to this section") }] : [];
	};
	const { onContextMenu, popup } = useRightClickMenu("Options", menuFor);

	return (
		<div className="docs" data-menu={menuOpen || undefined} onClick={onClick} onContextMenu={onContextMenu}>
			<header className="docs-bar">
				<button type="button" className="pn-btn" aria-expanded={menuOpen} aria-controls="docs-side" onClick={() => setMenuAt(menuOpen ? null : visit)}>
					{menuOpen ? "Close" : "Contents"}
				</button>
				<span className="docs-bar-title">{page?.title ?? "Documentation"}</span>
			</header>
			<div id="docs-side" className="docs-side themed-scroll">
				<a className="docs-home" href={hrefTo(HOME)}>
					<Icon svg={bookSvg} size={20} />
					Documentation
				</a>
				<div role="search" className="docs-search">
					<input type="search" placeholder="Search docs" aria-label="Search docs" value={query} onChange={(event) => setQuery(event.target.value)} />
				</div>
				{hits ? (
					<div className="docs-hits">
						<p className="docs-hits-count" role="status">
							{hits.length === 0 ? "Nothing found" : hits.length > MOST_HITS ? `First ${MOST_HITS} of ${hits.length} results` : `${hits.length} result${hits.length === 1 ? "" : "s"}`}
						</p>
						<ul>
							{hits.slice(0, MOST_HITS).map(({ page: hitPage, section, snippet }) => (
								<li key={hrefTo(hitPage.path, section.slug)}>
									<a href={hrefTo(hitPage.path, section.slug)}>
										<span className="docs-hit-title">{section.text || hitPage.title}</span>
										<span className="docs-hit-page">{hitPage.title}</span>
										<span className="docs-hit-text">{snippet.map((part, at) => (part.match ? <mark key={at}>{part.text}</mark> : part.text))}</span>
									</a>
								</li>
							))}
						</ul>
					</div>
				) : (
					<nav aria-label="Contents">
						{CONTENTS.map((group) => (
							<details key={group.title} open={group.title === page?.group}>
								<summary>{group.title}</summary>
								<ul>
									{group.pages.map((each) => (
										<li key={each.path}>
											<a href={hrefTo(each.path)} aria-current={each === page ? "page" : undefined}>
												{each.title}
											</a>
											{each === page && doc && (
												<ul className="docs-headings">
													{doc.sections
														.filter((section) => section.level === 2)
														.map((section) => (
															<li key={section.slug}>
																<a href={hrefTo(each.path, section.slug)}>{section.text}</a>
															</li>
														))}
												</ul>
											)}
										</li>
									))}
								</ul>
							</details>
						))}
					</nav>
				)}
			</div>
			<main className="docs-main themed-scroll" ref={scroller} tabIndex={-1} onScrollEnd={keepScroll}>
				<div className="docs-column">
					<div className="docs-top">
						<nav aria-label="Breadcrumbs">
							<ol>
								<li>
									<a href={hrefTo(HOME)}>Documentation</a>
								</li>
								{page && <li>{page.group}</li>}
								{page && <li aria-current="page">{page.title}</li>}
							</ol>
						</nav>
						{page && <a href={sourceUrl(page.path)}>View on GitHub</a>}
					</div>
					{!page && (
						<p>
							There's no page at this address. It may have been renamed - try the search, or start from <a href={hrefTo(HOME)}>the first page</a>.
						</p>
					)}
					<article ref={article} className="docs-article" dangerouslySetInnerHTML={html} />
					{page && <PageLinks previous={PAGES[index - 1]} next={PAGES[index + 1]} />}
				</div>
			</main>
			{popup}
		</div>
	);
}

function PageLinks({ previous, next }: { previous?: DocPage; next?: DocPage }) {
	return (
		<nav className="docs-turn" aria-label="Previous and next page">
			{previous && (
				<a className="pn-btn" rel="prev" href={hrefTo(previous.path)}>
					← {previous.title}
				</a>
			)}
			{next && (
				<a className="pn-btn docs-turn-next" rel="next" href={hrefTo(next.path)}>
					{next.title} →
				</a>
			)}
		</nav>
	);
}

export default DocsPage;
