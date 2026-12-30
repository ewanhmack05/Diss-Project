import type { UserManager } from "oidc-client-ts";

let inFlight: Promise<unknown> | null = null;

// React runs effects twice in dev. Firefox drops a second redirect's request once
// the first starts leaving the page, and oidc-client-ts answers a failed one with
// window.stop(), which stops the first as well.
function redirectToSignIn(manager: Pick<UserManager, "signinRedirect">, state: string): Promise<unknown> {
	inFlight ??= manager.signinRedirect({ state });
	return inFlight;
}

export { redirectToSignIn };
