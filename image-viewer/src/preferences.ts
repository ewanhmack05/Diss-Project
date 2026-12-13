// A person's own settings, kept in annotation-store so they follow them to
// any browser - GET/PUT/DELETE /preferences/{key}. Signed-in people only;
// a guest gets a 401, so don't call these for one.

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;

function preferenceUrl(baseUrl: string, key: string): string {
	return `${baseUrl}/preferences/${encodeURIComponent(key)}`;
}

// What's saved, or null when they've never set it. Throws if the store can't be reached.
async function loadPreference(authFetch: AuthFetch, baseUrl: string, key: string): Promise<unknown> {
	const response = await authFetch(preferenceUrl(baseUrl, key));
	if (!response.ok) throw new Error(String(response.status));
	const view = (await response.json()) as { value?: unknown };
	return view.value ?? null;
}

// keepalive lets a save still go when the page is being closed.
async function savePreference(authFetch: AuthFetch, baseUrl: string, key: string, value: unknown, keepalive = false): Promise<void> {
	const response = await authFetch(preferenceUrl(baseUrl, key), {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ value }),
		keepalive,
	});
	if (!response.ok) throw new Error(String(response.status));
}

// Back to the defaults.
async function clearPreference(authFetch: AuthFetch, baseUrl: string, key: string, keepalive = false): Promise<void> {
	const response = await authFetch(preferenceUrl(baseUrl, key), { method: "DELETE", keepalive });
	if (!response.ok) throw new Error(String(response.status));
}

// Holds back a save until changes stop for delay ms, so picking through
// several dropdowns sends one request, not one each. The last one wins.
function createSaver<T>(send: (value: T, keepalive: boolean) => void, delay = 500) {
	let pending: { value: T } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const stop = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};
	const flush = (keepalive = false) => {
		stop();
		if (!pending) return;
		const { value } = pending;
		pending = null;
		send(value, keepalive);
	};
	return {
		schedule(value: T) {
			pending = { value };
			stop();
			timer = setTimeout(() => flush(), delay);
		},
		flush,
		cancel() {
			stop();
			pending = null;
		},
		isPending: () => pending !== null,
	};
}

export { loadPreference, savePreference, clearPreference, createSaver, preferenceUrl };
export type { AuthFetch };
