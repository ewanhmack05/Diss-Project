import { afterEach, describe, expect, it } from "vitest";
import { tileUrl } from "../messages/previewTiles";
import { loadSlideDetails, slideAddress, slideProblem } from "./slideDetails";
import { rememberVersion } from "./tileQuery";

const answering = (status: number, body: unknown) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;
const problemWith = (fetchFn: typeof fetch) => loadSlideDetails("/tiler", "Case 12", fetchFn).catch((error: unknown) => slideProblem(error, "Case 12"));

describe("loadSlideDetails", () => {
	afterEach(() => rememberVersion("Case 12", undefined));

	it("asks for a slide whatever's in its name", async () => {
		expect(slideAddress("/tiler", "Case 12")).toBe("/tiler/slides/Case%2012");
		let asked: unknown;
		await loadSlideDetails("/tiler", "a/b #1", (async (url: unknown) => {
			asked = url;
			return new Response("{}");
		}) as typeof fetch);
		expect(asked).toBe("/tiler/slides/a%2Fb%20%231");
	});

	it("puts the version it's told in the tiles' addresses, and takes it out for a tiler with none", async () => {
		const tile = { z: 1, x: 0, y: 0 };
		await loadSlideDetails("/tiler", "Case 12", answering(200, { version: "a1b2c3" }));
		expect(tileUrl("/tiler", "Case 12", tile)).toBe("/tiler/slides/Case%2012/TileGroup0/1-0-0.jpg?v=a1b2c3");
		expect(tileUrl("/tiler", "Case 12", tile, undefined, true)).toContain("?v=a1b2c3&smooth=true");
		await loadSlideDetails("/tiler", "Case 12", answering(200, {}));
		expect(tileUrl("/tiler", "Case 12", tile)).toBe("/tiler/slides/Case%2012/TileGroup0/1-0-0.jpg");
	});

	it("says what's really wrong", async () => {
		expect(await problemWith(() => Promise.reject(new TypeError("Failed to fetch")))).toBe("Couldn't reach the tile server");
		expect(await problemWith(answering(404, ""))).toBe('There\'s no slide called "Case 12"');
		expect(await problemWith(answering(503, ""))).toBe("The tile server isn't ready yet");
		expect(await problemWith(answering(500, ""))).toBe('The tile server couldn\'t open "Case 12" (500)');
		expect(await problemWith(answering(200, "<html>"))).toBe("Something other than the tile server answered");
	});

	it("doesn't blame the tile server for the map", () => {
		expect(slideProblem(new TypeError("no WebGL"), "003")).toBe('Couldn\'t show "003": no WebGL');
	});
});
