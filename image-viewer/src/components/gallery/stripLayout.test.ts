import { describe, expect, it } from "vitest";
import galleryCss from "./GalleryPanel.css?raw";
import toolbarCss from "../toolbar/Toolbar.css?raw";

// The declarations of the rule with exactly this selector.
function rule(css: string, selector: string): string {
	const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = bare.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
	if (!match) throw new Error(`No rule for ${selector}`);
	return match[1];
}

// Docked along the top or bottom, the strip's scrollbar is how you get along
// 200 slides. It was cut off by the bottom of the panel (fixed 8em pictures
// plus the scrollbar didn't fit), sat under the arrow ribbon, and the toolbar's
// buttons stuck up over it. The browser checks are in playback's gallery scene;
// these keep the rules that fixed it from being undone.
describe("horizontal gallery strip", () => {
	it("sizes docked pictures to what's left over the scrollbar", () => {
		expect(rule(galleryCss, ".gallery--docked .gallery-strip--horizontal .gallery-strip-list")).toMatch(/container-type:\s*size/);
		const thumb = rule(galleryCss, ".gallery--docked .gallery-strip--horizontal .gallery-thumb");
		expect(thumb).toMatch(/100cqh/);
		expect(thumb).toMatch(/var\(--strip-scrollbar\)/);
		expect(thumb).not.toMatch(/\b8em\b/);
	});

	it("only fixes the picture size when docked down the side", () => {
		expect(rule(galleryCss, ".gallery--docked .gallery-strip--vertical .gallery-thumb")).toMatch(/height:\s*8em/);
	});

	// The ribbon used to float over the bottom of the pictures, and had to be
	// kept above the scrollbar by hand. In the flow it can't cover either.
	it("keeps the arrow ribbon out of the way of the pictures and scrollbar", () => {
		expect(rule(galleryCss, ".gallery-strip--horizontal")).toMatch(/--strip-scrollbar:\s*\d+px/);
		expect(rule(galleryCss, ".gallery-ribbon")).not.toMatch(/position:\s*absolute/);
		expect(rule(galleryCss, ".gallery-ribbon")).toMatch(/flex:\s*none/);
		// Along the top or bottom it's a column beside the strip, not a row under it.
		expect(rule(galleryCss, ".gallery--wide .gallery-strip")).toMatch(/flex-direction:\s*row/);
		expect(rule(galleryCss, ".gallery--wide .gallery-ribbon")).toMatch(/flex-direction:\s*column/);
	});

	it("scrolls sideways only", () => {
		const list = rule(galleryCss, ".gallery-strip--horizontal .gallery-strip-list");
		expect(list).toMatch(/overflow-x:\s*auto/);
		expect(list).toMatch(/overflow-y:\s*hidden/);
	});
});

// Floating, the filmstrip shows more slides at once: a longer panel than the
// usual 20em, smaller pictures than the 7em it had, and tighter gaps.
describe("floating filmstrip", () => {
	const em = (text: string) => Number(text.match(/([\d.]+)em/)?.[1]);

	it("gets a longer panel, kept inside the window", () => {
		const panel = rule(galleryCss, ".draggable-panel:not(.draggable-panel--docked):has(.gallery--strip-horizontal)");
		expect(em(panel)).toBeGreaterThanOrEqual(40);
		expect(panel).toMatch(/100vw/);
	});

	it("has smaller pictures and gaps", () => {
		expect(em(rule(galleryCss, ".gallery--strip-horizontal:not(.gallery--docked) .gallery-thumb"))).toBeLessThan(7);
		expect(em(rule(galleryCss, ".gallery--strip-horizontal:not(.gallery--docked) .gallery-strip-list"))).toBeLessThan(0.5);
	});
});

// Docked, cards run the way the edge does.
describe("docked cards", () => {
	it("are one row scrolling sideways along the top or bottom", () => {
		const list = rule(galleryCss, ".gallery--cards-row .gallery-cards");
		expect(list).toMatch(/flex-direction:\s*row/);
		expect(list).toMatch(/overflow-x:\s*auto/);
		expect(rule(galleryCss, ".gallery--cards-row .gallery-cards > li")).toMatch(/flex:\s*none/);
	});

	it("are a column down the side, picture on top", () => {
		expect(rule(galleryCss, ".gallery--cards-column .gallery-card")).toMatch(/flex-direction:\s*column/);
	});
});

describe("toolbar buttons", () => {
	// A button's em is the browser's button text size, not the bar's, so an em
	// height made them taller than the bar and they covered the bottom dock.
	it("are as tall as the bar, not an em height of their own", () => {
		expect(rule(toolbarCss, ".toolbar-button")).toMatch(/height:\s*100%/);
	});
});
