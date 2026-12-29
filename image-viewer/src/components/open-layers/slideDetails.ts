import type { Slice } from "../depth/slices";
import { rememberVersion } from "./tileQuery";

interface SlideMetadata {
	width: number;
	height: number;
	tileSize: number;
	objectivePower: number | null;
	mppX: number | null;
	mppY: number | null;
	kind?: "brightfield" | "fluorescence" | null;
	// Missing from a tiler from before volumes - see readSlices.
	slices?: Slice[];
	defaultSlice?: number;
	sectionMicrons?: number | null;
	// See tileQuery. Missing from an older tiler.
	version?: string;
}

// Why a slide couldn't be loaded, in words for whoever's looking at it.
class SlideProblem extends Error {}

function slideAddress(tilerUrl: string, slideId: string): string {
	return `${tilerUrl}/slides/${encodeURIComponent(slideId)}`;
}

async function loadSlideDetails(tilerUrl: string, slideId: string, fetchFn: typeof fetch = fetch): Promise<SlideMetadata> {
	let response: Response;
	try {
		response = await fetchFn(slideAddress(tilerUrl, slideId));
	} catch {
		throw new SlideProblem("Couldn't reach the tile server");
	}
	if (response.status === 404) throw new SlideProblem(`There's no slide called "${slideId}"`);
	if ([502, 503, 504].includes(response.status)) throw new SlideProblem("The tile server isn't ready yet");
	if (!response.ok) throw new SlideProblem(`The tile server couldn't open "${slideId}" (${response.status})`);
	const details = (await response.json().catch(() => {
		throw new SlideProblem("Something other than the tile server answered");
	})) as SlideMetadata;
	rememberVersion(slideId, details.version);
	return details;
}

// Anything else went wrong here, building the map, and says so.
function slideProblem(error: unknown, slideId: string): string {
	if (error instanceof SlideProblem) return error.message;
	return `Couldn't show "${slideId}": ${error instanceof Error ? error.message : String(error)}`;
}

export { loadSlideDetails, slideAddress, slideProblem };
export type { SlideMetadata };
