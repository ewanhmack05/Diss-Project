import { EventEmitter, once } from "node:events";
import { createServer, request } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { describe, expect, it } from "vitest";
import { countProxy, Traffic } from "./traffic.ts";

function socket(bytesRead = 0, bytesWritten = 0) {
	return Object.assign(new EventEmitter(), { bytesRead, bytesWritten }) as unknown as Socket & { bytesRead: number; bytesWritten: number };
}

describe("Traffic", () => {
	it("counts what's written to a service as in, and what comes back as out", () => {
		const traffic = new Traffic();
		traffic.watch("tiler", socket(5000, 200), true);
		expect(traffic.totals().tiler).toEqual({ in: 200, out: 5000, hits: 0, open: 1 });
	});

	it("is the other way round for a browser's socket", () => {
		const traffic = new Traffic();
		traffic.watch("viewer", socket(200, 5000), false);
		expect(traffic.totals().viewer).toMatchObject({ in: 200, out: 5000 });
	});

	it("goes up while a socket's open, like a live session's", () => {
		const traffic = new Traffic();
		const live = socket(10, 10);
		traffic.watch("hub", live, true);
		Object.assign(live, { bytesRead: 90 });
		expect(traffic.totals().hub.out).toBe(90);
	});

	it("keeps a closed socket's bytes, once", () => {
		const traffic = new Traffic();
		const done = socket(100, 20);
		traffic.watch("store", done, true);
		traffic.watch("store", done, true);
		done.emit("close");
		expect(traffic.totals().store).toEqual({ in: 20, out: 100, hits: 0, open: 0 });
	});

	// The proxy says about a request once it has its socket, and about a
	// WebSocket before.
	it.each(["proxyReq", "proxyReqWs"])("counts a real request from %s, body and all", async (event) => {
		const body = "x".repeat(50_000);
		const server = createServer((_, response) => response.end(body)).listen(0, "127.0.0.1");
		await once(server, "listening");
		const traffic = new Traffic();
		const proxy = new EventEmitter();
		countProxy(traffic, "tiler")!(proxy as never, {});
		const sent = request({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", agent: false });
		expect(traffic.totals().tiler).toEqual({ in: 0, out: 0, hits: 0, open: 0 });
		if (event === "proxyReq") await once(sent, "socket");
		proxy.emit(event, sent);
		sent.end();
		const [response] = await once(sent, "response");
		response.resume();
		await once(sent, "close");
		server.close();
		const { tiler } = traffic.totals();
		expect(tiler.hits).toBe(1);
		expect(tiler.in).toBeGreaterThan(20);
		expect(tiler.out).toBeGreaterThan(body.length);
		expect(tiler.out).toBeLessThan(body.length + 1000);
	});
});
