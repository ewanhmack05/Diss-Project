// The two ends of Slices drawn, one bar with a handle at each end.

interface SliceRange {
	firstSlice: number;
	lastSlice: number;
}

type RangeHandle = "first" | "last";

// Moves one end to value, kept on the bar and never past the other end.
function moveHandle(range: SliceRange, handle: RangeHandle, value: number, count: number): SliceRange {
	const top = Math.max(0, count - 1);
	const clamped = Math.min(top, Math.max(0, Math.round(value)));
	return handle === "first"
		? { ...range, firstSlice: Math.min(clamped, range.lastSlice) }
		: { ...range, lastSlice: Math.max(clamped, range.firstSlice) };
}

// A press on the bar itself moves whichever end is closer. Level, it's the one
// that can actually move that way.
function nearestHandle(range: SliceRange, value: number): RangeHandle {
	const toFirst = Math.abs(value - range.firstSlice);
	const toLast = Math.abs(value - range.lastSlice);
	if (toFirst === toLast) return value < range.firstSlice ? "first" : "last";
	return toFirst < toLast ? "first" : "last";
}

// Both handles are native range inputs stacked on one bar, so only the top one
// can be grabbed where they sit together. Near the far end the first goes on
// top so it can be pulled back; anywhere else the last does, so it can be
// pulled out. The keyboard reaches both either way.
function handleOnTop(range: SliceRange, count: number): RangeHandle {
	return range.firstSlice === range.lastSlice && range.firstSlice > (count - 1) / 2 ? "first" : "last";
}

export { moveHandle, nearestHandle, handleOnTop };
export type { SliceRange, RangeHandle };
