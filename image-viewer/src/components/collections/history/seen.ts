// What a preview was worked out from, sent back with going back so the store can
// tell if it's changed since. The newest entry isn't enough by itself: an open
// form's autosaves all go into one that's already there.
interface Seen {
	latest: number | null;
	seen: string;
}

function seenQuery({ latest, seen }: Seen): string {
	return new URLSearchParams({ ...(latest === null ? {} : { latest: String(latest) }), seen }).toString();
}

export { seenQuery };
export type { Seen };
