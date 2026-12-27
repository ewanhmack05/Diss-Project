// Slide tags - "patient 12", "H&E", "x40" - that anyone signed in can put on
// slides and take off, kept in annotation-store with the history log (see
// docs/slide-tags.md). The gallery's Filter sheet narrows by them. The calls,
// and what the gallery works out from what they answer.

import type { GallerySlide } from "./slides";

// A tag and every slide that has it.
interface TagView {
	tag: string;
	slideIds: string[];
}

// One change, for the tag history. canPutBack is false for one that only
// added tags.
interface SlideTagChange {
	id: string;
	userId: string;
	userName: string;
	what: string;
	created: string;
	tags: string[];
	slideIds: string[];
	canPutBack: boolean;
}

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;

// The store's message on a 400, 404 or 409, or a plain one.
class SlideTagError extends Error {}

// The store sends its message as a JSON string, with ' as '.
function storeMessage(body: string): string {
	try {
		const said: unknown = JSON.parse(body);
		return typeof said === "string" ? said : "";
	} catch {
		return body;
	}
}

async function answer<T>(response: Response, fallback: string): Promise<T> {
	if (!response.ok) {
		if (response.status === 404) throw new SlideTagError("No slide has that tag any more");
		const said = response.status === 400 || response.status === 409 ? storeMessage(await response.text()) : "";
		throw new SlideTagError(said || fallback);
	}
	return (await response.json()) as T;
}

const CHANGE_SET_HEADER = "Change-Set-Id";

// What a change answers - every tag - and the change set it went in, to put
// it back.
async function withChangeSet(response: Response, fallback: string): Promise<{ tags: TagView[]; changeSet: string | null }> {
	const tags = await answer<TagView[]>(response, fallback);
	return { tags, changeSet: response.headers.get(CHANGE_SET_HEADER) };
}

