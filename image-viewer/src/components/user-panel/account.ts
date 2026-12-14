// Your own Keycloak account, through its Account REST API
// (/auth/realms/<realm>/account). The viewer's access token already carries
// the account client's manage-account role, so no other setup is needed.
// Keycloak treats a POST as the whole profile, so it reads first and changes
// only what's asked - sending just the names would drop anything else it holds.

type Fetch = typeof fetch;

// Keycloak's own message keys, in plain English.
const MESSAGES: Record<string, string> = {
	"error-user-attribute-required": "Both a first and a last name are needed.",
	"error-person-name-invalid-character": "Names can't have characters like < > $ or #.",
	"error-invalid-length": "That's too long.",
};

// 401: the token isn't for the account API - the user has no account roles
// (default-roles-<realm>), or it's run out. 403: they can't manage their account.
const NOT_ALLOWED = "Keycloak won't let this account change its details - sign out and back in, or ask an admin.";

async function errorFrom(response: Response): Promise<string> {
	if (response.status === 401 || response.status === 403) return NOT_ALLOWED;
	const body = await response.json().catch(() => null);
	const key = body?.errors?.[0]?.errorMessage ?? body?.errorMessage;
	return MESSAGES[key] ?? `Couldn't save - Keycloak said ${response.status}${key ? ` (${key})` : ""}.`;
}

// Null when saved, otherwise what to tell the person.
async function saveName(accountUrl: string, token: string, firstName: string, lastName: string, fetchFn: Fetch = fetch): Promise<string | null> {
	const first = firstName.trim();
	const last = lastName.trim();
	if (!first || !last) return MESSAGES["error-user-attribute-required"];
	const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" };
	try {
		const current = await fetchFn(accountUrl, { headers });
		if (!current.ok) return errorFrom(current);
		const profile = await current.json();
		const saved = await fetchFn(accountUrl, { method: "POST", headers, body: JSON.stringify({ ...profile, firstName: first, lastName: last }) });
		return saved.ok ? null : errorFrom(saved);
	} catch {
		return "Couldn't reach Keycloak - check the connection and try again.";
	}
}

// Coming back from Keycloak's password page, it says how it went in the
// address. Cancelled says nothing - they chose not to.
function passwordOutcome(params: URLSearchParams): { message: string; variant: "success" | "error" } | null {
	if (params.get("kc_action") !== "UPDATE_PASSWORD") return null;
	const status = params.get("kc_action_status");
	if (status === "success") return { message: "Password changed.", variant: "success" };
	if (status === "error") return { message: "Couldn't change your password - try again.", variant: "error" };
	return null;
}

// Turns your own account off, through realtime-hub (Keycloak won't let you do
// it yourself). Which account comes from your token, never from here. Null
// when it's done, otherwise what to tell the person.
async function deactivateAccount(hubUrl: string, token: string, fetchFn: Fetch = fetch): Promise<string | null> {
	try {
		const response = await fetchFn(`${hubUrl}/me/deactivate`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
		if (response.ok) return null;
		if (response.status === 401) return "Your sign-in has run out - sign in again and try once more.";
		if (response.status === 503) return "Couldn't reach Keycloak - nothing's changed. Try again in a moment.";
		return `Couldn't deactivate your account - the hub said ${response.status}. Nothing's changed.`;
	} catch {
		return "Couldn't reach the real-time hub - nothing's changed. Try again in a moment.";
	}
}

export { saveName, passwordOutcome, deactivateAccount };
