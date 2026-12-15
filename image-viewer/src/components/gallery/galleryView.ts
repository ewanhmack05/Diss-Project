// Cards or filmstrip - your own setting, from the user panel. Kept in
// annotation-store when signed in, with a copy in this browser that shows
// straight away and covers the store being down. See GalleryViewContext.

type GalleryView = "cards" | "filmstrip";

const GALLERY_VIEW_PREFERENCE = "galleryView";
const DEFAULT_GALLERY_VIEW: GalleryView = "cards";

// The browser's copy. unsynced is a change the store hasn't got yet, so it
// goes again next time rather than the store's older answer winning.
interface SavedView {
	view: GalleryView;
	unsynced: boolean;
}

function asGalleryView(value: unknown): GalleryView | null {
	return value === "cards" || value === "filmstrip" ? value : null;
}

function viewKey(userId: string): string {
	return `${GALLERY_VIEW_PREFERENCE}:${userId}`;
}

function readSavedView(storage: Storage | undefined, userId: string): SavedView | null {
	try {
		const parsed = JSON.parse(storage?.getItem(viewKey(userId)) ?? "null") as Partial<SavedView> | null;
		const view = asGalleryView(parsed?.view);
		return view ? { view, unsynced: parsed?.unsynced === true } : null;
	} catch {
		return null;
	}
}

// Storage can be full or turned off - the setting still works for this page.
function writeSavedView(storage: Storage | undefined, userId: string, saved: SavedView): void {
	try {
		storage?.setItem(viewKey(userId), JSON.stringify(saved));
	} catch {
		// Nothing to do.
	}
}

// What to do with the store's answer: take it, send this browser's instead,
// or leave the default.
function afterLoad(stored: unknown, local: SavedView | null): { view: GalleryView; action: "take" | "push" | "keep" } {
	if (local?.unsynced) return { view: local.view, action: "push" };
	const fromStore = asGalleryView(stored);
	if (fromStore) return { view: fromStore, action: "take" };
	if (local) return { view: local.view, action: "push" };
	return { view: DEFAULT_GALLERY_VIEW, action: "keep" };
}

export { DEFAULT_GALLERY_VIEW, GALLERY_VIEW_PREFERENCE, afterLoad, asGalleryView, readSavedView, viewKey, writeSavedView };
export type { GalleryView, SavedView };
