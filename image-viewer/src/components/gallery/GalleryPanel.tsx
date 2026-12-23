import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import type { DockSide } from "../toolbar/dock";
import Icon from "../../icons/Icon";
import chevronLeftSvg from "../../icons/chevron-left.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import chevronUpSvg from "../../icons/chevron-up.svg?raw";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import { useGallery, type Gallery } from "./useGallery";
import {
	collectionsText,
	fileText,
	galleryLayout,
	kindText,
	liveText,
	peopleText,
	physicalText,
	pixelsText,
	positionText,
	scannerText,
	slideCredit,
	slideName,
	thumbnailRetryDelay,
	thumbnailUrl,
	wholeSlideTileUrl,
	zoomText,
	type GallerySlide,
} from "./slides";
import {
	GALLERY_PAGE_SIZE,
	NO_GALLERY_FILTERS,
	activeGalleryFilterCount,
	filterSlides,
	galleryFacets,
	isGalleryFiltered,
	neighbourShown,
	pageOf,
	pageOfSlide,
	shownText,
	type GalleryFilters,
} from "./galleryFilters";
import GalleryFilterMenu from "./GalleryFilterMenu";
import { useSlideTags } from "./useSlideTags";
import { filterTagsAfter, showingAsSent, slidesIn, slidesText, tagsOnSlides, toggledId } from "./slideTags";
import { PickedBar, SentTagNote, TagHistory, TagList } from "./SlideTagControls";
import { useMessagingContext } from "../../context/MessagingContext";
import type { OpenedSlideTag } from "../../context/MessagingContext";
import SavedPager from "../saved/SavedPager";
import { clampPage } from "../saved/paging";
import { PanelActions, PanelLead, usePanelLayout } from "../panel/PanelContext";
import MoreMenu from "../panel/MoreMenu";
import { useRightClickMenu } from "../panel/RightClickMenu";
import type { MenuItem } from "../panel/menuItems";
import { useCopyText } from "../panel/useCopyText";
import { pickedSlidesMenuItems, selectAllItem, slideMenuItems, tagMenuItems } from "./slideMenu";
import { searchWithSlide } from "./slideUrl";
import { useToastContext } from "../../context/ToastContext";
import { useGalleryViewContext } from "../../context/ChoicePreference";
import "./GalleryPanel.css";

interface GalleryPanelProps {
	storeUrl: string;
	// Where it's docked, if it is - that decides the layout.
	dockedSide: DockSide | null;
}

// The slide's picture, on its own background colour so a thin portrait slide
// sits in its box rather than stretching to it. A failed thumbnail is tried
// again a couple of times (see thumbnailRetryDelay), then falls back to the
// one tile that's the whole slide.
function Thumbnail({ tilerUrl, slide }: { tilerUrl: string; slide: GallerySlide }) {
	const [failures, setFailures] = useState(0);
	const [attempt, setAttempt] = useState(0);
	const delay = thumbnailRetryDelay(failures);
	const fallback = failures > 0 && delay === null;

	useEffect(() => {
		if (delay === null) return;
		const timer = window.setTimeout(() => setAttempt(failures), delay);
		return () => window.clearTimeout(timer);
	}, [failures, delay]);

	return (
		<span className="gallery-thumb" style={slide.backgroundColour ? { background: slide.backgroundColour } : undefined}>
			<img
				src={fallback ? wholeSlideTileUrl(tilerUrl, slide.id) : thumbnailUrl(tilerUrl, slide.id, attempt)}
				alt=""
				loading="lazy"
				draggable={false}
				onError={() => {
					if (!fallback) setFailures((count) => count + 1);
				}}
			/>
		</span>
	);
}

interface ItemProps {
	slide: GallerySlide;
	current: boolean;
	gallery: Gallery;
	onOpen: (slide: GallerySlide) => void;
	// In select mode a click picks it rather than opening it - null otherwise.
	picked: boolean | null;
	tags: string[];
	// Its right-click menu, worked out when it's opened - a filmstrip has every
	// slide in it.
	menuLabel: string;
	menu: () => MenuItem[];
	tagMenu: (tag: string) => MenuItem[];
}

