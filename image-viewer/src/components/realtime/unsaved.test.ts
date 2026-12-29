import { describe, expect, it, vi } from "vitest";
import { unsavedToast } from "./unsaved";

const labels = (options: ReturnType<typeof unsavedToast>["options"]) => options.actions!.map((action) => action.label);

describe("unsavedToast", () => {
	it("stays up until it's dealt with, offering to try again first", () => {
		const retry = vi.fn();
		const { message, options } = unsavedToast({ name: '"Mitoses" and its count of 400', viewOnly: false, retry, saveToOwn: () => {} });
		expect(message).toBe('Couldn\'t save "Mitoses" and its count of 400');
		expect(options.duration).toBeNull();
		expect(labels(options)).toEqual(["Try again", "Save to my own collection", "Discard"]);
		options.actions![0].onClick!();
		expect(retry).toHaveBeenCalledTimes(1);
	});

	it("offers your own collection first once you're view only", () => {
		const saveToOwn = vi.fn();
		const { message, options } = unsavedToast({ name: '"Mitoses"', viewOnly: true, retry: () => {}, saveToOwn });
		expect(message).toContain("only look");
		expect(labels(options)[0]).toBe("Save to my own collection");
		expect(options.actions!.filter((action) => action.primary)).toHaveLength(1);
		options.actions![0].onClick!();
		expect(saveToOwn).toHaveBeenCalledTimes(1);
	});

	it("only has trying again for a guest, or in your own", () => {
		expect(labels(unsavedToast({ name: "x", viewOnly: true, retry: () => {} }).options)).toEqual(["Try again", "Discard"]);
	});
});
