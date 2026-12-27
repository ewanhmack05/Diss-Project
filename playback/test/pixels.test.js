import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { nuclei, region } from "../lib/pixels.js";

function image(width, height, paint = () => [0, 0, 0]) {
	const png = new PNG({ width, height });
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const at = (y * width + x) * 4;
			const [r, g, b] = paint(x, y);
			png.data[at] = r;
			png.data[at + 1] = g;
			png.data[at + 2] = b;
			png.data[at + 3] = 255;
		}
	}
	return PNG.sync.write(png);
}

const AREA = { x: 2, y: 1, width: 2, height: 2 };

test("cuts out the right pixels, row by row", () => {
	const out = region(
		image(5, 4, (x, y) => [x, y, 9]),
		AREA,
	);
	assert.deepEqual([...out], [2, 1, 9, 255, 3, 1, 9, 255, 2, 2, 9, 255, 3, 2, 9, 255]);
});

test("a change inside the area shows", () => {
	const before = region(image(5, 4), AREA);
	const after = region(
		image(5, 4, (x, y) => (x === 3 && y === 2 ? [1, 0, 0] : [0, 0, 0])),
		AREA,
	);
	assert.equal(before.equals(after), false);
});

test("a change outside it doesn't, so a caption or toast can't pass a check", () => {
	const before = region(image(5, 4), AREA);
	const after = region(
		image(5, 4, (x, y) => (x === 0 || y === 3 ? [255, 255, 255] : [0, 0, 0])),
		AREA,
	);
	assert.equal(before.equals(after), true);
});

test("an area off the edge of the screenshot is an error, not a short compare", () => {
	assert.throws(() => region(image(5, 4), { x: 4, y: 0, width: 2, height: 2 }), /outside/);
	assert.throws(() => region(image(5, 4), { x: 0, y: 3, width: 2, height: 2 }), /outside/);
});

test("nothing asks the browser for a clipped screenshot - it flashes grey on video", () => {
	const root = join(dirname(fileURLToPath(import.meta.url)), "..");
	const files = [
		join(root, "record.js"),
		...["lib", "scenes"].flatMap((dir) =>
			readdirSync(join(root, dir))
				.filter((file) => file.endsWith(".js"))
				.map((file) => join(root, dir, file)),
		),
	];
	for (const file of files) {
		assert.doesNotMatch(readFileSync(file, "utf8"), /screenshot\(\s*\{[^}]*clip/, file);
	}
});

test("finds the dark blue blobs, biggest first, and not what's red, pale or tiny", () => {
	const inside = (x, y, left, top, size) => x >= left && x < left + size && y >= top && y < top + size;
	const paint = (x, y) => {
		if (inside(x, y, 5, 5, 6) || inside(x, y, 40, 20, 9)) return [80, 50, 110];
		if (inside(x, y, 60, 40, 9)) return [100, 20, 30];
		if (inside(x, y, 20, 40, 2)) return [80, 50, 110];
		return [170, 100, 150];
	};
	const area = { x: 0, y: 0, width: 80, height: 60 };
	assert.deepEqual(nuclei(region(image(80, 60, paint), area), area.width), [
		{ x: 44, y: 24 },
		{ x: 8, y: 8 },
	]);
});

test("finds nuclei under a yellow tint, once told to allow for it", () => {
	const area = { x: 0, y: 0, width: 40, height: 20 };
	const paint = (x, y) => (x >= 5 && x < 11 && y >= 5 && y < 11 ? [100, 63, 90] : [157, 94, 121]);
	const pixels = region(image(40, 20, paint), area);
	assert.deepEqual(nuclei(pixels, area.width), []);
	assert.deepEqual(nuclei(pixels, area.width, { bluer: -25 }), [{ x: 8, y: 8 }]);
});

test("two nuclei too close to tell apart count once", () => {
	const area = { x: 0, y: 0, width: 40, height: 20 };
	const paint = (x, y) => (y >= 5 && y < 11 && ((x >= 5 && x < 11) || (x >= 13 && x < 19)) ? [80, 50, 110] : [170, 100, 150]);
	assert.equal(nuclei(region(image(40, 20, paint), area), area.width).length, 1);
	assert.equal(nuclei(region(image(40, 20, paint), area), area.width, { apart: 4 }).length, 2);
});
