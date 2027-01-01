import { describe, expect, it } from "vitest";
import mapCss from "./MapNode.css?raw";
import presenceCss from "./presence/PresenceList.css?raw";
import appSource from "../App.tsx?raw";

// The declarations of the rule with exactly this selector.
function rule(css: string, selector: string): string {
	const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
	const start = bare.search(new RegExp(`(?:^|\\})\\s*${selector.replace(/\./g, "\\.")}\\s*\\{`));
	if (start < 0) throw new Error(`No rule for ${selector}`);
	return bare.slice(bare.indexOf("{", start) + 1, bare.indexOf("}", bare.indexOf("{", start)));
}

// Docked panels are drawn over the map, so anything in one of its corners has
// to step aside for both edges it's against. The minimap didn't, and a panel
// docked on the right hid it.
describe("what's in the map's corners", () => {
	it.each([
		["minimap", mapCss, ".map-node .ol-overviewmap", ["top", "right"]],
		["zoom buttons", mapCss, ".map-node .ol-zoom", ["top", "left"]],
		["scale bar", mapCss, ".map-node .ol-scalebar", ["bottom", "right"]],
		["names", presenceCss, ".presence-list", ["top", "left"]],
	])("keeps the %s clear of docked panels", (_, css, selector, sides) => {
		for (const side of sides) expect(rule(css, selector)).toMatch(new RegExp(`\\b${side}:[^;]*var\\(--dock-${side}-inset`));
	});

	it("is told how deep each edge is", () => {
		for (const side of ["top", "bottom", "left", "right"]) expect(appSource).toContain(`"--dock-${side}-inset": insetFor("${side}")`);
	});
});
