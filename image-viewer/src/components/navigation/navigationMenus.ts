import type { MenuItem } from "../panel/menuItems";
import type { Step } from "./navigation";

// The usual objectives.
const MAGNIFICATIONS = [5, 10, 20, 40];
const ANGLES = [90, 180, 270];

interface MagnificationMenu {
	// What the slide was scanned at. Null when it doesn't say.
	scannedAt: number | null;
	// The view's resolution with the whole slide on screen, as far out as it goes.
	furthest: number;
	// The host's moving everyone, so your view stays on theirs.
	presenting: boolean;
	// Gets a view resolution - 1 is the slide's own pixels, all the detail there is.
	onGo: (resolution: number) => void;
}

function magnificationItems({ scannedAt, furthest, presenting, onGo }: MagnificationMenu): MenuItem[] {
	const steps =
		scannedAt === null
			? []
			: MAGNIFICATIONS.map((to) => ({ label: `Go to x${to}`, resolution: scannedAt / to })).filter(({ resolution }) => resolution >= 1 && resolution <= furthest);
	return (steps.length > 0 ? steps : [{ label: "Go to full detail", resolution: 1 }]).map(({ label, resolution }) => ({
		label,
		disabled: presenting,
		onSelect: () => onGo(resolution),
	}));
}

// The magnification above the overview.
function zoomLabelItems({ onWhole, onCopy, ...menu }: MagnificationMenu & { onWhole: () => void; onCopy: () => void }): MenuItem[] {
	return [
		{ label: "Zoom out to the whole slide", disabled: menu.presenting, onSelect: onWhole },
		...magnificationItems(menu),
		{ label: "Copy magnification", onSelect: onCopy },
	];
}

function rotationItems(presenting: boolean, onTurn: (degrees: number) => void): MenuItem[] {
	return ANGLES.map((degrees) => ({ label: `Turn to ${degrees}°`, disabled: presenting, onSelect: () => onTurn(degrees) }));
}

// One of the screening arrows. Half leaves an overlap, where a click goes edge to edge.
function arrowItems([across, up]: Step, presenting: boolean, onPan: (step: Step) => void): MenuItem[] {
	return [{ label: "Half a screen this way", disabled: presenting, onSelect: () => onPan([across / 2, up / 2]) }];
}

export { arrowItems, magnificationItems, rotationItems, zoomLabelItems };
