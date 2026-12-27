import { PNG } from "pngjs";

// The pixels of one area of a screenshot. Screenshot the whole page and cut it
// here - asking the browser for a clipped screenshot makes the page flash grey
// for a frame in the recording, 22 times in 19 seconds when measured, against
// none for whole page ones.
export function region(png, { x, y, width, height }) {
	const { data, width: fullWidth, height: fullHeight } = PNG.sync.read(png);
	if (x < 0 || y < 0 || x + width > fullWidth || y + height > fullHeight) {
		throw new Error(`${width}x${height} at ${x},${y} is outside the ${fullWidth}x${fullHeight} screenshot`);
	}
	const out = Buffer.alloc(width * height * 4);
	for (let row = 0; row < height; row++) {
		const start = ((y + row) * fullWidth + x) * 4;
		data.copy(out, row * width * 4, start, start + width * 4);
	}
	return out;
}

// The middle of each nucleus in an area from region(), in H&E: the blobs that
// are dark and bluer than the pink round them. Biggest first, none within apart
// pixels of another. x and y are from the area's top left. bluer is how much
// bluer than red one has to be, below 0 under a yellow tint like a count's box.
export function nuclei(pixels, width, { darkest = 110, bluer = 0, smallest = 20, apart = 14 } = {}) {
	const height = pixels.length / 4 / width;
	const stained = (i) => pixels[i * 4] < darkest && pixels[i * 4 + 2] - pixels[i * 4] > bluer;
	const seen = new Uint8Array(width * height);
	const blobs = [];
	for (let start = 0; start < seen.length; start++) {
		if (seen[start] || !stained(start)) continue;
		seen[start] = 1;
		const blob = [start];
		for (const i of blob) {
			const x = i % width;
			for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
				if (next < 0 || next >= seen.length || seen[next] || !stained(next)) continue;
				seen[next] = 1;
				blob.push(next);
			}
		}
		if (blob.length < smallest) continue;
		const mean = (of) => Math.round(blob.reduce((sum, i) => sum + of(i), 0) / blob.length);
		blobs.push({ x: mean((i) => i % width), y: mean((i) => Math.floor(i / width)), size: blob.length });
	}
	const kept = [];
	for (const blob of blobs.sort((a, b) => b.size - a.size)) {
		if (kept.every((other) => Math.hypot(other.x - blob.x, other.y - blob.y) >= apart)) kept.push(blob);
	}
	return kept.map(({ x, y }) => ({ x, y }));
}
