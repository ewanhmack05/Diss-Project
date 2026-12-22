// A setting that's one of a few words (the gallery's Cards or Filmstrip, say).
// Kept in annotation-store when signed in (see preferences.ts), with a copy in
// this browser that shows straight away and covers the store being down. See
// context/ChoicePreference.tsx.

interface ChoiceSpec<T extends string> {
	// The store's key - it has to be one annotation-store knows.
	key: string;
	choices: readonly T[];
	fallback: T;
}

// The browser's copy. unsynced is a change the store hasn't got yet, so it
// goes again next time rather than the store's older answer winning.
interface SavedChoice<T extends string> {
	value: T;
	unsynced: boolean;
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

function asChoice<T extends string>(spec: ChoiceSpec<T>, value: unknown): T | null {
	return spec.choices.includes(value as T) ? (value as T) : null;
}

function choiceKey(spec: ChoiceSpec<string>, userId: string): string {
	return `${spec.key}:${userId}`;
}

function readSavedChoice<T extends string>(spec: ChoiceSpec<T>, storage: Storage | undefined, userId: string): SavedChoice<T> | null {
	try {
		const parsed = JSON.parse(storage?.getItem(choiceKey(spec, userId)) ?? "null") as { value?: unknown; view?: unknown; unsynced?: unknown } | null;
		// view is what the gallery's copy was called before there was more than one.
		const value = asChoice(spec, parsed?.value ?? parsed?.view);
		return value ? { value, unsynced: parsed?.unsynced === true } : null;
	} catch {
		return null;
	}
}

// Storage can be full or turned off - the setting still works for this page.
function writeSavedChoice<T extends string>(spec: ChoiceSpec<T>, storage: Storage | undefined, userId: string, saved: SavedChoice<T>): void {
	try {
		storage?.setItem(choiceKey(spec, userId), JSON.stringify(saved));
	} catch {
		// Nothing to do.
	}
}

// What to do with the store's answer: take it, send this browser's instead,
// or leave the fallback.
function afterLoad<T extends string>(
	spec: ChoiceSpec<T>,
	stored: unknown,
	local: SavedChoice<T> | null,
): { value: T; action: "take" | "push" | "keep" } {
	if (local?.unsynced) return { value: local.value, action: "push" };
	const fromStore = asChoice(spec, stored);
	if (fromStore) return { value: fromStore, action: "take" };
	if (local) return { value: local.value, action: "push" };
	return { value: spec.fallback, action: "keep" };
}

export { afterLoad, asChoice, browserStorage, choiceKey, readSavedChoice, writeSavedChoice };
export type { ChoiceSpec, SavedChoice };
