// Where things are on the wheel. Angles in degrees, 0 straight up and going
// clockwise, as the screen sees it (y down).

const SLOT_DEGREES = 360 / 8;

function angleOf(dx: number, dy: number): number {
	const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
	return (degrees + 360) % 360;
}

// Which wedge a point dx, dy from the centre is in. Each wedge is centred on
// its direction, so slot 0 runs from -22.5 to 22.5. Inside the hub it's none,
// so a press that doesn't move picks nothing. Past the rim still counts, the
// way a flick past the edge does on a game's wheel.
function slotAt(dx: number, dy: number, hubRadius: number, slotCount = 8): number | null {
	if (Math.hypot(dx, dy) < hubRadius) return null;
	const size = 360 / slotCount;
	return Math.floor(((angleOf(dx, dy) + size / 2) % 360) / size);
}

// The middle of a wedge, radius r out from the centre.
function slotPoint(slot: number, r: number, slotCount = 8): { x: number; y: number } {
	const radians = ((slot * 360) / slotCount) * (Math.PI / 180);
	return { x: Math.sin(radians) * r, y: -Math.cos(radians) * r };
}

// SVG path for one wedge, centred on 0, 0. A small gap either side keeps the
// wedges apart.
function wedgePath(slot: number, inner: number, outer: number, slotCount = 8, gapDegrees = 1.5): string {
	const size = 360 / slotCount;
	const from = slot * size - size / 2 + gapDegrees / 2;
	const to = slot * size + size / 2 - gapDegrees / 2;
	const at = (degrees: number, r: number) => {
		const radians = (degrees * Math.PI) / 180;
		return `${(Math.sin(radians) * r).toFixed(2)} ${(-Math.cos(radians) * r).toFixed(2)}`;
	};
	return `M ${at(from, inner)} L ${at(from, outer)} A ${outer} ${outer} 0 0 1 ${at(to, outer)} L ${at(to, inner)} A ${inner} ${inner} 0 0 0 ${at(from, inner)} Z`;
}

// Moves the centre in so the whole wheel is on screen, margin clear of the
// edges. A screen too small for it gets it centred.
function placeWheel(x: number, y: number, radius: number, width: number, height: number, margin = 8): { x: number; y: number } {
	const fit = (value: number, size: number) => {
		const low = radius + margin;
		const high = size - radius - margin;
		return low > high ? size / 2 : Math.min(high, Math.max(low, value));
	};
	return { x: fit(x, width), y: fit(y, height) };
}

export { SLOT_DEGREES, angleOf, slotAt, slotPoint, wedgePath, placeWheel };
