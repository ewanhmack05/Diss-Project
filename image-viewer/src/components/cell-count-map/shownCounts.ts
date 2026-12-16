import type { CellCount } from "../../interfaces/CellCount";
import { countOnSlice } from "../depth/markers";
import { NO_GROUP } from "../saved/filters";

type Shown = Pick<CellCount, "id" | "groupId" | "dots" | "slice">;

// Which shown group a count's in - its group, or NO_GROUP.
function groupKey(count: Pick<CellCount, "groupId">): string {
	return count.groupId ?? NO_GROUP;
}

// The counts in shown groups to draw on the map right now. The viewed count
// has its own layer, and one without its dots yet waits for them.
function countsToDraw<T extends Shown>(cellCounts: readonly T[], shown: ReadonlySet<string>, viewedId: string | null, slice: number, volume: boolean): T[] {
	if (shown.size === 0) return [];
	return cellCounts.filter((c) => c.id !== viewedId && c.dots !== null && shown.has(groupKey(c)) && countOnSlice(c, slice, volume));
}

// Counts in shown groups still without their dots, leaving out any whose
// fetch already failed so they aren't asked for over and over.
function countsWantingDots<T extends Shown>(cellCounts: readonly T[], shown: ReadonlySet<string>, failed: ReadonlySet<string>): T[] {
	if (shown.size === 0) return [];
	return cellCounts.filter((c) => c.dots === null && shown.has(groupKey(c)) && !failed.has(c.id));
}

// What a drawn count was drawn from - the same three again means nothing to redraw.
interface DrawnFrom {
	dots: string | null;
	dotSize: number;
	regionOfInterest: CellCount["regionOfInterest"];
}

// Counts to take off the map and counts to put on, against what's on it now.
// One whose dots, dot size or box changed is in both. A label edit changes
// nothing here, so 60k dots aren't rebuilt on every keystroke.
function mapChanges<T extends DrawnFrom & { id: string }>(drawn: ReadonlyMap<string, DrawnFrom>, next: readonly T[]): { gone: string[]; added: T[] } {
	const nextById = new Map(next.map((c) => [c.id, c]));
	const same = (was: DrawnFrom, now: DrawnFrom) => was.dots === now.dots && was.dotSize === now.dotSize && was.regionOfInterest === now.regionOfInterest;
	const gone = [...drawn].filter(([id, was]) => !nextById.has(id) || !same(was, nextById.get(id)!)).map(([id]) => id);
	const added = next.filter((c) => !drawn.has(c.id) || !same(drawn.get(c.id)!, c));
	return { gone, added };
}

// Runs at most `limit` tasks at once, the rest in order as earlier ones finish.
function limitTo(limit: number): (task: () => Promise<unknown>) => void {
	let running = 0;
	const waiting: (() => Promise<unknown>)[] = [];
	const next = () => {
		while (running < limit && waiting.length > 0) {
			const task = waiting.shift()!;
			running++;
			task()
				.catch(() => {})
				.finally(() => {
					running--;
					next();
				});
		}
	};
	return (task) => {
		waiting.push(task);
		next();
	};
}

export { groupKey, countsToDraw, countsWantingDots, mapChanges, limitTo };
export type { DrawnFrom };
