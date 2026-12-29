import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuthContext } from "./AuthContext";
import { useCollectionContext } from "./CollectionContext";
import { useImageViewerContext } from "./ImageViewerContext";
import { useSliceContext } from "./SliceContext";
import { EVERYONE, type MemberArea } from "../components/viewed-areas/review";
import { SYNC_EVERY_MS } from "../components/viewed-areas/savedAreas";
import { VIEWED_RULE } from "../components/viewed-areas/viewedMask";

// Which cells of a slide are tissue - see components/viewed-areas/tissue.ts.
interface SlideTissue {
	slideId: string;
	slice: number;
	cells: Uint8Array;
}

interface ReviewContextValue {
	// You host this session and it was started so you can see what everyone's viewed.
	canReview: boolean;
	// On the slice that shows. Null until they've loaded. Someone who's viewed
	// nothing isn't in it.
	areas: MemberArea[] | null;
	failed: boolean;
	// Whose is showing on the slide - a user id, EVERYONE or null.
	picked: string | null;
	pick: (who: string | null) => void;
	// Keeps the areas up to date until the function it gives back is called.
	watch: () => () => void;
	watching: boolean;
	// Found by ViewedAreas, which has the slide's details. Null for a slide it
	// can't tell on, or not yet.
	tissue: Uint8Array | null;
	setTissue: (tissue: SlideTissue) => void;
}

const ReviewContext = createContext<ReviewContextValue | null>(null);

interface Loaded {
	// The session they're from - another one's are never shown.
	id: string;
	text: string;
	areas: MemberArea[];
}

function ReviewContextProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
	const { session } = useCollectionContext();
	const { source } = useImageViewerContext();
	const { shownSlice } = useSliceContext();
	const { authFetch } = useAuthContext();
	const canReview = !!session?.hostSeesViewed && session.myRole === "owner" && session.slideId === source.slideId;
	const id = canReview ? session.collectionId : null;

	const [loaded, setLoaded] = useState<Loaded | null>(null);
	const [failed, setFailed] = useState(false);
	const [choice, setChoice] = useState<{ id: string; who: string } | null>(null);
	const [watchers, setWatchers] = useState(0);
	const [tissue, setTissue] = useState<SlideTissue | null>(null);

	// Someone taken out of the session takes theirs with them.
	const picked = choice && choice.id === id && (choice.who === EVERYONE || session?.members.some((m) => m.userId === choice.who)) ? choice.who : null;
	const watching = !!id && (watchers > 0 || picked !== null);

	// shortcut: everyone's areas come whole each time, fine for tens of people - ask for only what's changed if sessions get to hundreds.
	useEffect(() => {
		if (!watching || !id) return;
		let stopped = false;
		let busy = false;
		const load = async () => {
			if (busy || document.hidden) return;
			busy = true;
			try {
				const response = await authFetch(`${baseUrl}/collections/${id}/viewedareas?rule=${encodeURIComponent(VIEWED_RULE)}`);
				if (!response.ok) throw new Error(String(response.status));
				const text = await response.text();
				if (stopped) return;
				// The same again isn't a change, so nothing's redrawn.
				setLoaded((current) => (current?.id === id && current.text === text ? current : { id, text, areas: JSON.parse(text) as MemberArea[] }));
				setFailed(false);
			} catch {
				if (!stopped) setFailed(true);
			} finally {
				busy = false;
			}
		};
		void load();
		const timer = setInterval(load, SYNC_EVERY_MS);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, [watching, id, baseUrl, authFetch]);

	const pick = useCallback((who: string | null) => setChoice(who && id ? { id, who } : null), [id]);
	const watch = useCallback(() => {
		setWatchers((n) => n + 1);
		return () => setWatchers((n) => n - 1);
	}, []);

	const areas = useMemo(() => (loaded && loaded.id === id ? loaded.areas.filter((area) => area.slice === shownSlice) : null), [loaded, id, shownSlice]);
	const value = useMemo(
		() => ({
			canReview,
			areas,
			failed,
			picked,
			pick,
			watch,
			watching,
			tissue: tissue?.slideId === source.slideId && tissue.slice === shownSlice ? tissue.cells : null,
			setTissue,
		}),
		[canReview, areas, failed, picked, pick, watch, watching, tissue, source.slideId, shownSlice],
	);
	return <ReviewContext.Provider value={value}>{children}</ReviewContext.Provider>;
}

function useReviewContext(): ReviewContextValue {
	const context = useContext(ReviewContext);
	if (!context) {
		throw new Error("useReviewContext must be used within a ReviewContextProvider");
	}
	return context;
}

export { ReviewContextProvider, useReviewContext };
