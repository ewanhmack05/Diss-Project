import { createContext, useContext, useState, type ReactNode } from "react";
import type Map from "ol/Map";
import type { Extent } from "ol/extent";
import type { Navigator } from "../components/navigation/navigation";
import type { Look, Uncovered } from "../components/viewed-areas/viewedMask";

// The slide that's on the map. A new one each time the slide changes, as each
// slide has its own view with its own zoom limits.
interface SlideMap {
	map: Map;
	extent: Extent;
	objectivePower: number | null;
	// The magnification above the overview.
	zoomLabel: HTMLElement | null;
}

// The 3D view, for whatever moves it or wants to know what it shows. Places
// are the map's coordinates, on the slice that shows (SliceContext's shownSlice).
interface BlockMap extends Navigator {
	// What it's drawn on.
	element: HTMLElement;
	// How far round the block the camera is and how far above it, in degrees.
	angles: () => { degrees: number; tilt: number };
	turnTo: (degrees: number, tilt: number) => void;
	// Back to how it opens.
	reset: () => void;
	centreOn: (x: number, y: number) => void;
	// The part of the slice that's on screen, as its corners. Empty for none.
	footprint: () => [number, number][];
	// What counts towards viewed areas, at this many slide pixels to a screen
	// pixel or closer. Null when nothing's that close.
	look: (furthest: number, uncovered: () => Uncovered) => Look | null;
}

interface SlideMapContextValue {
	slideMap: SlideMap | null;
	setSlideMap: (slideMap: SlideMap | null) => void;
	// Null in 2D, and in 3D until the slices are in.
	block: BlockMap | null;
	setBlock: (block: BlockMap | null) => void;
}

const SlideMapContext = createContext<SlideMapContextValue | null>(null);

// For a panel that moves the map or the block. MapNode and VolumeView put them here.
function SlideMapContextProvider({ children }: { children: ReactNode }) {
	const [slideMap, setSlideMap] = useState<SlideMap | null>(null);
	const [block, setBlock] = useState<BlockMap | null>(null);
	return <SlideMapContext.Provider value={{ slideMap, setSlideMap, block, setBlock }}>{children}</SlideMapContext.Provider>;
}

function useSlideMapContext(): SlideMapContextValue {
	const context = useContext(SlideMapContext);
	if (!context) {
		throw new Error("useSlideMapContext must be used within a SlideMapContextProvider");
	}
	return context;
}

export { SlideMapContextProvider, useSlideMapContext };
export type { BlockMap, SlideMap };
