import { createContext, useContext, useState, type ReactNode } from "react";
import type Map from "ol/Map";
import type { Extent } from "ol/extent";

// The slide that's on the map. A new one each time the slide changes, as each
// slide has its own view with its own zoom limits.
interface SlideMap {
	map: Map;
	extent: Extent;
	objectivePower: number | null;
	// The magnification above the overview.
	zoomLabel: HTMLElement | null;
}

interface SlideMapContextValue {
	slideMap: SlideMap | null;
	setSlideMap: (slideMap: SlideMap | null) => void;
}

const SlideMapContext = createContext<SlideMapContextValue | null>(null);

// For a panel that moves the map. MapNode puts it here.
function SlideMapContextProvider({ children }: { children: ReactNode }) {
	const [slideMap, setSlideMap] = useState<SlideMap | null>(null);
	return <SlideMapContext.Provider value={{ slideMap, setSlideMap }}>{children}</SlideMapContext.Provider>;
}

function useSlideMapContext(): SlideMapContextValue {
	const context = useContext(SlideMapContext);
	if (!context) {
		throw new Error("useSlideMapContext must be used within a SlideMapContextProvider");
	}
	return context;
}

export { SlideMapContextProvider, useSlideMapContext };
export type { SlideMap };
