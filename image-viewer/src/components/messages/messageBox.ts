// The box you write in: one line high, growing with what's typed up to this
// many lines, then it scrolls.
const MAX_LINES = 6;

// Its height in px, for browsers without field-sizing: content. textPx is the
// text's own height (scrollHeight less padding), edgesPx the padding and border
// top and bottom.
function messageBoxHeight(textPx: number, linePx: number, edgesPx: number, maxLines = MAX_LINES): number {
	return Math.min(Math.max(textPx, linePx), linePx * maxLines) + edgesPx;
}

export { MAX_LINES, messageBoxHeight };
