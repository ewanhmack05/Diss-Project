import type { AuthFetch } from "../../preferences";
import { applyRuns, runsOf, VIEWED_RULE, type ViewedMask } from "./viewedMask";

// Keeps a slide's viewed areas in annotation-store - GET/POST /viewedareas.
// The store only ever adds, so this sends just what's new, and it's fine to
// send before the earlier ones have loaded or to send something twice.

const SYNC_EVERY_MS = 5000;

interface SavedAreas {
	// Loads what's saved the first time, then saves whatever's new. Tries again
	// next time if either fails.
	sync: () => Promise<void>;
	// Saves what's new as the page or slide goes.
	flush: () => void;
}

interface SavedAreasOptions {
	authFetch: AuthFetch;
	baseUrl: string;
	slideId: string;
	// Which slice of a z-stack, 0 on a flat slide.
	slice: number;
	mask: ViewedMask;
	// The mask has more in it, from last time.
	onLoaded: () => void;
	// Once each time it stops working, not on every try.
	onError: () => void;
}

function savedAreas({ authFetch, baseUrl, slideId, slice, mask, onLoaded, onError }: SavedAreasOptions): SavedAreas {
	const { columns, rows } = mask;
	const saved = new Uint8Array(mask.seen.length);
	let loaded = false;
	let busy = false;
	let failing = false;

	const load = async () => {
		const response = await authFetch(`${baseUrl}/viewedareas?slideId=${encodeURIComponent(slideId)}&rule=${encodeURIComponent(VIEWED_RULE)}&slice=${slice}`);
		if (!response.ok) throw new Error(String(response.status));
		const before = (await response.json()) as { columns: number; rows: number; runs: number[] };
		loaded = true;
		if (before.columns !== columns || before.rows !== rows) return;
		applyRuns(saved, before.runs);
		applyRuns(mask.seen, before.runs);
		onLoaded();
	};

	const save = async (keepalive: boolean) => {
		const runs = runsOf(mask.seen, saved);
		if (runs.length === 0) return;
		const response = await authFetch(`${baseUrl}/viewedareas`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ slideId, rule: VIEWED_RULE, columns, rows, runs, slice }),
			keepalive,
		});
		if (!response.ok) throw new Error(String(response.status));
		applyRuns(saved, runs);
	};

	return {
		sync: async () => {
			if (busy) return;
			busy = true;
			try {
				if (!loaded) await load();
				await save(false);
				failing = false;
			} catch {
				if (!failing) onError();
				failing = true;
			} finally {
				busy = false;
			}
		},
		flush: () => {
			// Nothing left to tell - what didn't go is still new if the slide's opened again.
			save(true).catch(() => {});
		},
	};
}

export { savedAreas, SYNC_EVERY_MS };
export type { SavedAreas };
