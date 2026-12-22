import { describe, expect, it } from "vitest";
import { mergeLoad } from "../annotation/freshLoad";
import { keepSame, notStored, quietLoad } from "./quietLoad";

interface Row {
	id: string;
	colour: string;
}
const row = (id: string, colour = "red"): Row => ({ id, colour });

type During = (change: (rows: Row[]) => void, save: (rows: Row[]) => void) => void;

// A list on screen and one in the store. during[n] happens in the nth wait.
async function run(screen: Row[], store: Row[], during: During[] = [], settled = () => true) {
	let shown = screen;
	let saved = store;
	let waits = 0;
	const got = await quietLoad({
		now: () => shown,
		settled,
		load: async () => structuredClone(saved),
		wanted: () => true,
		wait: async () => during[waits++]?.((rows) => (shown = rows), (rows) => (saved = rows)),
	});
	if (!got) throw new Error("not loaded");
	return { shown: mergeLoad(got.loaded, got.started, shown), gone: notStored(got.loaded, got.started, shown), waits };
}

describe("quietLoad", () => {
	it("takes off one that was never saved, and puts back one never deleted", async () => {
		const { shown, gone } = await run([row("a"), row("ghost")], [row("a"), row("b")]);
		expect(shown).toEqual([row("a"), row("b")]);
		expect(gone).toEqual(["ghost"]);
	});

	it("keeps one drawn just before it's asked for and not saved yet", async () => {
		const a = row("a");
		const { shown, gone } = await run([a], [a], [(change) => change([a, row("new")])]);
		expect(shown).toEqual([a, row("new")]);
		expect(gone).toEqual([]);
	});

	it("doesn't bring back one deleted just before, or undo a new colour", async () => {
		const [a, b] = [row("a"), row("b")];
		const { shown, gone } = await run([a, b], [a, b], [(change) => change([{ ...a, colour: "blue" }])]);
		expect(shown).toEqual([row("a", "blue")]);
		expect(gone).toEqual([]);
	});

	it("waits for your own saves first", async () => {
		let saving = true;
		const mine = row("mine");
		const saved: During = (_, save) => {
			save([mine]);
			saving = false;
		};
		const { shown, waits } = await run([mine], [], [() => {}, saved], () => !saving);
		expect(shown).toEqual([mine]);
		expect(waits).toBe(3);
	});

	it("gives up when it's not wanted any more", async () => {
		let asked = false;
		const load = async () => ((asked = true), []);
		expect(await quietLoad({ now: () => [], settled: () => false, load, wanted: () => false, wait: async () => {} })).toBeNull();
		expect(asked).toBe(false);
	});
});

describe("keepSame", () => {
	it("keeps the very same row unless something's different", () => {
		const [a, b] = [row("a"), row("b")];
		const kept = keepSame([row("a"), row("b", "blue"), row("c")], [a, b]);
		expect(kept[0]).toBe(a);
		expect(kept.slice(1)).toEqual([row("b", "blue"), row("c")]);
	});
});
