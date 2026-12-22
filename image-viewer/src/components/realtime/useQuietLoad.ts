import { useCallback, useEffect, useRef, type RefObject } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { quietLoad } from "./quietLoad";

interface QuietLoadedList<T> {
	url: string;
	collectionId: string | null;
	rowsRef: RefObject<T[]>;
	// The collection rowsRef is for, once it's loaded.
	loadedIdRef: RefObject<string | null>;
	onLoaded: (loaded: T[], started: T[]) => void;
}

// Loads a store's list again when it may have missed something (see
// catchUp.ts), without closing or resetting anything. Returns authFetch for
// the store's saves, so it knows when one's on its way. Says nothing if it
// fails - what's on screen stays, and the next one tries again.
function useQuietLoad<T extends { id: string }>({ url, collectionId, rowsRef, loadedIdRef, onLoaded }: QuietLoadedList<T>) {
	const { authFetch } = useAuthContext();
	const { onCatchUp } = useRealtimeContext();
	const savingRef = useRef(0);
	const onLoadedRef = useRef(onLoaded);
	useEffect(() => {
		onLoadedRef.current = onLoaded;
	});

	useEffect(() => {
		if (collectionId === null) return;
		let latest = 0;
		const unsubscribe = onCatchUp(() => {
			const mine = ++latest;
			quietLoad<T>({
				now: () => rowsRef.current,
				settled: () => savingRef.current === 0 && loadedIdRef.current === collectionId,
				wanted: () => latest === mine,
				load: async () => {
					const response = await authFetch(`${url}?collectionId=${encodeURIComponent(collectionId)}`);
					if (!response.ok) throw new Error(String(response.status));
					return (await response.json()) as T[];
				},
			})
				.then((got) => got && onLoadedRef.current(got.loaded, got.started))
				.catch(() => {});
		});
		return () => {
			latest = -1;
			unsubscribe();
		};
	}, [url, collectionId, authFetch, onCatchUp, rowsRef, loadedIdRef]);

	return useCallback<typeof authFetch>(
		(input, init) => {
			savingRef.current++;
			return authFetch(input, init).finally(() => {
				savingRef.current--;
			});
		},
		[authFetch],
	);
}

export { useQuietLoad };
