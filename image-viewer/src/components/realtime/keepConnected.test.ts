import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepConnected, RETRY_MAX_MS, RETRY_MIN_MS } from "./keepConnected";

// As SignalR's does it: start() throws unless it's disconnected, and stopping
// one that's up calls onclose.
class FakeConnection {
	up = false;
	starts = 0;
	reachable = true;
	private closed: () => void = () => {};
	private reconnected: () => void = () => {};

	async start() {
		this.starts++;
		if (this.up) throw new Error("Cannot start a HubConnection that is not in the 'Disconnected' state.");
		if (!this.reachable) throw new Error("unreachable");
		this.up = true;
	}
	async stop() {
		if (!this.up) return;
		this.drop();
	}
	onclose(callback: () => void) {
		this.closed = callback;
	}
	onreconnected(callback: () => void) {
		this.reconnected = callback;
	}
	drop() {
		this.up = false;
		this.closed();
	}
	reconnect() {
		this.reconnected();
	}
}

function connect(join: () => Promise<void>, connection = new FakeConnection()) {
	const down = vi.fn();
	const stop = keepConnected(connection, { connecting: () => {}, join, down });
	return { connection, down, stop };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("keepConnected", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("joins on the next go when the first join fails", async () => {
		const join = vi.fn().mockRejectedValueOnce(new Error("annotation-store's down")).mockResolvedValue(undefined);
		const { connection, down } = connect(join);
		await settle();
		expect([down.mock.calls.length, connection.up]).toEqual([1, false]);

		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect([join.mock.calls.length, connection.up, down.mock.calls.length]).toEqual([2, true, 1]);

		// And that's it - nothing left over trying again.
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4);
		expect(connection.starts).toBe(2);
	});

	it("has one go at a time, further apart each time", async () => {
		const { connection } = connect(() => Promise.reject(new Error("no")));
		await settle();
		const starts: number[] = [];
		for (const wait of [2000, 4000, 8000, 16000, 30000, 30000]) {
			await vi.advanceTimersByTimeAsync(wait - 1);
			starts.push(connection.starts);
			await vi.advanceTimersByTimeAsync(1);
			starts.push(connection.starts);
		}
		expect(starts).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
	});

	it("keeps trying one it can't reach", async () => {
		const connection = new FakeConnection();
		connection.reachable = false;
		const join = vi.fn().mockResolvedValue(undefined);
		connect(join, connection);
		await settle();
		connection.reachable = true;
		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect([connection.up, join.mock.calls.length]).toEqual([true, 1]);
	});

	it("starts again when joining after a reconnect fails, or it's closed", async () => {
		const join = vi.fn().mockResolvedValue(undefined);
		const { connection } = connect(join);
		await settle();
		join.mockRejectedValueOnce(new Error("no"));
		connection.reconnect();
		await settle();
		expect(connection.up).toBe(false);
		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect([connection.up, join.mock.calls.length]).toEqual([true, 3]);

		connection.drop();
		await vi.advanceTimersByTimeAsync(RETRY_MIN_MS);
		expect([connection.up, join.mock.calls.length]).toEqual([true, 4]);
	});

	it("stops for good", async () => {
		const { connection, stop, down } = connect(() => Promise.reject(new Error("no")));
		await settle();
		stop();
		await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
		expect([connection.starts, down.mock.calls.length]).toEqual([1, 1]);
	});
});
