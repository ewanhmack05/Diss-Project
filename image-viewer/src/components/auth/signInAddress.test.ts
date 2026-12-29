import { describe, expect, it } from "vitest";
import { askedFrom, withoutAnswer } from "./signInAddress";

describe("the address after a failed sign-in", () => {
	const answer = "?state=abc&session_state=def&iss=https%3A%2F%2Fkeycloak&code=used";

	it("loses the code, which only works once", () => {
		expect(withoutAnswer(answer, "")).toBe("");
		expect(withoutAnswer(`${answer}&slide=003`, "")).toBe("?slide=003");
	});

	it("goes back to the invite link they came in on", () => {
		const stored = JSON.stringify({ id: "abc", data: "?invite=K7", created: 1, request_type: "si:r" });
		expect(withoutAnswer(answer, askedFrom(stored))).toBe("?invite=K7");
	});

	it("copes with nothing kept, or something else", () => {
		expect(askedFrom(null)).toBe("");
		expect(askedFrom("not json")).toBe("");
		expect(askedFrom(JSON.stringify({ data: { a: 1 } }))).toBe("");
	});
});
