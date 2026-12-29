import { describe, expect, it } from "vitest";
import { LatestAnswer } from "./latestAnswer";

describe("LatestAnswer", () => {
	// The list from before you accepted an invite, landing after the one with it in.
	it("doesn't use an older answer after a newer one", () => {
		const answers = new LatestAnswer();
		const [before, after] = [answers.ask(), answers.ask()];
		expect(answers.answer(after)).toBe(true);
		expect(answers.answer(before)).toBe(false);
	});

	it("uses them all when they come in order, or the newest never does", () => {
		const answers = new LatestAnswer();
		const [first, second] = [answers.ask(), answers.ask()];
		answers.ask();
		expect(answers.answer(first)).toBe(true);
		expect(answers.answer(second)).toBe(true);
	});

	it("uses nothing asked for on the last slide", () => {
		const answers = new LatestAnswer();
		const old = answers.ask();
		answers.forget();
		expect(answers.answer(old)).toBe(false);
		expect(answers.answer(answers.ask())).toBe(true);
	});
});
