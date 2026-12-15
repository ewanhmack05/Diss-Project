import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthContext } from "./AuthContext";
import { useEmitEvent } from "./EventContext";
import { createSaver, loadPreference, savePreference } from "../preferences";
import {
	DEFAULT_GALLERY_VIEW,
	GALLERY_VIEW_PREFERENCE,
	afterLoad,
	readSavedView,
	writeSavedView,
	type GalleryView,
} from "../components/gallery/galleryView";

interface GalleryViewContextValue {
	view: GalleryView;
	setView: (view: GalleryView) => void;
}

const GalleryViewContext = createContext<GalleryViewContextValue | null>(null);

// A guest's goes in the tab only - their id is new each time, so a copy kept
// for good would never be read again.
function browserStorage(guest: boolean): Storage | undefined {
	try {
		return guest ? sessionStorage : localStorage;
	} catch {
		return undefined;
	}
}

// Cards or filmstrip in the gallery, set in the user panel. Saved to
// annotation-store like the shortcut wheel, so it follows you to any browser.
function GalleryViewContextProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
	const { user, authFetch } = useAuthContext();
	const emit = useEmitEvent();
	const guest = !!user.guest;
	const storage = browserStorage(guest);
	const [state, setState] = useState(() => ({ userId: user.id, view: readSavedView(storage, user.id)?.view ?? DEFAULT_GALLERY_VIEW }));
	if (state.userId !== user.id) setState({ userId: user.id, view: readSavedView(storage, user.id)?.view ?? DEFAULT_GALLERY_VIEW });

	// Changed here since the store was asked - its answer is older, so it's dropped.
	const edited = useRef(false);
	const saver = useRef<ReturnType<typeof createSaver<GalleryView>> | null>(null);
	// The latest of these for the saver, which outlives a render.
	const latest = useRef({ userId: user.id, authFetch, emit, storage, guest });
	useEffect(() => {
		latest.current = { userId: user.id, authFetch, emit, storage, guest };
	});

	useEffect(() => {
		if (guest) return;
		const userId = user.id;
		const send = (view: GalleryView, keepalive: boolean) => {
			const now = latest.current;
			// Someone else is signed in now - never send it as them. It's still
			// marked unsynced, so it goes next time this person signs in.
			if (now.userId !== userId) return;
			savePreference(now.authFetch, baseUrl, GALLERY_VIEW_PREFERENCE, view, keepalive)
				.then(() => {
					if (!saver.current?.isPending()) writeSavedView(now.storage, userId, { view, unsynced: false });
				})
				.catch(() => now.emit("preferences:save-error", { key: GALLERY_VIEW_PREFERENCE }));
		};
		const current = createSaver(send);
		saver.current = current;
		const onHide = () => current.flush(true);
		window.addEventListener("pagehide", onHide);
		return () => {
			window.removeEventListener("pagehide", onHide);
			current.flush(true);
			if (saver.current === current) saver.current = null;
		};
	}, [guest, user.id, baseUrl]);

	// What the store has, once per person signed in.
	useEffect(() => {
		edited.current = false;
		if (guest) return;
		const userId = user.id;
		let cancelled = false;
		loadPreference(authFetch, baseUrl, GALLERY_VIEW_PREFERENCE)
			.then((stored) => {
				if (cancelled || edited.current) return;
				const { storage: storeNow } = latest.current;
				const { view, action } = afterLoad(stored, readSavedView(storeNow, userId));
				if (action === "take") {
					writeSavedView(storeNow, userId, { view, unsynced: false });
					setState({ userId, view });
				} else if (action === "push") {
					saver.current?.schedule(view);
					saver.current?.flush();
				}
			})
			.catch(() => {
				if (!cancelled) emit("preferences:load-error", { key: GALLERY_VIEW_PREFERENCE });
			});
		return () => {
			cancelled = true;
		};
		// authFetch and emit change identity on re-render; asking again for those would repeat the load.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [guest, user.id, baseUrl]);

	// Into this browser at once, then to the store a moment later.
	const setView = useCallback((view: GalleryView) => {
		const { userId, storage: storeNow, guest: isGuest } = latest.current;
		edited.current = true;
		setState({ userId, view });
		writeSavedView(storeNow, userId, { view, unsynced: !isGuest });
		if (!isGuest) saver.current?.schedule(view);
	}, []);

	return <GalleryViewContext.Provider value={{ view: state.view, setView }}>{children}</GalleryViewContext.Provider>;
}

function useGalleryViewContext(): GalleryViewContextValue {
	const context = useContext(GalleryViewContext);
	if (!context) {
		throw new Error("useGalleryViewContext must be used within a GalleryViewContextProvider");
	}
	return context;
}

export { GalleryViewContextProvider, useGalleryViewContext };
