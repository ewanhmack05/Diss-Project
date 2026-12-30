import { expect, it, vi } from "vitest";
import { redirectToSignIn } from "./signInRedirect";

it("leaves for the sign-in page once, however many times it's asked", () => {
	const signinRedirect = vi.fn(() => new Promise<never>(() => {}));
	const first = redirectToSignIn({ signinRedirect }, "?invite=abc", "amber.otter");
	const second = redirectToSignIn({ signinRedirect }, "?invite=abc");

	expect(signinRedirect).toHaveBeenCalledExactlyOnceWith({ state: "?invite=abc", login_hint: "amber.otter" });
	expect(second).toBe(first);
});