function CardTag({ tag, menu }: { tag: string; menu: () => MenuItem[] }) {
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${tag}`, menu);
	return (
		<span className="gallery-card-tag" onContextMenu={onContextMenu}>
			{tag}
			{popup}
		</span>
	);
}

interface SlideAboutProps {
	slide: GallerySlide;
	gallery: Gallery;
	tags: string[];
	tagMenu: (tag: string) => MenuItem[];
	current: boolean;
}

// Everything about a slide - on its card, and beside the filmstrip for the open one.
function SlideAbout({ slide, gallery, tags, tagMenu, current }: SlideAboutProps) {
	const summary = gallery.summaries.get(slide.id);
	const lines = [pixelsText(slide), zoomText(slide), physicalText(slide), kindText(slide), fileText(slide)].filter(Boolean);
	const credit = slideCredit(slide.id);
	const live = liveText(summary);
	const people = peopleText(gallery.people.get(slide.id) ?? 0);
	return (
		<span className="gallery-card-about">
			<span className="gallery-card-name">{slideName(slide)}</span>
			{slideName(slide) !== slide.id && <span className="gallery-card-id">{slide.id}</span>}
			{lines.map((line) => (
				<span key={line} className="gallery-card-line">
					{line}
				</span>
			))}
			{credit && <span className="gallery-card-line">{credit.text}</span>}
			<span className="gallery-card-line gallery-card-line--work">
				{gallery.summaryFailed ? "Couldn't load collections" : collectionsText(summary)}
			</span>
			{live && <span className="gallery-card-line gallery-card-line--live">{live}</span>}
			{people && <span className="gallery-card-line gallery-card-line--live">{people}</span>}
			{tags.length > 0 && (
				<span className="gallery-card-tags" aria-label={`Tags: ${tags.join(", ")}`}>
					{tags.map((tag) => (
						<CardTag key={tag} tag={tag} menu={() => tagMenu(tag)} />
					))}
				</span>
			)}
			{current && <span className="gallery-card-line gallery-card-line--current">Open now</span>}
		</span>
	);
}

function Card({ slide, current, gallery, onOpen, picked, tags, menuLabel, menu, tagMenu }: ItemProps) {
	const { source } = useImageViewerContext();
	const { onContextMenu, popup } = useRightClickMenu(menuLabel, menu);
	return (
		<li onContextMenu={onContextMenu}>
			<button
				type="button"
				className={`gallery-card${current ? " gallery-card--current" : ""}${picked ? " gallery-card--picked" : ""}`}
				aria-current={current ? "true" : undefined}
				aria-pressed={picked ?? undefined}
				title={scannerText(slide) ?? undefined}
				onClick={() => onOpen(slide)}
			>
				<Thumbnail tilerUrl={source.tilerUrl} slide={slide} />
				<SlideAbout slide={slide} gallery={gallery} tags={tags} tagMenu={tagMenu} current={current} />
			</button>
			{popup}
		</li>
	);
}

function Tile({ slide, current, gallery, onOpen, picked, tags, menuLabel, menu }: Omit<ItemProps, "tagMenu">) {
	const { source } = useImageViewerContext();
	const { onContextMenu, popup } = useRightClickMenu(menuLabel, menu);
	const live = (gallery.summaries.get(slide.id)?.liveSessions ?? 0) > 0 || (gallery.people.get(slide.id) ?? 0) > 0;
	const name = slideName(slide);
	return (
		<li onContextMenu={onContextMenu}>
			<button
				type="button"
				className={`gallery-tile${current ? " gallery-tile--current" : ""}${live ? " gallery-tile--live" : ""}${picked ? " gallery-tile--picked" : ""}`}
				aria-current={current ? "true" : undefined}
				aria-pressed={picked ?? undefined}
				aria-label={picked !== null ? `Pick ${name}` : current ? `${name}, open now` : `Open ${name}`}
				title={[name, pixelsText(slide), zoomText(slide), slideCredit(slide.id)?.text, tags.join(", ")].filter(Boolean).join("\n")}
				onClick={() => onOpen(slide)}
			>
				<Thumbnail tilerUrl={source.tilerUrl} slide={slide} />
				<span className="gallery-tile-name">{name}</span>
			</button>
			{popup}
		</li>
	);
}

type GalleryPage = "slides" | "tags" | "history";

// Every slide the tiler has, to move between. Cards (everything about each
// slide) or a filmstrip (pictures and arrows) - your own setting, from the
// user panel. Floating, the cards come a page at a time; docked, either runs
// along the edge. The search box and Filter sheet narrow all of them, and the
// arrows step through what's showing. Picking slides to tag, the tag list
// and the tag history are in the header's menu, floating only. A tag opened
// from a message shows here too: as it is now, or the slides that had it
// when it was sent if no slide has it any more.
function GalleryPanel({ storeUrl, dockedSide }: GalleryPanelProps) {
	const { source, startSlideId, moveToSlide } = useImageViewerContext();
	const { addToast } = useToastContext();
	const copyText = useCopyText();
	const { view: galleryView } = useGalleryViewContext();
	const wide = usePanelLayout().startsWith("wide");
	const gallery = useGallery(storeUrl);
	const slideTags = useSlideTags(storeUrl);
	const [picking, setPicking] = useState(false);
	const [picked, setPicked] = useState<string[]>([]);
	const [pageView, setPageView] = useState<GalleryPage>("slides");
	const [search, setSearch] = useState("");
	const [filters, setFilters] = useState<GalleryFilters>(NO_GALLERY_FILTERS);
	const [page, setPage] = useState(0);
	const { status: messaging, sendToSomeone, openedSlideTag, clearOpenedSlideTag } = useMessagingContext();
	const [sent, setSent] = useState<OpenedSlideTag | null>(null);

	// Opened from a message: just that tag, from a clean slate. Done while
	// rendering rather than in an effect, so there's no frame of the old view.
	if (openedSlideTag && openedSlideTag.request !== sent?.request) {
		setSent(openedSlideTag);
		setSearch("");
		setFilters({ ...NO_GALLERY_FILTERS, tags: [openedSlideTag.tag] });
		setPage(0);
		setPageView("slides");
		setPicking(false);
		setPicked([]);
	}
	useEffect(() => {
		if (sent) clearOpenedSlideTag(sent.request);
	}, [sent, clearOpenedSlideTag]);

	const layout = galleryLayout(dockedSide, galleryView);
	const listRef = useRef<HTMLUListElement>(null);
	const current = source.slideId;
	const canTag = !dockedSide && slideTags.status === "ready";
	// Without the bar to tag them from, a click opens a slide as usual.
	const selecting = picking && canTag;
	const shownPage = canTag ? pageView : "slides";
	// A sent tag no slide has now: its slides as sent, narrowed by the rest.
	const asSent = showingAsSent(sent, filters.tags, slideTags.tags);
	const sayAsSent = asSent && slideTags.status !== "loading";

	const shown = useMemo(() => {
		const activity = { summaries: gallery.summaries, people: gallery.people, tags: slideTags.bySlide };
		if (asSent && sent) return filterSlides(slidesIn(gallery.slides, sent.slideIds), search, { ...filters, tags: [] }, activity);
		return filterSlides(gallery.slides, search, filters, activity);
	}, [gallery.slides, gallery.summaries, gallery.people, slideTags.bySlide, search, filters, asSent, sent]);
	const facets = useMemo(() => galleryFacets(gallery.slides, slideTags.bySlide), [gallery.slides, slideTags.bySlide]);
	const tagsNote =
		slideTags.status === "loading"
			? "Loading tags…"
			: slideTags.status === "error"
				? "Couldn't load the tags."
				: slideTags.status === "guest"
					? "Sign in to use tags."
					: null;
	const filtered = isGalleryFiltered(search, filters);
	const cards = layout.startsWith("cards");
	// Only floating cards come a page at a time - along an edge it's one long line.
	const paged = layout === "cards";
	const onPage = paged ? pageOf(shown, clampPage(page, shown.length, GALLERY_PAGE_SIZE), GALLERY_PAGE_SIZE) : shown;

	// The cards open on the page the open slide's on - when it moves, when
	// switching to cards and when the slides arrive. Not when what's showing
	// changes otherwise: a live count going up mustn't move the page under you,
	// and searching and filtering start from the first page (see narrow).
	// Before paint, or the first page is drawn for a frame and its thumbnails
	// are asked for on the way.
	const jumpWhen = `${current}|${paged}|${gallery.slides.length}`;
	const jumpedFor = useRef("");
	useLayoutEffect(() => {
		if (!paged || jumpedFor.current === jumpWhen) return;
		jumpedFor.current = jumpWhen;
		setPage(pageOfSlide(shown, current, GALLERY_PAGE_SIZE));
	}, [jumpWhen, paged, shown, current]);

	// The open one stays in sight - after a move, and when the layout changes.
	useEffect(() => {
		listRef.current?.querySelector<HTMLElement>("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [current, layout, gallery.slides, page, shownPage]);

	const open = (slide: GallerySlide) => {
		if (selecting) setPicked((now) => toggledId(now, slide.id));
		else if (slide.id !== current) void moveToSlide(slide.id);
	};
	const pickedOf = (slide: GallerySlide) => (selecting ? picked.includes(slide.id) : null);
	const stopPicking = () => {
		setPicking(false);
		setPicked([]);
	};
	const startPicking = (slideIds: string[]) => {
		setPicking(true);
		setPicked(slideIds);
		setPageView("slides");
	};
	const unselectAll = () => setPicked([]);
	const selectAll = selectAllItem(
		shown.map((slide) => slide.id),
		setPicked,
	);
	const allTags = slideTags.tags.map(({ tag }) => tag);
	const addTag = (slideIds: string[], tag: string, what: string) =>
		void slideTags.add(slideIds, tag).then((added) => added && addToast(`Tagged ${what} ${tag}`, "success"));
	// Only the picked ones that have it, so the toast counts them right.
	const takeOffPicked = (tag: string) => {
		const having = picked.filter((id) => slideTags.bySlide.get(id)?.includes(tag));
		if (having.length > 0) void slideTags.remove(having, tag);
	};
	const sendTag =
		messaging === "off"
			? null
			: (tag: string) => sendToSomeone({ label: `Tag: ${tag}`, slideTag: { tag, slideIds: slideTags.tags.find((view) => view.tag === tag)?.slideIds ?? [] } });
	// Right-clicking one of several picked ones is for all of them.
	const isOneOfPicked = (slide: GallerySlide) => selecting && picked.length > 1 && picked.includes(slide.id);
	const menuLabelFor = (slide: GallerySlide) => `Options for ${isOneOfPicked(slide) ? `${picked.length.toLocaleString("en-GB")} picked slides` : slideName(slide)}`;
	const menuFor = (slide: GallerySlide) => {
		const onOpen = selecting && slide.id !== current ? () => void moveToSlide(slide.id) : null;
		if (isOneOfPicked(slide)) {
			return pickedSlidesMenuItems({
				count: picked.length,
				on: tagsOnSlides(slideTags.tags, picked),
				allTags,
				onOpen,
				selectAll,
				onUnselectAll: unselectAll,
				onTag: (tag) => addTag(picked, tag, slidesText(picked.length)),
				onUntag: takeOffPicked,
			});
		}
		const name = slideName(slide);
		const credit = slideCredit(slide.id);
		return slideMenuItems({
			tags: slideTags.bySlide.get(slide.id) ?? [],
			// Tagging one slide needs no more room than its menu, so docked works too.
			allTags: slideTags.status === "ready" ? allTags : null,
			onOpen,
			onSelect: canTag && !selecting ? () => startPicking([slide.id]) : null,
			selectAll: selecting ? selectAll : null,
			onTag: (tag) => addTag([slide.id], tag, name),
			onUntag: (tag) => void slideTags.remove([slide.id], tag),
			// Just the slide - not an invite or anything else in the address now.
			onCopyLink: () => copyText(window.location.origin + window.location.pathname + searchWithSlide("", slide.id, startSlideId), `the link to ${name}`),
			onCopyName: () => copyText(name, name),
			onSource: credit && (() => window.open(credit.url, "_blank", "noopener")),
		});
	};
	const narrow = (next: { search?: string; filters?: GalleryFilters }) => {
		if (next.search !== undefined) setSearch(next.search);
		if (next.filters) setFilters(next.filters);
		setPage(0);
		listRef.current?.scrollTo({ top: 0, left: 0 });
	};
	const showTag = (tag: string) => {
		setPageView("slides");
		narrow({ filters: { ...NO_GALLERY_FILTERS, tags: [tag] } });
	};
	const clearAll = () => narrow({ search: "", filters: NO_GALLERY_FILTERS });
	const tagMenuFor = (slide: GallerySlide, tag: string) =>
		tagMenuItems({
			tag,
			isOnlyFilter: activeGalleryFilterCount(filters) === 1 && filters.tags.length === 1 && filters.tags[0] === tag,
			onShow: () => showTag(tag),
			onUntag: slideTags.status === "ready" ? () => void slideTags.remove([slide.id], tag) : null,
			onSend: sendTag && (() => sendTag(tag)),
			onManage: canTag ? () => setPageView("tags") : null,
		});
	const turnPage = (next: number) => {
		setPage(next);
		listRef.current?.scrollTo({ top: 0 });
	};
	const previous = neighbourShown(shown, gallery.slides, current, -1);
	const next = neighbourShown(shown, gallery.slides, current, 1);
	const vertical = layout === "strip-vertical";
	// Along the top or bottom, and floating, the arrows go up in the header.
	const ribbonUp = layout === "strip-horizontal" && shownPage === "slides";
	const openSlide = gallery.slides.find((slide) => slide.id === current);
	const details = useRightClickMenu(openSlide ? menuLabelFor(openSlide) : "", () => (openSlide ? menuFor(openSlide) : []));
	const ribbon = (
		<div className="gallery-ribbon">
			<button
				type="button"
				className="pn-ib"
				disabled={!previous}
				aria-label={previous ? `Previous slide, ${slideName(previous)}` : "Previous slide"}
				onClick={() => previous && open(previous)}
			>
				<Icon svg={vertical ? chevronUpSvg : chevronLeftSvg} size={16} />
			</button>
			<span className="pn-meta pn-num gallery-ribbon-text">{positionText(shown, current)}</span>
			<button
				type="button"
				className="pn-ib"
				disabled={!next}
				aria-label={next ? `Next slide, ${slideName(next)}` : "Next slide"}
				onClick={() => next && open(next)}
			>
				<Icon svg={vertical ? chevronDownSvg : chevronRightSvg} size={16} />
			</button>
		</div>
	);
	const ready = gallery.status === "ready" && gallery.slides.length > 0;
	const status =
		gallery.status !== "ready" ? "" : filtered ? shownText(shown, gallery.slides.length, current) : positionText(gallery.slides, current);

	const list = () => {
		if (gallery.status === "loading") return <p className="pn-empty">Loading slides…</p>;
		if (gallery.status === "error") return <p className="pn-empty">Couldn't reach the tile server.</p>;
		if (gallery.slides.length === 0) return <p className="pn-empty">The tile server has no slides.</p>;
		if (shown.length === 0 && sayAsSent && sent && slidesIn(gallery.slides, sent.slideIds).length === 0) {
			return <p className="pn-empty">None of the {sent.tag} slides are on this tile server.</p>;
		}
		if (shown.length === 0) {
			return (
				<div className="pn-empty gallery-none">
					No slides match.
					<button type="button" className="pn-btn" onClick={clearAll}>
						Clear search and filters
					</button>
				</div>
			);
		}
		if (cards) {
			return (
				<ul ref={listRef} className="gallery-cards themed-scroll">
					{onPage.map((slide) => (
						<Card
							key={slide.id}
							slide={slide}
							current={slide.id === current}
							gallery={gallery}
							onOpen={open}
							picked={pickedOf(slide)}
							tags={slideTags.bySlide.get(slide.id) ?? []}
							menuLabel={menuLabelFor(slide)}
							menu={() => menuFor(slide)}
							tagMenu={(tag) => tagMenuFor(slide, tag)}
						/>
					))}
				</ul>
			);
		}
		return (
			<div className={`gallery-strip gallery-strip--${vertical ? "vertical" : "horizontal"}`}>
				<ul ref={listRef} className="gallery-strip-list themed-scroll">
					{onPage.map((slide) => (
						<Tile
							key={slide.id}
							slide={slide}
							current={slide.id === current}
							gallery={gallery}
							onOpen={open}
							picked={pickedOf(slide)}
							tags={slideTags.bySlide.get(slide.id) ?? []}
							menuLabel={menuLabelFor(slide)}
							menu={() => menuFor(slide)}
						/>
					))}
				</ul>
				{!ribbonUp && ribbon}
			</div>
		);
	};

	const menu = canTag && (
		<PanelActions>
			<MoreMenu
				label="Gallery options"
				items={[
					picking
						? { label: "Stop selecting", onSelect: stopPicking }
						: {
								label: "Select slides",
								onSelect: () => {
									setPicking(true);
									setPageView("slides");
								},
							},
					{ label: "Manage tags", onSelect: () => setPageView("tags") },
					{ label: "Tag history", onSelect: () => setPageView("history") },
				]}
			/>
		</PanelActions>
	);

	if (shownPage === "tags") {
		return (
			<div className="gallery">
				{menu}
				<TagList
					slideTags={slideTags}
					slides={gallery.slides}
					onBack={() => setPageView("slides")}
					onHistory={() => setPageView("history")}
					onShow={showTag}
					onSelect={startPicking}
					onSend={sendTag}
					onRenamed={(from, to) => setFilters((now) => ({ ...now, tags: filterTagsAfter(now.tags, from, to) }))}
				/>
			</div>
		);
	}
	if (shownPage === "history") {
		return (
			<div className="gallery">
				{menu}
				<TagHistory slideTags={slideTags} onShow={showTag} onBack={() => setPageView("tags")} />
			</div>
		);
	}

	return (
		<div className={`gallery gallery--${layout}${dockedSide ? " gallery--docked" : ""}${wide ? " gallery--wide" : ""}`}>
			{menu}
			{ready && ribbonUp && shown.length > 0 && <PanelLead>{ribbon}</PanelLead>}
			<div className="gallery-main">
				{ready && (
					<div className="gallery-top">
						{cards && status && <p className="pn-meta pn-num gallery-status">{status}</p>}
						<div className="saved-search-row gallery-search">
							<input
								type="search"
								className="pn-field"
								value={search}
								placeholder="Search slides"
								aria-label="Search slides by name"
								onChange={(e) => narrow({ search: e.target.value })}
							/>
							<GalleryFilterMenu
								filters={filters}
								onChange={(next) => narrow({ filters: next })}
								searching={search.trim() !== ""}
								onClearAll={clearAll}
								facets={facets}
								collectionsUnknown={gallery.summaryFailed}
								tagsNote={tagsNote}
							/>
						</div>
						{sayAsSent && sent && (
							<SentTagNote
								sent={sent}
								slides={gallery.slides}
								status={slideTags.status}
								onTag={canTag ? () => slideTags.add(sent.slideIds, sent.tag) : null}
								onClear={() => narrow({ filters: NO_GALLERY_FILTERS })}
							/>
						)}
					</div>
				)}
				{list()}
				{ready && wide && layout === "strip-horizontal" && (
					<section className="gallery-details themed-scroll" aria-label="Open slide" onContextMenu={details.onContextMenu}>
						{details.popup}
						{openSlide ? (
							<SlideAbout
								slide={openSlide}
								gallery={gallery}
								tags={slideTags.bySlide.get(openSlide.id) ?? []}
								tagMenu={(tag) => tagMenuFor(openSlide, tag)}
								current={false}
							/>
						) : (
							<p className="pn-empty">The open slide isn't on this tile server.</p>
						)}
					</section>
				)}
			</div>
			{paged && shown.length > 0 && (
				<div className="pn-foot gallery-pager">
					<SavedPager
						page={clampPage(page, shown.length, GALLERY_PAGE_SIZE)}
						total={shown.length}
						pageSize={GALLERY_PAGE_SIZE}
						loading={false}
						onPage={turnPage}
					/>
				</div>
			)}
			{ready && selecting && (
				<PickedBar slideTags={slideTags} picked={picked} onTakeOff={takeOffPicked} selectAll={selectAll} onUnselectAll={unselectAll} onDone={stopPicking} />
			)}
		</div>
	);
}

export default GalleryPanel;