function post(authFetch: AuthFetch, url: string, body?: unknown): Promise<Response> {
	return authFetch(url, {
		method: "POST",
		headers: body === undefined ? undefined : { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

function slideTagApi(authFetch: AuthFetch, storeUrl: string) {
	const base = `${storeUrl}/slidetags`;
	return {
		list: async () => answer<TagView[]>(await authFetch(base), "Couldn't load the tags"),
		add: async (slideIds: string[], tags: string[]) => withChangeSet(await post(authFetch, `${base}/add`, { slideIds, tags }), "Couldn't add the tag"),
		remove: async (slideIds: string[], tags: string[]) =>
			withChangeSet(await post(authFetch, `${base}/remove`, { slideIds, tags }), "Couldn't take the tag off"),
		rename: async (tag: string, to: string) => withChangeSet(await post(authFetch, `${base}/rename`, { tag, to }), "Couldn't rename the tag"),
		deleteTag: async (tag: string) => withChangeSet(await post(authFetch, `${base}/delete`, { tag }), "Couldn't delete the tag"),
		history: async (skip: number, take: number) =>
			answer<SlideTagChange[]>(await authFetch(`${base}/history?skip=${skip}&take=${take}`), "Couldn't load the tag history"),
		historyTotal: async () => answer<number>(await authFetch(`${base}/history/total`), "Couldn't load the tag history"),
		restore: async (changeSetId: string) => answer<TagView[]>(await post(authFetch, `${base}/history/${changeSetId}/restore`), "Couldn't put it back"),
	};
}

type SlideTagApi = ReturnType<typeof slideTagApi>;

// Each slide's tags, by id, in the order the store sends tags (by name).
function tagsBySlide(tags: TagView[]): Map<string, string[]> {
	const bySlide = new Map<string, string[]>();
	for (const { tag, slideIds } of tags) {
		for (const slideId of slideIds) bySlide.set(slideId, [...(bySlide.get(slideId) ?? []), tag]);
	}
	return bySlide;
}

// The tags any of these slides have, each with how many of them have it -
// what select mode offers to take off.
function tagsOnSlides(tags: TagView[], slideIds: string[]): { tag: string; count: number }[] {
	const picked = new Set(slideIds);
	return tags.map(({ tag, slideIds: on }) => ({ tag, count: on.filter((id) => picked.has(id)).length })).filter(({ count }) => count > 0);
}

// The most slides the store takes in one change (MaxSlidesAtOnce in its
// SlideTagEndpoints).
const MAX_SLIDES_AT_ONCE = 1_000;

// What's typed into the tag box, tidied the way the store will - empty if
// there's nothing there. The store makes it match an existing tag's case.
function tidyTag(typed: string): string {
	return typed.trim().replace(/\s+/g, " ");
}

// The existing tag it'll become, if there is one - "h&e" is "H&E".
function existingTag(tags: TagView[], typed: string): string | null {
	const tidy = tidyTag(typed).toLowerCase();
	return tags.find(({ tag }) => tag.toLowerCase() === tidy)?.tag ?? null;
}

// The filter's tags after a rename, merge or delete, so a chip that was on
// stays on under its new name, or goes.
function filterTagsAfter(filterTags: string[], from: string, to: string | null): string[] {
	if (!filterTags.includes(from)) return filterTags;
	const renamed = filterTags.flatMap((tag) => (tag !== from ? [tag] : to ? [to] : []));
	return [...new Set(renamed)];
}

// The slides the tiler has from a list, in the gallery's order.
function slidesIn<T extends Pick<GallerySlide, "id">>(slides: T[], slideIds: string[]): T[] {
	const wanted = new Set(slideIds);
	return slides.filter((slide) => wanted.has(slide.id));
}

// Slide ids the tiler doesn't have - moved or deleted files.
function missingSlides(slides: Pick<GallerySlide, "id">[], slideIds: string[]): string[] {
	const have = new Set(slides.map((slide) => slide.id));
	return slideIds.filter((id) => !have.has(id));
}

// A tag opened from a message: shown as it is now - the filter on that tag -
// unless no slide has it any more (deleted or renamed since), when it's the
// slides that had it when it was sent. Only while the filter is that tag on
// its own: picking other tags is moving on from it.
function showingAsSent(sent: { tag: string } | null, filterTags: string[], tags: TagView[]): boolean {
	if (!sent || filterTags.length !== 1 || filterTags[0] !== sent.tag) return false;
	return !tags.some(({ tag, slideIds }) => tag === sent.tag && slideIds.length > 0);
}

function slidesText(count: number): string {
	return `${count.toLocaleString("en-GB")} slide${count === 1 ? "" : "s"}`;
}

// What a change did, as a line - "Alice deleted Patient 12, 3 slides".
const WHAT_SAID: Record<string, string> = {
	"add tags": "tagged slides with",
	"take tags off": "took off",
	"rename tag": "renamed",
	"merge tags": "merged",
	"delete tag": "deleted",
	restore: "put back",
};

function changeLine(change: Pick<SlideTagChange, "userName" | "what" | "tags" | "slideIds">): string {
	const did = WHAT_SAID[change.what] ?? change.what;
	const joiner = change.what === "rename tag" || change.what === "merge tags" ? " and " : ", ";
	const tags = change.tags.length > 0 ? change.tags.join(joiner) : "a tag";
	const slides = change.slideIds.length > 0 ? `, ${slidesText(change.slideIds.length)}` : "";
	return `${change.userName} ${did} ${tags}${slides}`;
}

// The picks with this one in or out.
function toggledId(ids: string[], id: string): string[] {
	return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}

export {
	MAX_SLIDES_AT_ONCE,
	SlideTagError,
	changeLine,
	existingTag,
	filterTagsAfter,
	missingSlides,
	showingAsSent,
	slideTagApi,
	slidesIn,
	slidesText,
	tagsBySlide,
	tagsOnSlides,
	tidyTag,
	toggledId,
};
export type { SlideTagApi, SlideTagChange, TagView };
