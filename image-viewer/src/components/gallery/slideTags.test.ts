import { describe, expect, it, vi } from "vitest";
import {
	SlideTagError,
	changeLine,
	existingTag,
	filterTagsAfter,
	missingSlides,
	showingAsSent,
	slideTagApi,
	slidesIn,
	slidesText,
	tagsBySlide,
	tagsOnSlides,
	tidyTag,
	toggledId,
	type TagView,
} from "./slideTags";

const slides = [{ id: "000" }, { id: "001" }, { id: "002" }, { id: "003" }];

const tags: TagView[] = [
	{ tag: "Adenoma", slideIds: ["001", "002"] },
	{ tag: "H&E", slideIds: ["000", "001", "002", "003"] },
	{ tag: "Patient 12", slideIds: ["002", "gone"] },
];

describe("tagsBySlide", () => {
	it("gives each slide its tags, in tag order", () => {
		const bySlide = tagsBySlide(tags);
		expect(bySlide.get("002")).toEqual(["Adenoma", "H&E", "Patient 12"]);
		expect(bySlide.get("000")).toEqual(["H&E"]);
		expect(bySlide.get("nope")).toBeUndefined();
	});
});

describe("tagsOnSlides", () => {
	it("is the tags the picked slides have, with how many of them have each", () => {
		expect(tagsOnSlides(tags, ["001", "003"])).toEqual([
			{ tag: "Adenoma", count: 1 },
			{ tag: "H&E", count: 2 },
		]);
	});

	it("is nothing for nothing picked", () => {
		expect(tagsOnSlides(tags, [])).toEqual([]);
	});
});

describe("tidyTag and existingTag", () => {
	it("trims and squashes spaces, the way the store does", () => {
		expect(tidyTag("  Patient    12 ")).toBe("Patient 12");
		expect(tidyTag("   ")).toBe("");
	});

	it("finds the tag it'll become, whatever the case", () => {
		expect(existingTag(tags, " h&e ")).toBe("H&E");
		expect(existingTag(tags, "patient  12")).toBe("Patient 12");
		expect(existingTag(tags, "new")).toBeNull();
	});
});

describe("filterTagsAfter", () => {
	it("follows a rename", () => {
		expect(filterTagsAfter(["Adenoma", "H&E"], "Adenoma", "Polyp")).toEqual(["Polyp", "H&E"]);
	});

	it("keeps one when it's merged into a tag that's already on", () => {
		expect(filterTagsAfter(["Adenoma", "H&E"], "Adenoma", "H&E")).toEqual(["H&E"]);
	});

	it("drops a deleted one", () => {
		expect(filterTagsAfter(["Adenoma", "H&E"], "Adenoma", null)).toEqual(["H&E"]);
	});

	it("leaves the filter alone when the tag wasn't on", () => {
		const filter = ["H&E"];
		expect(filterTagsAfter(filter, "Adenoma", null)).toBe(filter);
	});
});

describe("slidesIn and missingSlides", () => {
	it("keeps the gallery's order and leaves out what the tiler doesn't have", () => {
		expect(slidesIn(slides, ["003", "gone", "001"]).map((s) => s.id)).toEqual(["001", "003"]);
	});

	it("lists what the tiler doesn't have", () => {
		expect(missingSlides(slides, ["001", "gone", "also gone"])).toEqual(["gone", "also gone"]);
	});
});

describe("showingAsSent", () => {
	const sent = { tag: "Patient 12" };

	it("is false while a slide still has the tag - it shows as it is now", () => {
		expect(showingAsSent(sent, ["Patient 12"], tags)).toBe(false);
	});

	it("is true once no slide has it", () => {
		expect(showingAsSent(sent, ["Patient 12"], tags.filter((t) => t.tag !== "Patient 12"))).toBe(true);
		expect(showingAsSent(sent, ["Patient 12"], [{ tag: "Patient 12", slideIds: [] }])).toBe(true);
	});

	it("is true before the tags have loaded, so the sent slides show straight away", () => {
		expect(showingAsSent(sent, ["Patient 12"], [])).toBe(true);
	});

	it("is false once the filter's moved on from that tag alone", () => {
		expect(showingAsSent(sent, [], [])).toBe(false);
		expect(showingAsSent(sent, ["Patient 12", "H&E"], [])).toBe(false);
		expect(showingAsSent(sent, ["H&E"], [])).toBe(false);
	});

	it("is false with nothing sent", () => {
		expect(showingAsSent(null, ["Patient 12"], [])).toBe(false);
	});
});

