import { annotations } from "./annotations.js";
import { collections } from "./collections.js";
import { cellCounter } from "./counts.js";
import * as solo from "./solo.js";
import * as together from "./together.js";
import * as gallery from "./gallery.js";
import * as depth from "./depth.js";
import { workflow } from "./workflow.js";

export { SLIDE } from "./helpers.js";
export { DEMO_TAGS } from "./gallery.js";

// cast says who's in it. Anyone who isn't sam or jo starts on a blank page, not signed in.
// joinsLater gives the first the whole frame until the second's needed.
export const SCENES = [
	{ name: "map-navigation", title: "Moving round the slide, and the overview map", cast: ["sam"], run: solo.mapNavigation },
	{ name: "annotations", title: "Annotations - every shape, the Saved list, picking many, and groups", cast: ["sam"], run: annotations },
	{ name: "cell-counter", title: "Cell Count - every way of counting, saved counts, and groups", cast: ["sam"], run: cellCounter },
	{ name: "navigation", title: "Navigation - magnification, rotation and slide screening", cast: ["sam"], run: solo.navigation },
	{ name: "ruler", title: "Ruler - measuring, and what to do with a measurement", cast: ["sam"], run: solo.ruler },
	{ name: "image-adjustments", title: "Adjustments - every slider and everything presets do", cast: ["sam"], run: solo.imageAdjustments },
	{ name: "collections", title: "Collections - on the map, import and export, history and rollback", cast: ["sam"], run: collections },
	{ name: "user", title: "User - signing in, account, preferences, the shortcut wheel, signing out", cast: ["visitor"], run: solo.user },
	{ name: "tab-docking", title: "Panels - floating, every edge, sharing, closing", cast: ["sam"], run: solo.tabDocking },
	{ name: "depth", title: "A volume - slices, shapes and counts on a slice, the 3D block, a marker", cast: ["sam"], run: depth.depthAlone },
	{ name: "gallery", title: "Gallery - moving between slides, filmstrip, docking, being asked first", cast: ["sam"], run: gallery.galleryAlone },
	{
		name: "collaboration",
		title: "Collaboration - working live, follow and present, then links, roles, collisions and ending",
		cast: ["sam", "jo"],
		run: together.collaboration,
	},
	{ name: "counting-together", title: "Comparison counts and shared counts", cast: ["sam", "jo"], run: together.countingTogether },
	{ name: "messaging", title: "Messages - annotations, counts, an area, an invite and the session's chat", cast: ["sam", "jo"], run: together.messaging },
	{ name: "sending", title: "Sending what's picked, a group of annotations and a whole collection", cast: ["sam", "jo"], run: together.sending },
	{ name: "guests", title: "Guests - joining without an account", cast: ["sam", "guest"], run: together.guests },
	{
		name: "gallery-together",
		title: "Gallery with two people - who's where, an invite to another slide, leaving the room, going after someone",
		cast: ["sam", "jo"],
		run: gallery.galleryTogether,
	},
	{
		name: "workflow",
		title: "A whole case - one pathologist's first look through a liver, then a second joining to review it live",
		cast: ["sam", "jo"],
		joinsLater: true,
		minSeconds: 240,
		run: workflow,
	},
];
