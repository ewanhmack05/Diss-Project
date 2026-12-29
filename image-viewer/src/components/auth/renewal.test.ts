import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Renewal, RETRY_MAX_MS, RETRY_MIN_MS } from "./renewal";

const away = new Error("Failed to fetch");
const over = Object.assign(new Error("Session not active"), { error: "invalid_grant" });

describe("Renewal", () => {
	const renew = vi.fn<() => Promise<unknown>>();
	const ranOut = vi.fn();
	let renewal: Renewal;

	beforeEach(() => {
		vi.useFakeTimers();
		renew.mockReset();
		ranOut.mockReset();
		renewal = new Renewal(renew, ranOut);
	});
	afterEach(() => {
		renewal.stop();
		vi.useRealTimers();
	});

	it("tries again after a blip, and nobody hears about it", async () => {
		renew.mockResolvedValue({});
		renewal.failed(away);
		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect(renew).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 5);
		expect(renew).toHaveBeenCalledTimes(1);
		expect(ranOut).not.toHaveBeenCalledWith(true);
	});

	it("says so once it's run out, keeps trying, and takes it back when one works", async () => {
		renew.mockRejectedValue(away);
		renewal.expired();
		await vi.advanceTimersByTimeAsync(0);
		expect(ranOut).toHaveBeenLastCalledWith(true);

		renew.mockResolvedValue({});
		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect(ranOut).toHaveBeenLastCalledWith(false);
	});

	it("has a go before saying anything, for a laptop that's been asleep", async () => {
		renew.mockResolvedValue({});
		renewal.expired();
		await vi.advanceTimersByTimeAsync(0);
		expect(renew).toHaveBeenCalledTimes(1);
		expect(ranOut).not.toHaveBeenCalledWith(true);
	});

	it("waits longer each time, up to a limit", async () => {
		renew.mockRejectedValue(away);
		renewal.failed(away);
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 10);
		const soFar = renew.mock.calls.length;
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
		expect(renew).toHaveBeenCalledTimes(soFar + 1);
	});

	it("stops asking when the session's over, as nothing will renew it", async () => {
		renew.mockRejectedValue(over);
		renewal.expired();
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 5);
		expect(renew).toHaveBeenCalledTimes(1);
		expect(ranOut).toHaveBeenLastCalledWith(true);
	});

	it("does nothing once it's stopped", async () => {
		renewal.failed(away);
		renewal.stop();
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
		expect(renew).not.toHaveBeenCalled();
	});
});
