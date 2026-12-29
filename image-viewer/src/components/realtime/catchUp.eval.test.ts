import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpOrder } from "./catchUp";
import type { AnnotationOp } from "./realtime";

// Two people changing one colour in a tight loop, over connections that take a
// different time for every message. Whoever the hub numbered last is what everyone
// has to end up looking at, or be loading again to find out.

const ROUNDS = 2000;
const CHANGES = 6;

// The same rounds every run.
function random(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface Round {
	// What the person was left looking at, and whether they'd been told to load again.
	shown: number;
	caughtUp: boolean;
}

function play(next: () => number, inOrder: boolean): Round {
	let caughtUp = false;
	let shown = 0;
	const order = new OpOrder(() => (caughtUp = true));
	order.start(0);
	const op = (seq: number): AnnotationOp => ({ kind: "update", entity: "annotation", id: "a", data: { colour: seq } });

	const events: { at: number; run: () => void }[] = [];
	for (let seq = 1; seq <= CHANGES; seq++) {
		// The hub has it at seq. Yours left before that, and either gets to you after.
		const arrives = seq + next() * 4;
		if (next() < 0.5) {
			let answered: (seq: number) => void = () => {};
			events.push({
				at: seq - next() * 0.9,
				run: () => {
					answered = order.sending(op(seq));
					shown = seq;
				},
			});
			events.push({ at: arrives, run: () => answered(seq) });
		} else {
			events.push({
				at: arrives,
				run: () => {
					if (order.heard(seq, op(seq)) || !inOrder) shown = seq;
				},
			});
		}
	}
	events.sort((a, b) => a.at - b.at).forEach(({ run }) => run());
	vi.runAllTimers();
	return { shown, caughtUp };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

it("never leaves anyone on an old colour without loading again", () => {
	const next = random(1);
	const rounds = Array.from({ length: ROUNDS }, () => play(next, true));
	expect(rounds.filter(({ shown, caughtUp }) => shown !== CHANGES && !caughtUp)).toEqual([]);
});

it("is a race that shows the old colour often enough to matter without it", () => {
	const next = random(1);
	const wrong = Array.from({ length: ROUNDS }, () => play(next, false)).filter(({ shown }) => shown !== CHANGES).length;
	expect(wrong / ROUNDS).toBeGreaterThan(0.1);
});
