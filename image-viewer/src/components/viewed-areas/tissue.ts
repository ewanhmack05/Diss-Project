// Which cells of a brightfield slide have tissue in them, and how much of it
// has been viewed. Anything doubtful counts as tissue: glass taken for tissue
// only leaves the number a bit low, but tissue taken for glass would have it
// say 100% with some never viewed.

// Out of 255. Glass has next to no colour. Lower than the 3D view's cut-off
// (see tissueAlpha), which loses the pale tissue on slide 003.
const TISSUE_COLOUR = 8;
// Ink, pigment and grey stains haven't much colour either, but glass is bright.
const TISSUE_DARKER_THAN = 180;

function isTissue(red: number, green: number, blue: number): boolean {
	const max = Math.max(red, green, blue);
	if (max < TISSUE_DARKER_THAN) return true;
	return ((max - Math.min(red, green, blue)) / max) * 255 > TISSUE_COLOUR;
}

// rgba is a picture of the slide with one pixel to a cell.
function tissueCells(rgba: Uint8ClampedArray): Uint8Array {
	const tissue = new Uint8Array(rgba.length / 4);
	for (let i = 0; i < tissue.length; i++) {
		if (isTissue(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])) tissue[i] = 1;
	}
	return tissue;
}

// Null when there's no tissue to go by. Never rounds up to 100%, or down to 0%.
function viewedTissuePercent(seen: Uint8Array, tissue: Uint8Array): string | null {
	let cells = 0;
	let viewed = 0;
	for (let i = 0; i < tissue.length; i++) {
		if (!tissue[i]) continue;
		cells++;
		viewed += seen[i];
	}
	if (cells === 0) return null;
	const percent = Math.floor((viewed / cells) * 100);
	return `${percent === 0 && viewed > 0 ? "<1" : percent}%`;
}

export { isTissue, tissueCells, viewedTissuePercent };
