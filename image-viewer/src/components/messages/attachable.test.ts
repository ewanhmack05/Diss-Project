import { describe, expect, it } from "vitest";
import { annotationText, cellCountText, matching, sendMenuItems, staged, type SendMenuState } from "./attachable";

const everything: SendMenuState = { hasCollection: true, canInvite: true, annotationGroups: 2, cellCountGroups: 1 };

describe("sendMenuItems", () => {
	it("offers everything that can be sent, in order", () => {
		expect(sendMenuItems(everything).map((item) => item.id)).toEqual([
			"area",
			"annotations",
			"annotationGroups",
			"cellCounts",
			"cellCountGroups",
			"collection",
			"tags",
			"invite",
		]);
		expect(sendMenuItems(everything).every((item) => item.off === null)).toBe(true);
	});

	it("only offers an invite to someone hosting, outside the session's own chat", () => {
		expect(sendMenuItems({ ...everything, canInvite: false }).some((item) => item.id === "invite")).toBe(false);
	});

	it("says why groups can't be picked when there are none", () => {
		const items = sendMenuItems({ ...everything, annotationGroups: 0, cellCountGroups: 0 });
		expect(items.find((item) => item.id === "annotationGroups")?.off).toBe("No annotation groups here yet");
		expect(items.find((item) => item.id === "cellCountGroups")?.off).toBe("No cell count groups here yet");
		expect(items.find((item) => item.id === "annotations")?.off).toBeNull();
	});

	it("leaves the area and tags when nothing's open, and says why the rest can't be picked", () => {
		const items = sendMenuItems({ ...everything, hasCollection: false });
		const off = Object.fromEntries(items.map((item) => [item.id, item.off]));
		expect(off.area).toBeNull();
		expect(off.tags).toBeNull();
		for (const id of ["annotations", "annotationGroups", "cellCounts", "cellCountGroups", "collection"]) {
			expect(off[id]).toBe("Nothing's open to send from yet");
		}
	});
});

describe("annotationText", () => {
	it("is the label when there is one", () => {
		expect(annotationText({ label: "  Lump ", shape: "circle", createdByName: "Alice" })).toBe("Lump");
	});

	it("is the shape and who drew it without one", () => {
		expect(annotationText({ label: "", shape: "rectangle", createdByName: "Alice" })).toBe("Rectangle by Alice");
		expect(annotationText({ label: " ", shape: "freehand" })).toBe("Freehand");
	});
});

describe("cellCountText", () => {
	it("says how many cells", () => {
		expect(cellCountText({ label: "Mitoses", count: 1, createdByName: "Bob" })).toBe("Mitoses - 1 cell");
		expect(cellCountText({ label: "", count: 1234, createdByName: "Bob" })).toBe("Count by Bob - 1,234 cells");
		expect(cellCountText({ label: "", count: 0 })).toBe("Cell count - 0 cells");
	});
});

describe("staged", () => {
	it("stages each the same way Send where it's saved does", () => {
		expect(staged.annotation({ id: "a1", label: "" })).toEqual({ label: "this annotation", pick: { kind: "annotations", ids: ["a1"] } });
		expect(staged.annotationGroup({ id: "g1", name: "Tumour" })).toEqual({ label: "Group: Tumour", pick: { kind: "group", id: "g1" } });
		expect(staged.cellCount({ id: "c1", label: "Mitoses" })).toEqual({ label: "Mitoses", pick: { kind: "cellCount", id: "c1" } });
		expect(staged.cellCountGroup({ id: "cg1", name: "Hot spots" })).toEqual({ label: "Group: Hot spots", pick: { kind: "cellCountGroup", id: "cg1" } });
		expect(staged.collection("Mine")).toEqual({ label: "All of Mine", pick: { kind: "collection" } });
		expect(staged.collection(null).label).toBe("Everything in this collection");
		expect(staged.tag({ tag: "H&E", slideIds: ["001"] })).toEqual({ label: "Tag: H&E", slideTag: { tag: "H&E", slideIds: ["001"] } });
	});
});

describe("matching", () => {
	const names = ["Tumour margin", "Stroma", "tumour core"];

	it("keeps ones with every word, in any case", () => {
		expect(matching(names, "TUMOUR", (n) => n)).toEqual(["Tumour margin", "tumour core"]);
		expect(matching(names, "tumour  core", (n) => n)).toEqual(["tumour core"]);
	});

	it("keeps everything for an empty search", () => {
		expect(matching(names, "  ", (n) => n)).toEqual(names);
	});
});
