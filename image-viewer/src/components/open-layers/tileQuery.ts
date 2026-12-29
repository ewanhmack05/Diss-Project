// What the tiler last said each slide's files were. Tiles are kept for a day by
// address, so without it in there, a slide that's been replaced shows old tiles
// mixed in with new ones.
const versions = new Map<string, string>();

function rememberVersion(slideId: string, version: string | undefined): void {
	if (version) versions.set(slideId, version);
	else versions.delete(slideId);
}

// Goes on the end of a tile's address. smooth is the smooth edges setting (see
// smoothEdges.ts), a different address each way so the browser never shows one
// setting's kept tiles for the other. Every view of a slide has to ask for a tile
// the same way, or it's fetched again for each.
function tileQuery(slideId: string, smooth = false): string {
	const version = versions.get(slideId);
	const parts = [...(version ? [`v=${encodeURIComponent(version)}`] : []), ...(smooth ? ["smooth=true"] : [])];
	return parts.length > 0 ? `?${parts.join("&")}` : "";
}

export { rememberVersion, tileQuery };
