import { describe, expect, it } from "vitest";
import { afterLoad } from "../../choicePreference";
import { THEME, themeShown } from "./theme";

describe("themeShown", () => {
	it("is what was picked, whatever the computer's on", () => {
		expect(themeShown("dark", true)).toBe("dark");
		expect(themeShown("light", false)).toBe("light");
	});

	it("follows the computer on system", () => {
		expect(themeShown("system", true)).toBe("light");
		expect(themeShown("system", false)).toBe("dark");
	});
});

it("stays dark for someone who's never picked", () => {
	expect(afterLoad(THEME, null, null).value).toBe("dark");
});
