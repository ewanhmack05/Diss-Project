import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthContext } from "./AuthContext";
import { useEmitEvent } from "./EventContext";
import { createSaver, loadPreference, savePreference } from "../preferences";
import { afterLoad, readSavedChoice, writeSavedChoice, type ChoiceSpec } from "../choicePreference";
import { GALLERY_VIEW, type GalleryView } from "../components/gallery/galleryView";
import { MESSAGES_VIEW, type MessagesView } from "../components/messages/messagesView";
import { SMOOTH_EDGES, type SmoothEdges } from "../components/open-layers/smoothEdges";
import { THEME, type ThemeChoice } from "../components/theme/theme";

interface ChoiceContextValue<T extends string> {
	view: T;
	setView: (view: T) => void;
}

// A guest's goes in the tab only - their id is new each time, so a copy kept
// for good would never be read again.
function browserStorage(guest: boolean): Storage | undefined {
	try {
		return guest ? sessionStorage : localStorage;
	} catch {
		return undefined;
	}
}

// A setting from the user panel's Preferences that's one of a few words.
// Saved to annotation-store like the shortcut wheel, so it follows you to any
// browser.
function createChoicePreference<T extends string>(spec: ChoiceSpec<T>) {
	const ChoiceContext = createContext<ChoiceContextValue<T> | null>(null);

	function Provider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
		const { user, authFetch } = useAuthContext();
		const emit = useEmitEvent();
		const guest = !!user.guest;
		const storage = browserStorage(guest);
		const [state, setState] = useState(() => ({ userId: user.id, view: readSavedChoice(spec, storage, user.id)?.value ?? spec.fallback }));
		if (state.userId !== user.id) setState({ userId: user.id, view: readSavedChoice(spec, storage, user.id)?.value ?? spec.fallback });

		// Changed here since the store was asked - its answer is older, so it's dropped.
		const edited = useRef(false);
		const saver = useRef<ReturnType<typeof createSaver<T>> | null>(null);
		// The latest of these for the saver, which outlives a render.
		const latest = useRef({ userId: user.id, authFetch, emit, storage, guest });
		useEffect(() => {
			latest.current = { userId: user.id, authFetch, emit, storage, guest };
		});

		useEffect(() => {
			if (guest) return;
			const userId = user.id;
			const send = (view: T, keepalive: boolean) => {
				const now = latest.current;
				// Someone else is signed in now - never send it as them. It's still
				// marked unsynced, so it goes next time this person signs in.
				if (now.userId !== userId) return;
				savePreference(now.authFetch, baseUrl, spec.key, view, keepalive)
					.then(() => {
						if (!saver.current?.isPending()) writeSavedChoice(spec, now.storage, userId, { value: view, unsynced: false });
					})
					.catch(() => now.emit("preferences:save-error", { key: spec.key }));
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
			loadPreference(authFetch, baseUrl, spec.key)
				.then((stored) => {
					if (cancelled || edited.current) return;
					const { storage: storeNow } = latest.current;
					const { value: view, action } = afterLoad(spec, stored, readSavedChoice(spec, storeNow, userId));
					if (action === "take") {
						writeSavedChoice(spec, storeNow, userId, { value: view, unsynced: false });
						setState({ userId, view });
					} else if (action === "push") {
						saver.current?.schedule(view);
						saver.current?.flush();
					}
				})
				.catch(() => {
					if (!cancelled) emit("preferences:load-error", { key: spec.key });
				});
			return () => {
				cancelled = true;
			};
			// authFetch and emit change identity on re-render; asking again for those would repeat the load.
			// eslint-disable-next-line react-hooks/exhaustive-deps
		}, [guest, user.id, baseUrl]);

		// Into this browser at once, then to the store a moment later.
		const setView = useCallback((view: T) => {
			const { userId, storage: storeNow, guest: isGuest } = latest.current;
			edited.current = true;
			setState({ userId, view });
			writeSavedChoice(spec, storeNow, userId, { value: view, unsynced: !isGuest });
			if (!isGuest) saver.current?.schedule(view);
		}, []);

		return <ChoiceContext.Provider value={{ view: state.view, setView }}>{children}</ChoiceContext.Provider>;
	}

	function useChoice(): ChoiceContextValue<T> {
		const context = useContext(ChoiceContext);
		if (!context) throw new Error(`${spec.key} is used outside its provider`);
		return context;
	}

	return { Provider, useChoice };
}

const galleryView = createChoicePreference<GalleryView>(GALLERY_VIEW);
const messagesView = createChoicePreference<MessagesView>(MESSAGES_VIEW);
const theme = createChoicePreference<ThemeChoice>(THEME);
const smoothEdges = createChoicePreference<SmoothEdges>(SMOOTH_EDGES);

const GalleryViewContextProvider = galleryView.Provider;
const useGalleryViewContext = galleryView.useChoice;
const MessagesViewContextProvider = messagesView.Provider;
const useMessagesViewContext = messagesView.useChoice;
const ThemeContextProvider = theme.Provider;
const useThemeContext = theme.useChoice;
const SmoothEdgesContextProvider = smoothEdges.Provider;
const useSmoothEdgesContext = smoothEdges.useChoice;

export {
	GalleryViewContextProvider,
	MessagesViewContextProvider,
	SmoothEdgesContextProvider,
	ThemeContextProvider,
	useGalleryViewContext,
	useMessagesViewContext,
	useSmoothEdgesContext,
	useThemeContext,
};
