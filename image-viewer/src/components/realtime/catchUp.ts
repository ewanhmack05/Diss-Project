import type { AnnotationOp } from "./realtime";

// How long after someone's last change it might still not have been saved, or
// put back for everyone, when they go.
const UNSURE_FOR_MS = 60_000;
// For whatever they sent last to reach annotation-store.
const WAIT_MS = 3000;
// On top, so a whole room doesn't load everything at the same moment.
const SPREAD_MS = 5000;

// Works out when what's on screen may not be what's stored: after being
// disconnected, or when someone goes just after changing something. Changes
// are sent before they're saved, so theirs may never have been.
class CatchUp {
	private readonly run: () => void;
	private readonly lastOpAt = new Map<string, number>();
	private timer: ReturnType<typeof setTimeout> | undefined;

	constructor(run: () => void) {
		this.run = run;
	}

	heard(connectionId: string): void {
		this.lastOpAt.set(connectionId, Date.now());
	}

	left(connectionId: string): void {
		const at = this.lastOpAt.get(connectionId);
		this.lastOpAt.delete(connectionId);
		if (at !== undefined && Date.now() - at < UNSURE_FOR_MS) this.soon();
	}

	soon(): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(this.run, WAIT_MS + Math.random() * SPREAD_MS);
	}

	stop(): void {
		clearTimeout(this.timer);
	}
}

// How long a change's number can be missing before it's taken as lost. Yours
// comes back in the answer to sending it, so it can be behind other people's.
const GAP_MS = 5000;

const keyOf = (op: AnnotationOp) => `${op.entity}:${op.id}`;

// Watches the numbers the hub puts on changes. One that never comes was missed,
// and two to the same thing can come the wrong way round: the hub numbers them
// one at a time but sends them out side by side.
class OpOrder {
	private readonly missed: () => void;
	// Every number up to here has come.
	private seen = 0;
	private readonly ahead = new Set<number>();
	private readonly theirs = new Map<string, number>();
	private readonly yours = new Map<string, number>();
	private timer: ReturnType<typeof setTimeout> | undefined;

	constructor(missed: () => void) {
		this.missed = missed;
	}

	// On joining - the number the room was at.
	start(seq: number): void {
		this.stop();
		this.seen = seq;
		this.ahead.clear();
		this.theirs.clear();
		this.yours.clear();
	}

	// Whether someone else's change is to be shown. Not when a later one to the
	// same thing already is, though what's stored could be either.
	heard(seq: number, op: AnnotationOp): boolean {
		this.got(seq);
		if (op.entity === "collection") return true;
		const key = keyOf(op);
		if (seq < Math.max(this.theirs.get(key) ?? 0, this.yours.get(key) ?? 0)) {
			this.missed();
			return false;
		}
		this.theirs.set(key, seq);
		return true;
	}

	// Call as yours is sent, then what it answers with the number it got.
	sending(op: AnnotationOp): (seq: number) => void {
		const key = keyOf(op);
		const before = this.theirs.get(key);
		return (seq) => {
			this.got(seq);
			this.yours.set(key, Math.max(seq, this.yours.get(key) ?? 0));
			// Theirs came while it was on its way, so it went over yours here. Yours
			// went over theirs for everyone else.
			const now = this.theirs.get(key);
			if (now !== undefined && now !== before && now < seq) this.missed();
		};
	}

	stop(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
	}

	private got(seq: number): void {
		if (seq > this.seen) this.ahead.add(seq);
		while (this.ahead.delete(this.seen + 1)) this.seen++;
		if (this.ahead.size === 0) this.stop();
		else this.timer ??= setTimeout(() => this.giveUp(), GAP_MS);
	}

	private giveUp(): void {
		this.timer = undefined;
		this.seen = Math.max(...this.ahead);
		this.ahead.clear();
		this.missed();
	}
}

// Sent once you're back, if you changed something while you were disconnected.
// Nobody was told, so they catch up instead.
function missedOp(collectionId: string): AnnotationOp {
	return { kind: "update", entity: "collection", id: collectionId, data: { missed: true } };
}

function isMissedOp(op: AnnotationOp): boolean {
	return op.entity === "collection" && !!op.data && typeof op.data === "object" && "missed" in op.data;
}

export { CatchUp, OpOrder, missedOp, isMissedOp, GAP_MS, UNSURE_FOR_MS, WAIT_MS, SPREAD_MS };
