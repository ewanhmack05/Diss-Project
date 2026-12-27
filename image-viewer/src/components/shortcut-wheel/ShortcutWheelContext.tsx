import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useEmitEvent } from "../../context/EventContext";
import { clearPreference, createSaver, loadPreference, savePreference } from "../../preferences";
import {
	DEFAULT_SLOTS,
	WHEEL_PREFERENCE,
	afterLoad,
	isUnsynced,
	loadSlots,
	markUnsynced,
	readSaved,
	saveSlots,
	slotIds,
	swapSlots,
	type WheelShortcut,
	type WheelSlots,
} from "./wheelConfig";

interface ShortcutWheelContextValue {
	slots: WheelSlots;
	setSlot: (slot: number, shortcut: WheelShortcut | null) => void;
	// Both in one change, so it's one save.
	swapWith: (slot: number, other: number) => void;
	resetSlots: () => void;
}

const ShortcutWheelContext = createContext<ShortcutWheelContextValue | null>(null);

// A guest's goes in the tab only - their id is new each time, so a copy kept
// for good would never be read again.
function browserStorage(guest: boolean): Storage | undefined {
	try {
		return guest ? sessionStorage : localStorage;
	} catch {
		return undefined;
	}
}

interface Wheel {
	userId: string;
	slots: WheelSlots;
	// What the last change was, for the effect that saves it. Each change is a
	// new object, so the same change twice still saves.
	change: { kind: "set" | "reset" } | null;
}

// Your own wheel, kept in annotation-store as a preference so it follows you
// to any browser - see docs/shortcut-wheel.md. The browser's copy shows
// straight away and covers the store being down; a guest only has that.
function ShortcutWheelContextProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
	const { user, authFetch } = useAuthContext();
	const emit = useEmitEvent();
	const guest = !!user.guest;
	const storage = browserStorage(guest);
	const [wheel, setWheel] = useState<Wheel>(() => ({ userId: user.id, slots: loadSlots(storage, user.id), change: null }));
	if (wheel.userId !== user.id) setWheel({ userId: user.id, slots: loadSlots(storage, user.id), change: null });

	// Changed here since the store was asked - its answer is older, so it's dropped.
	const edited = useRef(false);
	const saver = useRef<ReturnType<typeof createSaver<WheelSlots | null>> | null>(null);
	// The latest of these for the saver, which outlives a render.
	const latest = useRef({ userId: user.id, authFetch, emit, storage });
	useEffect(() => {
		latest.current = { userId: user.id, authFetch, emit, storage };
	});

	// Sending to the store. null is back to the defaults. Until it's landed the
	// browser's copy is marked unsynced, so a reload sends it again.
	useEffect(() => {
		if (guest) return;
		const userId = user.id;
		const send = (slots: WheelSlots | null, keepalive: boolean) => {
			const { userId: signedIn, authFetch: fetchNow, emit: emitNow, storage: storeNow } = latest.current;
			// Someone else is signed in now - never send it as them. It's still
			// marked unsynced, so it goes next time this person signs in.
			if (signedIn !== userId) return;
			const sent = slots ? savePreference(fetchNow, baseUrl, WHEEL_PREFERENCE, slotIds(slots), keepalive) : clearPreference(fetchNow, baseUrl, WHEEL_PREFERENCE, keepalive);
			sent
				.then(() => {
					if (!saver.current?.isPending()) markUnsynced(storeNow, userId, false);
				})
				.catch(() => {
					markUnsynced(storeNow, userId, true);
					emitNow("preferences:save-error", { key: WHEEL_PREFERENCE });
				});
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
		loadPreference(authFetch, baseUrl, WHEEL_PREFERENCE)
			.then((stored) => {
				if (cancelled || edited.current) return;
				const { storage: storeNow } = latest.current;
				const { slots, action } = afterLoad(stored, readSaved(storeNow, userId), isUnsynced(storeNow, userId));
				if (action === "take") {
					saveSlots(storeNow, userId, stored === null ? null : slots);
					setWheel({ userId, slots, change: null });
				} else if (action === "push") {
					markUnsynced(storeNow, userId, true);
					saver.current?.schedule(slots);
					saver.current?.flush();
				} else if (action === "clear") {
					saver.current?.schedule(null);
					saver.current?.flush();
				}
			})
			.catch(() => {
				if (!cancelled) emit("preferences:load-error", { key: WHEEL_PREFERENCE });
			});
		return () => {
			cancelled = true;
		};
		// authFetch and emit change identity on re-render; asking again for those would repeat the load.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [guest, user.id, baseUrl]);

	// Each change: into this browser at once, then to the store a moment later.
	useEffect(() => {
		if (!wheel.change) return;
		const slots = wheel.change.kind === "set" ? wheel.slots : null;
		saveSlots(storage, wheel.userId, slots);
		if (guest) return;
		markUnsynced(storage, wheel.userId, true);
		saver.current?.schedule(slots);
		if (!slots) saver.current?.flush();
	}, [wheel, storage, guest]);

	const setSlot = useCallback((slot: number, shortcut: WheelShortcut | null) => {
		edited.current = true;
		setWheel((current) => ({ ...current, slots: current.slots.map((existing, i) => (i === slot ? shortcut : existing)), change: { kind: "set" } }));
	}, []);
	const swapWith = useCallback((slot: number, other: number) => {
		edited.current = true;
		setWheel((current) => ({ ...current, slots: swapSlots(current.slots, slot, other), change: { kind: "set" } }));
	}, []);
	const resetSlots = useCallback(() => {
		edited.current = true;
		setWheel((current) => ({ ...current, slots: [...DEFAULT_SLOTS], change: { kind: "reset" } }));
	}, []);
	return <ShortcutWheelContext.Provider value={{ slots: wheel.slots, setSlot, swapWith, resetSlots }}>{children}</ShortcutWheelContext.Provider>;
}

function useShortcutWheelContext(): ShortcutWheelContextValue {
	const context = useContext(ShortcutWheelContext);
	if (!context) {
		throw new Error("useShortcutWheelContext must be used within a ShortcutWheelContextProvider");
	}
	return context;
}

export { ShortcutWheelContextProvider, useShortcutWheelContext };
