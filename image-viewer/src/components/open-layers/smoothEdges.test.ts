import { expect, it } from "vitest";
import { afterLoad } from "../../choicePreference";
import { SMOOTH_EDGES } from "./smoothEdges";

it("stays off for someone who's never picked", () => {
	expect(afterLoad(SMOOTH_EDGES, null, null).value).toBe("off");
});
