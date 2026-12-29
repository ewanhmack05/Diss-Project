import { describe, expect, it } from "vitest";
import { KEYCLOAK_PATHS } from "./keycloakPaths";

// Vite tests the address as it came, query string and all.
const goesThrough = (url: string) => new RegExp(KEYCLOAK_PATHS).test(url);

describe("what of Keycloak the viewer's server passes on", () => {
	it.each([
		"/auth/realms/diss/.well-known/openid-configuration",
		"/auth/realms/diss/protocol/openid-connect/auth?client_id=image-viewer&redirect_uri=https%3A%2F%2F10.8.0.5%3A5173%2F..",
		"/auth/realms/diss/protocol/openid-connect/token",
		"/auth/realms/diss/login-actions/authenticate?session_code=a%2Fb;c",
		"/auth/resources/abc12/login/keycloak.v2/css/styles.css",
	])("signing in: %s", (url) => expect(goesThrough(url)).toBe(true));

	it.each([
		"/auth/admin",
		"/auth/admin/master/console/",
		"/auth/admin/realms/diss/users",
		"/auth/ADMIN/",
		"/auth/realms/master/protocol/openid-connect/token",
		"/auth/realms/dissent/account",
		"/auth/realms/diss/../../admin/",
		"/auth/realms/diss/%2e%2e/%2e%2e/admin/",
		"/auth/realms/diss/%2E%2E%2F%2E%2E%2Fadmin/",
		"/auth/realms/diss/..;/..;/admin/",
		"/auth/realms/diss/..\\..\\admin/",
		"/auth/resources/../admin/",
		"/auth//admin/",
		"/auth/",
		"//auth/admin/",
		"http://localhost:8080/auth/admin/",
		"/x/auth/realms/diss/",
	])("not: %s", (url) => expect(goesThrough(url)).toBe(false));
});
