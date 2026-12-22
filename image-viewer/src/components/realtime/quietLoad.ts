import { changedSince } from "../annotation/freshLoad";

interface QuietLoadOptions<T> {
	// What's on screen now.
	now: () => T[];
	// False while it's still loading, or one of your own saves is on its way.
	settled: () => boolean;
	load: () => Promise<T[]>;
	// False once it's not wanted any more.
	wanted: () => boolean;
	wait?: (ms: number) => Promise<void>;
}

const SETTLE_MS = 2000;

// Loads a list again while people carry on changing it. started is the list
// from a little before it was asked for: a change goes on screen before it's
// saved, so one made just before could be missing from what comes back.
// Anything different from started is left alone, the same as in mergeLoad.
// shortcut: someone else's save that takes longer than SETTLE_MS, like a delete
// of thousands, can show as it was until the next load - have them say when
// it's saved if that's ever seen.
async function quietLoad<T extends { id: string }>({
	now,
	settled,
	load,
	wanted,
	wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: QuietLoadOptions<T>): Promise<{ loaded: T[]; started: T[] } | null> {
	while (wanted() && !settled()) await wait(SETTLE_MS);
	const started = now();
	await wait(SETTLE_MS);
	if (!wanted()) return null;
	const loaded = await load();
	return wanted() ? { loaded: keepSame(loaded, started), started } : null;
}

// The rows already here where nothing's different, so the map doesn't draw
// 20,000 of them again.
function keepSame<T extends { id: string }>(loaded: T[], started: T[]): T[] {
	const was = new Map(started.map((row) => [row.id, row]));
	return loaded.map((row) => {
		const old = was.get(row.id);
		return old && JSON.stringify(old) === JSON.stringify(row) ? old : row;
	});
}

// Ids that aren't stored - deleted without us hearing, or never saved.
function notStored<T extends { id: string }>(loaded: T[], started: T[], now: T[]): string[] {
	const stored = new Set(loaded.map((row) => row.id));
	const changed = changedSince(started, now);
	return started.map((row) => row.id).filter((id) => !stored.has(id) && !changed.has(id));
}

export { quietLoad, keepSame, notStored };
