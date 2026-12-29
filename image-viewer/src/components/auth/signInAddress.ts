const KEYCLOAKS = ["code", "state", "session_state", "iss", "error", "error_description", "error_uri", "kc_action", "kc_action_status"];

// Where they were before signing in, out of what the sign-in library kept.
function askedFrom(stored: string | null): string {
	try {
		const { data } = JSON.parse(stored ?? "null") as { data?: unknown };
		return typeof data === "string" ? data : "";
	} catch {
		return "";
	}
}

// The address after a sign-in that failed. Its code only works once, so with it
// still there trying again fails the same way.
function withoutAnswer(search: string, returnTo: string): string {
	if (returnTo) return returnTo;
	const params = new URLSearchParams(search);
	for (const name of KEYCLOAKS) params.delete(name);
	const left = params.toString();
	return left ? `?${left}` : "";
}

export { askedFrom, withoutAnswer };
