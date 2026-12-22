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

// Sent once you're back, if you changed something while you were disconnected.
// Nobody was told, so they catch up instead.
function missedOp(collectionId: string): AnnotationOp {
	return { kind: "update", entity: "collection", id: collectionId, data: { missed: true } };
}

function isMissedOp(op: AnnotationOp): boolean {
	return op.entity === "collection" && !!op.data && typeof op.data === "object" && "missed" in op.data;
}

export { CatchUp, missedOp, isMissedOp, UNSURE_FOR_MS, WAIT_MS, SPREAD_MS };
