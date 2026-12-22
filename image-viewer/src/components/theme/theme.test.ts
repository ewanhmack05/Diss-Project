import { describe, expect, it } from "vitest";
import { afterLoad } from "../../choicePreference";
import { lastTheme, rememberTheme, THEME, themeShown } from "./theme";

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

describe("the last theme used", () => {
	function storage(): Storage {
		const kept = new Map<string, string>();
		return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) } as unknown as Storage;
	}

	it("is what the viewer was last in", () => {
		const browser = storage();
		rememberTheme(browser, "light");
		expect(lastTheme(browser)).toBe("light");
	});

	it("is dark when there isn't one", () => {
		expect(lastTheme(storage())).toBe("dark");
		expect(lastTheme(undefined)).toBe("dark");
	});
});
