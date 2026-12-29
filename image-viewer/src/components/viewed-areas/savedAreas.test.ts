import { describe, expect, it, vi } from "vitest";
import { savedAreas } from "./savedAreas";
import { applyRuns, emptyMask, VIEWED_RULE } from "./viewedMask";

const NOTHING = { columns: 0, rows: 0, runs: [] };

// A store that answers a load with before, and every save with status.
function setup(before: object = NOTHING) {
	const mask = emptyMask(1000, 1000);
	const store = { up: true };
	const authFetch = vi.fn(async (_url: string, init?: RequestInit) => {
		if (!store.up) return new Response(null, { status: 503 });
		return init?.method === "POST" ? new Response(null, { status: 204 }) : new Response(JSON.stringify(before), { status: 200 });
	});
	const onLoaded = vi.fn();
	const onError = vi.fn();
	const areas = savedAreas({ authFetch, baseUrl: "/store", slideId: "a b", slice: 7, mask, onLoaded, onError });
	const posts = () => authFetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => ({ ...JSON.parse(String(init?.body)), keepalive: init?.keepalive }));
	return { mask, store, authFetch, onLoaded, onError, areas, posts };
}

describe("savedAreas", () => {
	it("carries on from what was saved, without sending it back", async () => {
		const { mask, authFetch, onLoaded, areas, posts } = setup({ columns: 1024, rows: 1024, runs: [5, 3] });
		await areas.sync();
		expect(authFetch.mock.calls[0][0]).toBe(`/store/viewedareas?slideId=a%20b&rule=${encodeURIComponent(VIEWED_RULE)}&slice=7`);
		expect([...mask.seen.slice(4, 9)]).toEqual([0, 1, 1, 1, 0]);
		expect(onLoaded).toHaveBeenCalledOnce();
		expect(posts()).toEqual([]);
	});

	it("only sends what's new, and loads just the once", async () => {
		const { mask, authFetch, areas, posts } = setup({ columns: 1024, rows: 1024, runs: [5, 3] });
		await areas.sync();
		applyRuns(mask.seen, [6, 4]);
		await areas.sync();
		applyRuns(mask.seen, [20, 1]);
		await areas.sync();
		await areas.sync();
		expect(posts()).toEqual([
			{ slideId: "a b", rule: VIEWED_RULE, columns: 1024, rows: 1024, runs: [8, 2], slice: 7, keepalive: false },
			{ slideId: "a b", rule: VIEWED_RULE, columns: 1024, rows: 1024, runs: [20, 1], slice: 7, keepalive: false },
		]);
		expect(authFetch).toHaveBeenCalledTimes(3);
	});

	it("keeps what was viewed before the load came back", async () => {
		const { mask, areas, posts } = setup({ columns: 1024, rows: 1024, runs: [5, 3] });
		applyRuns(mask.seen, [0, 1]);
		await areas.sync();
		expect([...mask.seen.slice(0, 9)]).toEqual([1, 0, 0, 0, 0, 1, 1, 1, 0]);
		expect(posts()[0].runs).toEqual([0, 1]);
	});

	it("tries again after a failure, says so once, and loses nothing", async () => {
		const { mask, store, onError, areas, posts } = setup();
		await areas.sync();
		store.up = false;
		applyRuns(mask.seen, [3, 2]);
		await areas.sync();
		await areas.sync();
		expect(onError).toHaveBeenCalledOnce();
		store.up = true;
		await areas.sync();
		expect(posts().at(-1).runs).toEqual([3, 2]);
		store.up = false;
		applyRuns(mask.seen, [9, 1]);
		await areas.sync();
		expect(onError).toHaveBeenCalledTimes(2);
	});

	it("loads later if the store was down at first", async () => {
		const { mask, store, areas } = setup({ columns: 1024, rows: 1024, runs: [5, 3] });
		store.up = false;
		await areas.sync();
		expect(mask.seen[5]).toBe(0);
		store.up = true;
		await areas.sync();
		expect(mask.seen[5]).toBe(1);
	});

	it("sends what's left as the page closes", () => {
		const { mask, areas, posts } = setup();
		areas.flush();
		expect(posts()).toEqual([]);
		applyRuns(mask.seen, [3, 2]);
		areas.flush();
		expect(posts()[0]).toMatchObject({ runs: [3, 2], keepalive: true });
	});

	it("doesn't start another while one's still going", async () => {
		const { authFetch, areas } = setup();
		await Promise.all([areas.sync(), areas.sync()]);
		expect(authFetch).toHaveBeenCalledOnce();
	});
});
