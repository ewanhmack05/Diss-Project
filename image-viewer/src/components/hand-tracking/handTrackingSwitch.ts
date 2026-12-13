import { useSyncExternalStore } from "react";

// On or off, shared by the toolbar button and the map. Off on every page load.
let on = false;
const listeners = new Set<() => void>();

function setHandTracking(value: boolean) {
	if (value === on) return;
	on = value;
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function useHandTracking(): boolean {
	return useSyncExternalStore(subscribe, () => on);
}

export { setHandTracking, useHandTracking };
