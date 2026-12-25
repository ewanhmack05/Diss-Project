import { createContext, useCallback, useContext, useEffect, useState, type FocusEvent, type ReactNode } from "react";
import { pickedBoxes } from "../components/realtime/realtime";
import { useAuthContext } from "./AuthContext";

interface ViewportsContextValue {
	// The user id of whoever's name the pointer is over, in the chips on the
	// map or the Realtime panel's People list. Their box shows and is picked
	// out, even if it's switched off.
	pointedAt: string | null;
	pointAt: (userId: string | null) => void;
	// Boxes you've switched on or off yourself, by user id. Anyone not in
	// here follows the default - see viewportShown.
	shown: Record<string, boolean>;
	setShown: (userId: string, on: boolean) => void;
	// Show all / Hide all in a large session's people list.
	setManyShown: (userIds: string[], on: boolean) => void;
}

const ViewportsContext = createContext<ViewportsContextValue | null>(null);

function loadPicks(key: string): Record<string, boolean> {
	try {
		return pickedBoxes(sessionStorage.getItem(key));
	} catch {
		return {};
	}
}

// Which of everyone else's viewport boxes you see. Yours alone - nobody else
// hears what you switch on or off. Its own context rather than part of
// RealtimeContext, so hovering a name doesn't re-render everything that
// uses that. Kept in this tab for a reload, like the collection you're in,
// and per person, so switching user doesn't carry them over.
function ViewportsContextProvider({ children }: { children: ReactNode }) {
	const { user } = useAuthContext();
	const key = `viewport-boxes:${user.id}`;
	const [pointedAt, pointAt] = useState<string | null>(null);
	const [picks, setPicks] = useState(() => ({ key, shown: loadPicks(key) }));
	if (picks.key !== key) setPicks({ key, shown: loadPicks(key) });
	const { shown } = picks;
	useEffect(() => {
		try {
			sessionStorage.setItem(picks.key, JSON.stringify(picks.shown));
		} catch {
			// Just not kept past a reload.
		}
	}, [picks]);
	const setShown = useCallback((userId: string, on: boolean) => setPicks((current) => ({ ...current, shown: { ...current.shown, [userId]: on } })), []);
	const setManyShown = useCallback(
		(userIds: string[], on: boolean) =>
			setPicks((current) => ({ ...current, shown: { ...current.shown, ...Object.fromEntries(userIds.map((id) => [id, on])) } })),
		[],
	);
	return <ViewportsContext.Provider value={{ pointedAt, pointAt, shown, setShown, setManyShown }}>{children}</ViewportsContext.Provider>;
}

function useViewportsContext(): ViewportsContextValue {
	const context = useContext(ViewportsContext);
	if (!context) {
		throw new Error("useViewportsContext must be used within a ViewportsContextProvider");
	}
	return context;
}

// Hover and keyboard focus on a name both point at that person. Not focus from
// the mouse, or closing a name's menu would leave them pointed at.
function pointerProps(userId: string, pointAt: (userId: string | null) => void) {
	return {
		onMouseEnter: () => pointAt(userId),
		onMouseLeave: () => pointAt(null),
		onFocus: (event: FocusEvent) => event.target.matches(":focus-visible") && pointAt(userId),
		onBlur: () => pointAt(null),
	};
}

export { ViewportsContextProvider, useViewportsContext, pointerProps };
