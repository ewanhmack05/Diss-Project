import { describe, expect, it } from "vitest";
import { afterLoad, asChoice, choiceKey, readSavedChoice, writeSavedChoice } from "./choicePreference";
import { GALLERY_VIEW } from "./components/gallery/galleryView";

const spec = GALLERY_VIEW;

function memoryStorage(): Storage {
	const items = new Map<string, string>();
	return {
		get length() {
			return items.size;
		},
		clear: () => items.clear(),
		getItem: (key) => items.get(key) ?? null,
		key: (index) => [...items.keys()][index] ?? null,
		removeItem: (key) => void items.delete(key),
		setItem: (key, value) => void items.set(key, value),
	};
}

describe("asChoice", () => {
	it("takes only the choices", () => {
		expect(asChoice(spec, "cards")).toBe("cards");
		expect(asChoice(spec, "filmstrip")).toBe("filmstrip");
		expect(asChoice(spec, "grid")).toBeNull();
		expect(asChoice(spec, null)).toBeNull();
		expect(asChoice(spec, ["cards"])).toBeNull();
	});
});

describe("the browser's copy", () => {
	it("is kept per person", () => {
		const storage = memoryStorage();
		writeSavedChoice(spec, storage, "ann", { value: "filmstrip", unsynced: true });
		expect(readSavedChoice(spec, storage, "ann")).toEqual({ value: "filmstrip", unsynced: true });
		expect(readSavedChoice(spec, storage, "bob")).toBeNull();
	});

	it("reads a copy saved before it was called value", () => {
		const storage = memoryStorage();
		storage.setItem(choiceKey(spec, "ann"), JSON.stringify({ view: "filmstrip", unsynced: true }));
		expect(readSavedChoice(spec, storage, "ann")).toEqual({ value: "filmstrip", unsynced: true });
	});

	it("is null when it's junk or there's no storage", () => {
		const storage = memoryStorage();
		storage.setItem(choiceKey(spec, "ann"), "{not json");
		expect(readSavedChoice(spec, storage, "ann")).toBeNull();
		storage.setItem(choiceKey(spec, "ann"), JSON.stringify({ value: "grid" }));
		expect(readSavedChoice(spec, storage, "ann")).toBeNull();
		expect(readSavedChoice(spec, undefined, "ann")).toBeNull();
		expect(() => writeSavedChoice(spec, undefined, "ann", { value: "cards", unsynced: false })).not.toThrow();
	});

	it("doesn't throw when storage does", () => {
		const full = {
			...memoryStorage(),
			setItem: () => {
				throw new Error("full");
			},
		} as Storage;
		expect(() => writeSavedChoice(spec, full, "ann", { value: "cards", unsynced: false })).not.toThrow();
	});
});

describe("afterLoad", () => {
	it("takes the store's when this browser has nothing waiting to go", () => {
		expect(afterLoad(spec, "filmstrip", null)).toEqual({ value: "filmstrip", action: "take" });
		expect(afterLoad(spec, "cards", { value: "filmstrip", unsynced: false })).toEqual({ value: "cards", action: "take" });
	});

	// A save that failed said it'd go next time - the store's older answer mustn't win.
	it("sends this browser's change the store never got", () => {
		expect(afterLoad(spec, "cards", { value: "filmstrip", unsynced: true })).toEqual({ value: "filmstrip", action: "push" });
	});

	it("sends this browser's when the store has none or junk", () => {
		expect(afterLoad(spec, null, { value: "filmstrip", unsynced: false })).toEqual({ value: "filmstrip", action: "push" });
		expect(afterLoad(spec, "grid", { value: "filmstrip", unsynced: false })).toEqual({ value: "filmstrip", action: "push" });
	});

	it("is the fallback with nothing anywhere", () => {
		expect(afterLoad(spec, null, null)).toEqual({ value: "cards", action: "keep" });
	});
});
