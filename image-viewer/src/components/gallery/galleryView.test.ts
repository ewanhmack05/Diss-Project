import { describe, expect, it } from "vitest";
import { afterLoad, asGalleryView, readSavedView, viewKey, writeSavedView } from "./galleryView";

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

describe("asGalleryView", () => {
	it("takes only the two views", () => {
		expect(asGalleryView("cards")).toBe("cards");
		expect(asGalleryView("filmstrip")).toBe("filmstrip");
		expect(asGalleryView("grid")).toBeNull();
		expect(asGalleryView(null)).toBeNull();
		expect(asGalleryView(["cards"])).toBeNull();
	});
});

describe("the browser's copy", () => {
	it("is kept per person", () => {
		const storage = memoryStorage();
		writeSavedView(storage, "ann", { view: "filmstrip", unsynced: true });
		expect(readSavedView(storage, "ann")).toEqual({ view: "filmstrip", unsynced: true });
		expect(readSavedView(storage, "bob")).toBeNull();
	});

	it("is null when it's junk or there's no storage", () => {
		const storage = memoryStorage();
		storage.setItem(viewKey("ann"), "{not json");
		expect(readSavedView(storage, "ann")).toBeNull();
		storage.setItem(viewKey("ann"), JSON.stringify({ view: "grid" }));
		expect(readSavedView(storage, "ann")).toBeNull();
		expect(readSavedView(undefined, "ann")).toBeNull();
		expect(() => writeSavedView(undefined, "ann", { view: "cards", unsynced: false })).not.toThrow();
	});

	it("doesn't throw when storage does", () => {
		const full = {
			...memoryStorage(),
			setItem: () => {
				throw new Error("full");
			},
		} as Storage;
		expect(() => writeSavedView(full, "ann", { view: "cards", unsynced: false })).not.toThrow();
	});
});

describe("afterLoad", () => {
	it("takes the store's when this browser has nothing waiting to go", () => {
		expect(afterLoad("filmstrip", null)).toEqual({ view: "filmstrip", action: "take" });
		expect(afterLoad("cards", { view: "filmstrip", unsynced: false })).toEqual({ view: "cards", action: "take" });
	});

	// A save that failed said it'd go next time - the store's older answer mustn't win.
	it("sends this browser's change the store never got", () => {
		expect(afterLoad("cards", { view: "filmstrip", unsynced: true })).toEqual({ view: "filmstrip", action: "push" });
	});

	it("sends this browser's when the store has none or junk", () => {
		expect(afterLoad(null, { view: "filmstrip", unsynced: false })).toEqual({ view: "filmstrip", action: "push" });
		expect(afterLoad("grid", { view: "filmstrip", unsynced: false })).toEqual({ view: "filmstrip", action: "push" });
	});

	it("is cards with nothing anywhere", () => {
		expect(afterLoad(null, null)).toEqual({ view: "cards", action: "keep" });
	});
});
