import { afterEach, describe, expect, it, vi } from "vitest";
import { clearPreference, createSaver, loadPreference, preferenceUrl, savePreference } from "./preferences";

function fakeFetch(status: number, body: unknown = null) {
	return vi.fn(async (_url: string, _init?: RequestInit) => new Response(body === null ? null : JSON.stringify(body), { status }));
}

describe("preference client", () => {
	it("builds the url, key escaped", () => {
		expect(preferenceUrl("/store", "shortcut-wheel")).toBe("/store/preferences/shortcut-wheel");
		expect(preferenceUrl("/store", "a b")).toBe("/store/preferences/a%20b");
	});

	it("reads the value, or null for nothing saved", async () => {
		expect(await loadPreference(fakeFetch(200, { key: "k", value: ["shape:line"] }), "/store", "k")).toEqual(["shape:line"]);
		expect(await loadPreference(fakeFetch(200, { key: "k", value: null }), "/store", "k")).toBeNull();
	});

	it("throws when the store says no", async () => {
		await expect(loadPreference(fakeFetch(401), "/store", "k")).rejects.toThrow("401");
		await expect(savePreference(fakeFetch(500), "/store", "k", [])).rejects.toThrow("500");
		await expect(clearPreference(fakeFetch(503), "/store", "k")).rejects.toThrow("503");
	});

	it("puts the value in a body, with keepalive when asked", async () => {
		const fetch = fakeFetch(200, {});
		await savePreference(fetch, "/store", "k", ["panel:ruler"], true);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe("/store/preferences/k");
		expect(init?.method).toBe("PUT");
		expect(JSON.parse(String(init?.body))).toEqual({ value: ["panel:ruler"] });
		expect(init?.keepalive).toBe(true);
	});

	it("deletes to go back to the defaults", async () => {
		const fetch = fakeFetch(204);
		await clearPreference(fetch, "/store", "k");
		expect(fetch.mock.calls[0][1]?.method).toBe("DELETE");
	});
});

describe("createSaver", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("sends only the last of a run of changes, once they stop", () => {
		vi.useFakeTimers();
		const send = vi.fn();
		const saver = createSaver<number>(send, 500);
		saver.schedule(1);
		vi.advanceTimersByTime(300);
		saver.schedule(2);
		vi.advanceTimersByTime(300);
		expect(send).not.toHaveBeenCalled();
		expect(saver.isPending()).toBe(true);
		vi.advanceTimersByTime(200);
		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(2, false);
		expect(saver.isPending()).toBe(false);
	});

	it("sends straight away on flush, keepalive passed on, and only once", () => {
		vi.useFakeTimers();
		const send = vi.fn();
		const saver = createSaver<string>(send, 500);
		saver.schedule("a");
		saver.flush(true);
		vi.advanceTimersByTime(1000);
		saver.flush();
		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith("a", true);
	});

	it("sends nothing after cancel", () => {
		vi.useFakeTimers();
		const send = vi.fn();
		const saver = createSaver<string>(send, 500);
		saver.schedule("a");
		saver.cancel();
		vi.advanceTimersByTime(1000);
		saver.flush();
		expect(send).not.toHaveBeenCalled();
	});
});
