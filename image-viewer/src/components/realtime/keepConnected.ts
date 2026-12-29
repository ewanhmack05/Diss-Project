const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30000;

// The parts of SignalR's HubConnection this uses.
interface Connection {
	start(): Promise<void>;
	stop(): Promise<void>;
	onreconnected(callback: () => void): void;
	onclose(callback: () => void): void;
}

interface Steps {
	// Before each go.
	connecting: () => void;
	// Everything that has to be done again on a new connection.
	join: () => Promise<void>;
	// Can't be reached, or couldn't join. It'll have another go.
	down: () => void;
}

// Connects, joins, and keeps trying whenever either fails. Connected but not
// joined is no use, and start() throws on a connection that's already up, so
// when joining fails it's stopped first and the next go starts from nothing.
// Answers how to give up.
function keepConnected(connection: Connection, { connecting, join, down }: Steps): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let retryMs = RETRY_MIN_MS;

	// Stopping calls onclose as well, so only the first of the two sets a timer.
	const retry = () => {
		if (stopped || timer !== undefined) return;
		down();
		timer = setTimeout(start, retryMs);
		retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
	};

	const giveUpOnThisOne = async () => {
		await connection.stop().catch(() => {});
		retry();
	};

	const joinIt = async () => {
		await join();
		retryMs = RETRY_MIN_MS;
	};

	async function start() {
		timer = undefined;
		connecting();
		try {
			await connection.start();
			await joinIt();
		} catch {
			await giveUpOnThisOne();
		}
	}

	// A new connection as far as the hub's concerned, so it has to join again.
	connection.onreconnected(() => void joinIt().catch(giveUpOnThisOne));
	// Automatic reconnect gave up, or the hub went away.
	connection.onclose(retry);
	void start();

	return () => {
		stopped = true;
		clearTimeout(timer);
		void connection.stop();
	};
}

export { keepConnected, RETRY_MAX_MS, RETRY_MIN_MS };
