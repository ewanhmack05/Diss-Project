import { afterEach, describe, expect, it, vi } from "vitest";
import { censorText, nameProblem } from "../textFilter";
import { QUESTIONNAIRE_URL, codeIn, sessionLink, startPageLink } from "./study";
import { TEST_NAMES, pickName, rememberedName, rememberName } from "./testNames";

function memoryStorage(): Storage {
	const kept = new Map<string, string>();
	return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as unknown as Storage;
}

describe("test names", () => {
	it("are 200 different accounts", () => {
		expect(TEST_NAMES).toHaveLength(200);
		expect(new Set(TEST_NAMES.map(({ username }) => username)).size).toBe(200);
		expect(TEST_NAMES[0]).toEqual({ name: "Amber Badger", username: "amber.badger" });
	});

	it("all show in the viewer as they are", () => {
		expect(TEST_NAMES.filter(({ name }) => censorText(name) !== name || nameProblem(name) !== null)).toEqual([]);
	});

	it("can be any of them, whatever the random number", () => {
		expect(pickName(undefined, () => 0)).toBe(TEST_NAMES[0]);
		expect(pickName(undefined, () => 0.999999)).toBe(TEST_NAMES[199]);
	});

	it("change to a different one when asked", () => {
		expect(pickName(TEST_NAMES[0], () => 0)).toBe(TEST_NAMES[1]);
		expect(pickName(TEST_NAMES[199], () => 0.999999)).toBe(TEST_NAMES[198]);
	});

	it("are remembered in the same browser", () => {
		const storage = memoryStorage();
		expect(rememberedName(storage)).toBeUndefined();
		rememberName(storage, TEST_NAMES[42]);
		expect(rememberedName(storage)).toBe(TEST_NAMES[42]);
	});

	it("start again if the one kept isn't an account any more", () => {
		const storage = memoryStorage();
		rememberName(storage, { name: "Old Name", username: "old.name" });
		expect(rememberedName(storage)).toBeUndefined();
	});

	it("still work with storage turned off", () => {
		const refuses = {
			getItem: () => {
				throw new Error("SecurityError");
			},
			setItem: () => {
				throw new Error("SecurityError");
			},
		} as unknown as Storage;
		for (const storage of [undefined, refuses]) {
			expect(() => rememberName(storage, TEST_NAMES[0])).not.toThrow();
			expect(rememberedName(storage)).toBeUndefined();
		}
	});
});

describe("links", () => {
	const at = (link: string) => new URL(link, "https://viewer.test");

	it("keep the invite from the link to the start page and back", () => {
		const start = at(startPageLink("eiYFlIynY4-z", "/"));
		expect(start.href).toBe("https://viewer.test/start.html?invite=eiYFlIynY4-z");
		expect(sessionLink(codeIn(start.search)!, "amber.otter", "/")).toBe("/?invite=eiYFlIynY4-z&as=amber.otter");
	});

	it("has nothing to open without a code", () => {
		for (const search of ["", "?invite=", "?invite=%20", "?slide=003"]) expect(codeIn(search)).toBeNull();
	});

	it("can't be pointed anywhere else by the code", () => {
		const code = "x&slide=1&as=alice#//evil.test";
		for (const link of [startPageLink(code, "/"), sessionLink(code, "amber.otter", "/")]) {
			expect(at(link).origin).toBe("https://viewer.test");
			expect(at(link).searchParams.getAll("invite")).toEqual([code]);
		}
		expect(at(sessionLink(code, "amber.otter", "/")).searchParams.getAll("as")).toEqual(["amber.otter"]);
	});

	it("only sends people to a questionnaire over https", () => {
		if (QUESTIONNAIRE_URL) expect(new URL(QUESTIONNAIRE_URL).protocol).toBe("https:");
	});
});

describe("turning the study on", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	async function studyWith(password: string | undefined) {
		vi.stubEnv("VITE_STUDY_PASSWORD", password);
		vi.resetModules();
		return import("./study");
	}

	it("starts sessions at 50 editors with a password", async () => {
		expect((await studyWith("made-up-pass")).STUDY_MAX_EDITORS).toBe(50);
	});

	// GitHub sends a variable that isn't there through as empty.
	it.each([undefined, ""])("leaves sessions as they were with %j", async (password) => {
		const study = await studyWith(password);
		expect(study.STUDY_PASSWORD).toBe("");
		expect(study.STUDY_MAX_EDITORS).toBeUndefined();
	});
});