describe("slidesText and toggledId", () => {
	it("says one slide, and more with a comma", () => {
		expect(slidesText(1)).toBe("1 slide");
		expect(slidesText(1200)).toBe("1,200 slides");
	});

	it("adds one that isn't there and takes out one that is", () => {
		expect(toggledId(["a"], "b")).toEqual(["a", "b"]);
		expect(toggledId(["a", "b"], "a")).toEqual(["b"]);
	});
});

describe("changeLine", () => {
	it("says who did what to which tag", () => {
		expect(changeLine({ userName: "Alice", what: "delete tag", tags: ["Patient 12"], slideIds: ["001", "002"] })).toBe(
			"Alice deleted Patient 12, 2 slides",
		);
		expect(changeLine({ userName: "Alice", what: "add tags", tags: ["H&E"], slideIds: ["001"] })).toBe("Alice tagged slides with H&E, 1 slide");
	});

	it("joins a rename's two tags with and", () => {
		expect(changeLine({ userName: "Bob", what: "rename tag", tags: ["A", "B"], slideIds: [] })).toBe("Bob renamed A and B");
	});

	it("says a tag when it isn't known, and a change it doesn't know as it came", () => {
		expect(changeLine({ userName: "Bob", what: "something new", tags: [], slideIds: [] })).toBe("Bob something new a tag");
	});
});

describe("slideTagApi", () => {
	const store = "http://store";

	function respond(status: number, body?: unknown, headers: Record<string, string> = {}) {
		// A new one each call - a body can only be read once.
		return vi.fn().mockImplementation(
			async () => new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers }),
		);
	}

	it("posts the slides and tags to add, and hands back every tag and the change set", async () => {
		const fetch = respond(200, tags, { "Change-Set-Id": "cs-1" });
		const answer = await slideTagApi(fetch, store).add(["001"], ["H&E"]);

		expect(answer).toEqual({ tags, changeSet: "cs-1" });
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe("http://store/slidetags/add");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body)).toEqual({ slideIds: ["001"], tags: ["H&E"] });
		expect(init.headers).toEqual({ "Content-Type": "application/json" });
	});

	it("has no change set when nothing changed", async () => {
		expect((await slideTagApi(respond(200, tags), store).add(["001"], ["H&E"])).changeSet).toBeNull();
	});

	it("renames, deletes and takes off with the tag in the body, not the address", async () => {
		const fetch = respond(200, []);
		const api = slideTagApi(fetch, store);
		await api.rename("a/b", "c");
		await api.deleteTag("a/b");
		await api.remove(["001"], ["a/b"]);

		expect(fetch.mock.calls.map(([url]) => url)).toEqual([
			"http://store/slidetags/rename",
			"http://store/slidetags/delete",
			"http://store/slidetags/remove",
		]);
		expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ tag: "a/b", to: "c" });
		expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ tag: "a/b" });
	});

	it("pages the history", async () => {
		const fetch = respond(200, []);
		await slideTagApi(fetch, store).history(40, 20);
		expect(fetch.mock.calls[0][0]).toBe("http://store/slidetags/history?skip=40&take=20");
	});

	it("says what the store said on a 400 or 409, apostrophes and all", async () => {
		const putBack = slideTagApi(respond(409, '"There\\u0027s nothing to put back"'), store).restore("cs");
		await expect(putBack).rejects.toBeInstanceOf(SlideTagError);
		await expect(putBack).rejects.toThrow("There's nothing to put back");
	});

	it("says the tag's gone on a 404, and its own message for anything else", async () => {
		await expect(slideTagApi(respond(404), store).rename("a", "b")).rejects.toThrow("No slide has that tag any more");
		await expect(slideTagApi(respond(500, "boom"), store).list()).rejects.toThrow("Couldn't load the tags");
	});
});
