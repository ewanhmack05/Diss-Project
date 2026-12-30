import { expect, it, vi } from "vitest";
import { redirectToSignIn } from "./signInRedirect";

it("leaves for the sign-in page once, however many times it's asked", () => {
	const signinRedirect = vi.fn(() => new Promise<never>(() => {}));
	const first = redirectToSignIn({ signinRedirect }, "?invite=abc");
	const second = redirectToSignIn({ signinRedirect }, "?invite=abc");

	expect(signinRedirect).toHaveBeenCalledExactlyOnceWith({ state: "?invite=abc" });
	expect(second).toBe(first);
});
