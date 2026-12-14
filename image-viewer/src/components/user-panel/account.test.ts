import { describe, expect, it } from "vitest";
import { deactivateAccount, passwordOutcome, saveName } from "./account";

const URL = "/auth/realms/diss/account";
const PROFILE = { id: "u1", username: "alice", firstName: "Alice", lastName: "Moore", email: "alice@example.test", emailVerified: true };

type Call = { method: string; body: unknown; auth: string | null };

// A fake Keycloak: answers the GET with PROFILE and the POST with postStatus.
function keycloak(postStatus = 204, postBody: unknown = null, getStatus = 200) {
	const calls: Call[] = [];
	const fetchFn = (async (_url: string, init?: RequestInit) => {
		const method = init?.method ?? "GET";
		calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init?.headers).get("Authorization") });
		if (method === "GET") return new Response(getStatus === 200 ? JSON.stringify(PROFILE) : "{}", { status: getStatus });
		return new Response(postBody === null ? null : JSON.stringify(postBody), { status: postStatus });
	}) as typeof fetch;
	return { fetchFn, calls };
}

describe("saveName", () => {
	it("reads the profile, then sends it back whole with the new names", async () => {
		const { fetchFn, calls } = keycloak();
		expect(await saveName(URL, "tok", "  Ally ", "Moore-Jones ", fetchFn)).toBeNull();
		expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
		expect(calls[1].body).toEqual({ ...PROFILE, firstName: "Ally", lastName: "Moore-Jones" });
		expect(calls.every((c) => c.auth === "Bearer tok")).toBe(true);
	});

	it("doesn't call Keycloak for an empty name", async () => {
		const { fetchFn, calls } = keycloak();
		expect(await saveName(URL, "tok", "Ally", "   ", fetchFn)).toMatch(/first and a last name/);
		expect(calls).toHaveLength(0);
	});

	it("puts Keycloak's refusals into plain English", async () => {
		const bad = { field: "firstName", errorMessage: "error-person-name-invalid-character", errors: [{ field: "firstName", errorMessage: "error-person-name-invalid-character" }] };
		expect(await saveName(URL, "tok", "<b>", "Moore", keycloak(400, bad).fetchFn)).toMatch(/can't have characters/);
		expect(await saveName(URL, "tok", "A", "B", keycloak(400, { errorMessage: "something-new" }).fetchFn)).toBe("Couldn't save - Keycloak said 400 (something-new).");
		expect(await saveName(URL, "tok", "A", "B", keycloak(409).fetchFn)).toBe("Couldn't save - Keycloak said 409.");
	});

	it("stops at a failed read rather than sending a half profile", async () => {
		const { fetchFn, calls } = keycloak(204, null, 500);
		expect(await saveName(URL, "tok", "A", "B", fetchFn)).toBe("Couldn't save - Keycloak said 500.");
		expect(calls.map((c) => c.method)).toEqual(["GET"]);
	});

	it("says what to do when Keycloak won't take the token", async () => {
		for (const status of [401, 403]) {
			const { fetchFn } = keycloak(204, null, status);
			expect(await saveName(URL, "tok", "A", "B", fetchFn)).toMatch(/sign out and back in/);
		}
	});

	it("says so when Keycloak can't be reached", async () => {
		const down = (async () => {
			throw new TypeError("Failed to fetch");
		}) as typeof fetch;
		expect(await saveName(URL, "tok", "A", "B", down)).toMatch(/Couldn't reach Keycloak/);
	});
});

describe("passwordOutcome", () => {
	const back = (query: string) => passwordOutcome(new URLSearchParams(query));

	it("says it worked, or that it didn't", () => {
		expect(back("kc_action=UPDATE_PASSWORD&kc_action_status=success&code=c&state=s")).toEqual({ message: "Password changed.", variant: "success" });
		expect(back("kc_action=UPDATE_PASSWORD&kc_action_status=error")?.variant).toBe("error");
	});

	it("says nothing when they cancelled, for other actions, or an ordinary sign-in", () => {
		expect(back("kc_action=UPDATE_PASSWORD&kc_action_status=cancelled")).toBeNull();
		expect(back("kc_action=UPDATE_PROFILE&kc_action_status=success")).toBeNull();
		expect(back("code=c&state=s")).toBeNull();
	});
});

describe("deactivateAccount", () => {
	function hub(status: number | "down") {
		const calls: { url: string; method?: string; auth: string | null; body: unknown }[] = [];
		const fetchFn = (async (url: string, init?: RequestInit) => {
			calls.push({ url, method: init?.method, auth: new Headers(init?.headers).get("Authorization"), body: init?.body ?? null });
			if (status === "down") throw new TypeError("Failed to fetch");
			return new Response(null, { status });
		}) as typeof fetch;
		return { fetchFn, calls };
	}

	it("posts to the hub with your token and nothing else", async () => {
		const { fetchFn, calls } = hub(204);
		expect(await deactivateAccount("/hub", "tok", fetchFn)).toBeNull();
		// Which account is the hub's to work out from the token - nothing here names one.
		expect(calls).toEqual([{ url: "/hub/me/deactivate", method: "POST", auth: "Bearer tok", body: null }]);
	});

	it("says what went wrong, and that nothing's changed", async () => {
		expect(await deactivateAccount("/hub", "tok", hub(401).fetchFn)).toMatch(/sign in again/);
		expect(await deactivateAccount("/hub", "tok", hub(503).fetchFn)).toMatch(/Keycloak.*nothing's changed/);
		expect(await deactivateAccount("/hub", "tok", hub(500).fetchFn)).toMatch(/500.*Nothing's changed/);
		expect(await deactivateAccount("/hub", "tok", hub("down").fetchFn)).toMatch(/real-time hub.*nothing's changed/);
	});
});
