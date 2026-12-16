import type { EventEmitter } from "node:events";
import type { ClientRequest } from "node:http";
import type { Socket } from "node:net";
import type { Plugin, ProxyOptions } from "vite";

// How much goes to and from each service, for `run_all.py --network`. Counted
// here because every browser reaches every service through this server.

type CountedSocket = Pick<Socket, "bytesRead" | "bytesWritten" | "once">;

interface Counts {
	in: number; // bytes into the service
	out: number; // bytes back out of it
	hits: number;
	open: number; // connections open now
}

class Traffic {
	private readonly services = new Map<string, { closed: Counts; open: Map<CountedSocket, boolean> }>();

	// Also how a service starts at 0 before anything's been to it.
	service(name: string) {
		let found = this.services.get(name);
		if (!found) this.services.set(name, (found = { closed: { in: 0, out: 0, hits: 0, open: 0 }, open: new Map() }));
		return found;
	}

	hit(name: string) {
		this.service(name).closed.hits++;
	}

	// towards: the socket goes from here to the service, so what's written to it
	// is data in. A browser's socket is the other way round.
	watch(name: string, socket: CountedSocket, towards: boolean) {
		const service = this.service(name);
		if (service.open.has(socket)) return;
		service.open.set(socket, towards);
		socket.once("close", () => {
			service.open.delete(socket);
			add(service.closed, socket, towards);
		});
	}

	totals(): Record<string, Counts> {
		return Object.fromEntries(
			[...this.services].map(([name, { closed, open }]) => {
				const counts = { ...closed, open: open.size };
				for (const [socket, towards] of open) add(counts, socket, towards);
				return [name, counts];
			}),
		);
	}
}

function add(counts: Counts, socket: CountedSocket, towards: boolean) {
	counts.in += towards ? socket.bytesWritten : socket.bytesRead;
	counts.out += towards ? socket.bytesRead : socket.bytesWritten;
}

// For a proxy entry's `configure`.
function countProxy(traffic: Traffic, name: string): ProxyOptions["configure"] {
	return (proxy) => {
		traffic.service(name);
		for (const event of ["proxyReq", "proxyReqWs"] as const) {
			proxy.on(event, (request: ClientRequest) => {
				traffic.hit(name);
				// An ordinary request already has its socket by now, a WebSocket doesn't.
				if (request.socket) traffic.watch(name, request.socket, true);
				else request.once("socket", (socket: Socket) => traffic.watch(name, socket, true));
			});
		}
	};
}

// run_all.py looks for this at the start of a line.
const TRAFFIC_MARK = "@traffic ";
const EVERY_MS = 1000;

// The viewer's own row is everything through this server, as it goes over the
// network - its files and every service above.
function trafficPlugin(traffic: Traffic): Plugin {
	const count = ({ httpServer }: { httpServer: EventEmitter | null }) => {
		if (!httpServer) return;
		// On https "connection" is the socket underneath, before it's decrypted.
		const opened = "setSecureContext" in httpServer ? "secureConnection" : "connection";
		httpServer.on(opened, (socket: Socket) => traffic.watch("viewer", socket, false));
		httpServer.on("request", () => traffic.hit("viewer"));
		httpServer.on("upgrade", () => traffic.hit("viewer"));
		const timer = setInterval(() => console.log(TRAFFIC_MARK + JSON.stringify(traffic.totals())), EVERY_MS);
		httpServer.on("close", () => clearInterval(timer));
	};
	return { name: "traffic", configureServer: count, configurePreviewServer: count };
}

export { countProxy, Traffic, TRAFFIC_MARK, trafficPlugin };
