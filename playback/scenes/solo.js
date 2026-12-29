// One person, one video per part of the viewer.
import { arc } from "../lib/motion.js";
import { PASSWORD, PEOPLE } from "../lib/people.js";
import {
	answerToast,
	around,
	closePanel,
	dragPanel,
	drawTwoClick,
	expect,
	MIDDLE,
	more,
	retype,
	rightClick,
	row,
	slideTo,
	tab,
	TISSUE,
} from "./helpers.js";

export async function mapNavigation({ sam }) {
	const page = sam.page;
	const scale = page.locator('.ol-scale-bar, .ol-scale-line, [class*="scale"]').first();
	await sam.caption("Moving round the slide");

	await sam.caption("Scroll to zoom, into wherever the pointer is", 700);
	const before = await scale.textContent();
	await sam.zoomAt(TISSUE, 1);
	await expect(scale).not.toHaveText(before);
	sam.did("map-wheel-zoom");
	sam.did("map-scale-bar");

	await sam.caption("Drag to pan", 500);
	await sam.drag([around(MIDDLE, 200, 80), around(MIDDLE, -150, -60)], { stepsEach: 30 });
	await sam.tiles();
	await sam.drag([around(MIDDLE, -150, -60), around(MIDDLE, 200, 80)], { stepsEach: 30 });
	await sam.tiles();
	sam.did("map-pan");

	await sam.caption("Or the + and - buttons", 500);
	const zoomIn = page.locator(".ol-zoom-in");
	const zoomOut = page.locator(".ol-zoom-out");
	await sam.click(zoomIn, 800);
	await sam.click(zoomIn, 800);
	await sam.tiles();
	await sam.click(zoomOut, 800);
	await sam.tiles();
	sam.did("map-zoom-buttons");

	await sam.caption("Double click zooms in", 400);
	const beforeDouble = await scale.textContent();
	await sam.moveTo(MIDDLE);
	await page.mouse.dblclick(MIDDLE.x, MIDDLE.y);
	await sam.pause(900);
	await sam.tiles();
	await expect(scale).not.toHaveText(beforeDouble);
	sam.did("map-double-click");

	await sam.caption("Shift and drag a box to zoom straight to it", 400);
	await sam.click(zoomOut, 700);
	await sam.click(zoomOut, 700);
	await sam.tiles();
	const beforeBox = await scale.textContent();
	await page.keyboard.down("Shift");
	await sam.drag([around(MIDDLE, -120, -80), around(MIDDLE, 120, 80)], { stepsEach: 22 });
	await page.keyboard.up("Shift");
	await sam.pause(800);
	await sam.tiles();
	await expect(scale).not.toHaveText(beforeBox);
	sam.did("map-shift-zoom");

	await sam.caption("Once the map has been clicked, arrow keys pan, and + and - zoom", 500);
	await sam.clickAt(MIDDLE);
	await sam.tiles();
	await sam.pause(400);
	const clip = { x: 500, y: 150, width: 600, height: 500 };
	const beforeKeys = await sam.pixels(clip);
	for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown"]) {
		await page.keyboard.press(key);
		await sam.pause(320);
	}
	await sam.tiles();
	expect(beforeKeys.equals(await sam.pixels(clip))).toBe(false);
	const beforePlus = await page.locator(".ol-overviewmap-zoom").textContent();
	await page.keyboard.press("+");
	await sam.pause(800);
	await sam.tiles();
	await expect(page.locator(".ol-overviewmap-zoom")).not.toHaveText(beforePlus);
	await page.keyboard.press("-");
	await sam.pause(800);
	await sam.tiles();
	await expect(page.locator(".ol-overviewmap-zoom")).toHaveText(beforePlus);
	sam.did("map-keyboard");

	const box = page.locator(".ol-overviewmap-box");

	await sam.caption("The overview map shows where you are", 900);
	const overview = page.locator(".ol-overviewmap");
	await expect(overview).toBeVisible();
	sam.did("map-overview");

	await sam.caption("It grows when the pointer is over it", 300);
	const small = await page.locator(".ol-overviewmap-map").boundingBox();
	await sam.hover(page.locator(".ol-overviewmap-map"));
	await expect.poll(async () => (await page.locator(".ol-overviewmap-map").boundingBox()).width).toBeGreaterThan(small.width);
	await sam.pause(900);
	sam.did("map-overview-hover");

	await sam.caption("Click it to go straight there", 300);
	const map = await page.locator(".ol-overviewmap-map").boundingBox();
	const startBox = await box.boundingBox();
	await sam.clickAt({ x: map.x + map.width * 0.3, y: map.y + map.height * 0.7 });
	await sam.pause(1200);
	await sam.tiles();
	const movedBox = await box.boundingBox();
	expect(Math.hypot(movedBox.x - startBox.x, movedBox.y - startBox.y)).toBeGreaterThan(3);
	sam.did("map-overview-jump");

	await sam.caption("The magnification above it has a menu", 300);
	const zoomLabel = page.locator(".ol-overviewmap-zoom");
	await rightClick(sam, zoomLabel, "Go to x10");
	await sam.pause(900);
	await sam.tiles();
	await expect(zoomLabel).toHaveText(/^x10(\.0)?$/);
	sam.did("map-zoom-menu");

	await sam.caption("The eye shades what you've already looked at closely", 500);
	await sam.click(sam.button("Viewed areas"));
	await sam.click(sam.button("Whole slide"), 1200);
	await expect(page.locator(".viewed-areas-tissue")).toHaveText(/\d.*%/);
	await sam.pause(1800);
	await sam.click(sam.button("Whole slide"), 700);
	await sam.click(sam.button("Viewed areas"), 700);
	await expect(page.locator(".viewed-areas-tissue")).toHaveCount(0);
	sam.did("map-viewed-areas");

	await sam.caption("And it folds away", 300);
	const toggle = page.getByLabel("Toggle overview map");
	await sam.click(toggle, 900);
	await expect(overview).toHaveClass(/ol-collapsed/);
	await sam.click(toggle, 900);
	await expect(overview).not.toHaveClass(/ol-collapsed/);
	sam.did("map-overview-toggle");

	await sam.caption("Alt+Shift and drag turns the slide", 500);
	await page.keyboard.down("Alt");
	await page.keyboard.down("Shift");
	await sam.drag(arc({ x: 800, y: 430 }, 220, -20, 40, 20), { stepsEach: 2, stepMs: 18 });
	await page.keyboard.up("Shift");
	await page.keyboard.up("Alt");
	await sam.pause(900);
	sam.did("map-drag-rotate");

	await sam.caption("Fullscreen, from the toolbar or the F key", 600);
	const fullscreen = () => page.evaluate(() => Boolean(document.fullscreenElement));
	await sam.click(page.locator('[title="Toggle fullscreen (F)"]'), 900);
	await expect.poll(fullscreen).toBe(true);
	await page.keyboard.press("f");
	await expect.poll(fullscreen).toBe(false);
	await sam.pause(700);
	sam.did("map-fullscreen");
}

export async function tabDocking({ sam }) {
	const page = sam.page;
	const { width, height } = page.viewportSize();
	await sam.caption("Panels float, or dock to any edge of the window");
	await sam.tool("Measure distance");
	await sam.tool("Navigation");
	await sam.tool("Adjustments");

	await sam.caption("Move a floating panel by its title", 500);
	await dragPanel(sam, "Navigation", { x: 800, y: 300 });
	await dragPanel(sam, "Ruler", { x: 860, y: 340 });
	sam.did("panel-float");

	await sam.caption("Clicking one brings it to the front", 500);
	const layer = (title) => sam.panel(title).evaluate((panel) => Number(panel.style.zIndex));
	await sam.click(sam.panel("Navigation").locator(".draggable-panel-header"), 800);
	expect(await layer("Navigation")).toBeGreaterThan(await layer("Ruler"));
	sam.did("panel-front");

	await sam.caption("Drag to the left edge to dock it", 500);
	await dragPanel(sam, "Adjustments", { x: 8, y: height / 2 });
	await expect(page.locator(".draggable-panel--docked-left")).toHaveCount(1);
	sam.did("dock-left");

	await sam.caption("Then the right", 500);
	await dragPanel(sam, "Navigation", { x: width - 8, y: height / 2 });
	await expect(page.locator(".draggable-panel--docked-right")).toHaveCount(1);
	sam.did("dock-right");

	await sam.caption("Two on one edge share it", 500);
	await dragPanel(sam, "Ruler", { x: width - 8, y: height - 200 });
	await expect(page.locator(".draggable-panel--docked-right")).toHaveCount(2);
	sam.did("dock-share");
	await sam.pause(800);

	await sam.caption("Pull one away and it floats again", 500);
	await dragPanel(sam, "Adjustments", { x: width / 2, y: height / 2 });
	await expect(page.locator(".draggable-panel--docked-left")).toHaveCount(0);
	sam.did("dock-undock");

	await sam.caption("The top edge lays it out wide", 500);
	await dragPanel(sam, "Adjustments", { x: width / 2, y: 6 });
	await expect(page.locator(".draggable-panel--docked-top")).toHaveCount(1);
	sam.did("dock-top");
	await sam.pause(800);

	await sam.caption("And the bottom", 500);
	await dragPanel(sam, "Adjustments", { x: width / 2, y: height - 60 });
	await expect(page.locator(".draggable-panel--docked-bottom")).toHaveCount(1);
	sam.did("dock-bottom");
	await sam.pause(800);

	await sam.caption("Closing the bottom one gives its space back to the sides", 500);
	await dragPanel(sam, "Ruler", { x: 8, y: 300 });
	await expect(page.locator(".draggable-panel--docked-left")).toHaveCount(1);
	const bottomOf = async (selector) => {
		const box = await page.locator(selector).first().boundingBox();
		return box.y + box.height;
	};
	const toolbarTop = (await page.locator(".toolbar").boundingBox()).y;
	const scaleBar = ".ol-scalebar";
	const raised = await bottomOf(scaleBar);
	expect(await bottomOf(".dock-edge--right:not(.dock-edge--probe)")).toBeLessThan(toolbarTop - 100);
	await sam.pause(800);
	await closePanel(sam, "Adjustments");
	await expect(sam.panel("Adjustments")).toHaveCount(0);
	await expect.poll(() => bottomOf(".dock-edge--right:not(.dock-edge--probe)")).toBeCloseTo(toolbarTop, 0);
	await expect.poll(() => bottomOf(".dock-edge--left:not(.dock-edge--probe)")).toBeCloseTo(toolbarTop, 0);
	expect(await bottomOf(scaleBar)).toBeGreaterThan(raised + 100);
	await sam.pause(1200);
	sam.did("dock-close-fills");

	await sam.caption("Open it again and it goes back where it was", 500);
	await sam.tool("Adjustments");
	await expect(page.locator(".draggable-panel--docked-bottom")).toHaveCount(1);
	await expect.poll(() => bottomOf(".dock-edge--right:not(.dock-edge--probe)")).toBeLessThan(toolbarTop - 100);
	await sam.pause(1000);
	sam.did("dock-reopen");

	await sam.caption("Close from the panel, or its toolbar button", 500);
	await closePanel(sam, "Adjustments");
	await expect(sam.panel("Adjustments")).toHaveCount(0);
	await sam.tool("Navigation");
	await expect(sam.panel("Navigation")).toHaveCount(0);
	await sam.tool("Measure distance");
	await expect(sam.panel("Ruler")).toHaveCount(0);
	sam.did("panel-close");
	await sam.pause(700);

	await sam.caption("Docking leaves a panel as it was - same tab, same half-typed search", 500);
	await sam.tool("Collections");
	await sam.click(sam.panel("Collections").getByRole("button", { name: "History", exact: true }));
	await sam.tool("Gallery");
	const gallerySearch = sam.panel("Gallery").getByRole("searchbox");
	await sam.type(gallerySearch, "liver");
	const stillThere = async () => {
		await expect(sam.panel("Collections").getByRole("button", { name: "History", exact: true })).toHaveAttribute("aria-pressed", "true");
		await expect(gallerySearch).toHaveValue("liver");
	};
	// Each edge and back to floating, then one sharing with the other.
	for (const to of [
		{ x: 8, y: height / 2 },
		{ x: width / 2, y: 6 },
		{ x: width - 8, y: height / 2 },
		{ x: width / 2, y: height - 60 },
		{ x: width / 2, y: height / 2 },
	]) {
		await dragPanel(sam, "Collections", to);
		await stillThere();
	}
	await dragPanel(sam, "Collections", { x: width - 8, y: height / 2 });
	await dragPanel(sam, "Gallery", { x: width - 8, y: height - 200 });
	await expect(page.locator(".draggable-panel--docked-right")).toHaveCount(2);
	await stillThere();
	sam.did("dock-keeps-place");
	await sam.pause(800);
	await closePanel(sam, "Collections");
	await closePanel(sam, "Gallery");

	// A top dock is wide and short, so each panel has to lay itself out sideways.
	// Gallery and Depth do it in their own videos.
	for (const [tool, title] of [
		["Annotations", "Annotations"],
		["Cell Count", "Cell Count"],
		["Navigation", "Navigation"],
		["Measure distance", "Ruler"],
		["Adjustments", "Adjustments"],
		["Collaboration", "Collaboration"],
		["Collections", "Collections"],
		["Messages", "Messages"],
		["User", "User"],
	]) {
		// Said first, or the last one's caption is still up while this one opens.
		await sam.caption(`${title}, across the top`, 0);
		await sam.tool(tool);
		await dragPanel(sam, title, { x: width / 2, y: 6 }, 6);
		const docked = page.locator(".draggable-panel--docked-top");
		await expect(docked).toHaveCount(1);
		const dockedAt = Date.now();
		await expect(docked.locator(".draggable-panel-title")).toHaveText(title);
		expect((await docked.boundingBox()).width).toBe(width);
		// Five seconds on screen, measured from the video. The drop settling before
		// this line and the click after it take the other 1.5.
		const close = sam.button(`Close ${title}`);
		await sam.moveTo(await sam.center(close));
		await sam.pause(Math.max(0, 3500 - (Date.now() - dockedAt)));
		await sam.click(close, 0);
		await expect(docked).toHaveCount(0);
	}
	sam.did("dock-top-every-tab");
	await sam.pause(500);
}

export async function navigation({ sam }) {
	const page = sam.page;
	const zoomLabel = page.locator(".ol-overviewmap-zoom");
	await sam.caption("Navigation: zoom, turn and move by exact amounts");
	await sam.tool("Navigation");
	const panel = sam.panel("Navigation");

	await sam.caption("Magnification, on a slider", 500);
	const whole = await zoomLabel.textContent();
	await sam.zoomAt(TISSUE, 1);
	const magnification = panel.getByRole("slider", { name: "Magnification" });
	const { min, max } = await magnification.evaluate((input) => ({ min: Number(input.min), max: Number(input.max) }));
	await slideTo(sam, magnification, min + (max - min) * 0.55);
	await sam.tiles();
	await expect(zoomLabel).not.toHaveText(whole);
	await sam.pause(700);
	sam.did("nav-zoom-slider");

	await sam.caption("or typed", 500);
	await retype(sam, panel.getByLabel("Magnification, times"), "10");
	await page.keyboard.press("Enter");
	await sam.pause(900);
	await sam.tiles();
	await expect(zoomLabel).toHaveText(/^x10(\.0)?$/);
	sam.did("nav-zoom-typed");

	await sam.caption("Or pick one from a right-click", 500);
	await rightClick(sam, magnification, "Go to x5");
	await sam.pause(900);
	await sam.tiles();
	await expect(zoomLabel).toHaveText(/^x5(\.0)?$/);
	sam.did("nav-zoom-menu");

	await sam.caption("Slide screening moves one whole screen at a time, so nothing's missed", 600);
	for (const way of ["right", "down", "left", "up"]) {
		await sam.seesChange(() => sam.press(`One screen ${way}`, panel), { x: 600, y: 160, width: 800, height: 600 });
		await sam.pause(500);
		await sam.tiles();
	}
	await rightClick(sam, sam.button("One screen left", panel), "Half a screen this way");
	await sam.pause(900);
	await sam.tiles();
	sam.did("nav-screens");

	await sam.caption("Straight to the middle of the slide", 500);
	await sam.press("Middle of the slide", panel);
	await sam.pause(900);
	await sam.tiles();
	sam.did("nav-middle");

	await sam.caption("Back to the whole slide", 500);
	await sam.press("Reset magnification", panel);
	await sam.pause(900);
	await sam.tiles();
	await expect(zoomLabel).toHaveText(whole);
	sam.did("nav-zoom-reset");

	await sam.caption("Rotation: quick buttons", 500);
	const degrees = panel.getByRole("spinbutton", { name: "Degrees" });
	await sam.press("+15°", panel);
	await sam.press("+90°", panel);
	await sam.tiles();
	await expect(degrees).toHaveValue("105");
	await sam.press("-15°", panel);
	await sam.press("-90°", panel);
	await expect(degrees).toHaveValue("0");
	sam.did("rotate-buttons");
	await sam.press("+90°", panel);
	await sam.pause(700);

	await sam.caption("Drag the dial, and the slide turns with it");
	const dial = await panel.locator(".rotation-dial").boundingBox();
	await sam.drag(arc({ x: dial.x + dial.width / 2, y: dial.y + dial.height / 2 }, dial.width * 0.38, 0, 200, 40), { stepsEach: 2, stepMs: 20 });
	await sam.tiles();
	await expect(degrees).not.toHaveValue("90");
	sam.did("rotate-dial");

	await sam.caption("The slider");
	await slideTo(sam, panel.getByRole("slider", { name: "Rotation" }), 300);
	await sam.tiles();
	sam.did("rotate-slider");

	await sam.caption("Or type an exact angle");
	// Selected first - the box reads 0 when empty, so clearing it then typing gives 045.
	await retype(sam, degrees, "45");
	await expect(degrees).toHaveValue("45");
	await sam.tiles();
	await sam.pause(800);
	sam.did("rotate-typed");

	await sam.caption("Reset turns it upright");
	await sam.press("Reset rotation", panel);
	await expect(degrees).toHaveValue("0");
	await sam.pause(900);
	sam.did("rotate-reset");

	await sam.caption("Reset all does the lot at once");
	await sam.press("+15°", panel);
	await sam.zoomAt(TISSUE, 1);
	await sam.press("Reset all", panel);
	await sam.pause(900);
	await expect(degrees).toHaveValue("0");
	await expect(zoomLabel).toHaveText(whole);
	sam.did("nav-reset-all");
}

export async function ruler({ sam }) {
	const page = sam.page;
	await sam.caption("Ruler: click two points to measure a real distance");
	await sam.zoomAt(TISSUE, 1);
	await sam.tool("Measure distance");
	const panel = sam.panel("Ruler");
	const readout = panel.locator(".ruler-readout");
	const rows = panel.locator(".ruler-list li");
	await expect(readout).toHaveCount(0);

	await drawTwoClick(sam, around(MIDDLE, -200, -120), around(MIDDLE, 180, 60));
	await expect(readout).toHaveText(/\d.*(µm|mm)/);
	const first = await readout.textContent();
	await sam.pause(1200);
	sam.did("ruler-measure");

	await sam.caption("The next one takes its place on the slide, and both stay in the list");
	await drawTwoClick(sam, around(MIDDLE, 240, 120), around(MIDDLE, 240, -160));
	await expect(readout).not.toHaveText(first);
	const second = await readout.textContent();
	await expect(rows).toHaveCount(2);
	await sam.pause(1000);
	sam.did("ruler-replace");

	await sam.caption("Click one to see it again");
	await sam.click(panel.getByLabel(`Show ${first} on the map`));
	await expect(readout).toHaveText(first);
	await sam.pause(900);
	sam.did("ruler-recent");

	await sam.caption("Hide line takes it off the slide");
	await sam.press("Hide line", panel);
	await expect(readout).toHaveCount(0);
	await sam.pause(700);
	sam.did("ruler-hide");

	await sam.caption("Zoom to it");
	await sam.zoomAt({ x: 1300, y: 200 }, 1);
	await more(sam, panel, `More options for ${second}`, "Zoom to it");
	await sam.pause(1200);
	await sam.tiles();
	await expect(readout).toHaveText(second);
	sam.did("ruler-zoom");

	await sam.caption("Copy the distance");
	await more(sam, panel, `More options for ${second}`, "Copy distance");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(second);
	await sam.pause(900);
	sam.did("ruler-copy");

	await sam.caption("Remove one");
	await more(sam, panel, `More options for ${first}`, "Remove");
	await expect(rows).toHaveCount(1);
	sam.did("ruler-remove");

	await sam.caption("Or keep one as an annotation");
	await more(sam, panel, `More options for ${second}`, "Convert to annotation");
	const annotations = sam.panel("Annotations");
	await expect(annotations.locator(".gl-group-name", { hasText: "Measurements" }).or(row(annotations, second)).first()).toBeVisible({ timeout: 10_000 });
	await expect(rows).toHaveCount(0);
	await sam.pause(1500);
	await closePanel(sam, "Annotations");
	sam.did("ruler-convert");

	await sam.caption("Clear all empties the list");
	await drawTwoClick(sam, around(MIDDLE, -150, -60), around(MIDDLE, 60, 120));
	await drawTwoClick(sam, around(MIDDLE, -40, -150), around(MIDDLE, 200, -120));
	await expect(rows).toHaveCount(2);
	await more(sam, panel, "More ruler options", "Clear all");
	await expect(rows).toHaveCount(0);
	await sam.pause(700);
	sam.did("ruler-clear");
}

export async function imageAdjustments({ sam }) {
	const page = sam.page;
	await sam.caption("Image adjustments: change how the slide looks, and keep it as a preset");
	await sam.zoomAt(TISSUE, 1);
	await sam.tool("Adjustments");
	const panel = sam.panel("Adjustments");
	const slider = (key) => panel.locator(`#adjustments-${key}`);
	const value = (key) => panel.locator(`output[for="adjustments-${key}"]`);
	const settings = [
		["brightness", 0.25, "0.00"],
		["contrast", 0.4, "0.00"],
		["gamma", 1.4, "1.00"],
		["red", 1.4, "1.00"],
		["green", 0.8, "1.00"],
		["blue", 0.7, "1.00"],
	];

	for (const [key, target, start] of settings) {
		await slideTo(sam, slider(key), target);
		await expect(value(key)).not.toHaveText(start);
	}
	await sam.pause(900);
	sam.did("adjust-sliders");

	await sam.caption("Right-click a slider to put just that one back, or copy its value");
	await rightClick(sam, slider("blue"), "Reset to 1.00");
	await expect(value("blue")).toHaveText("1.00");
	await rightClick(sam, slider("red"), "Copy value");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await value("red").textContent());
	await sam.pause(700);
	sam.did("adjust-slider-menu");

	await sam.caption("Saved as a preset");
	await sam.type(panel.getByLabel("Preset name"), "High contrast");
	await sam.press("Save", panel);
	const presets = panel.locator(".adjustments-list li");
	await expect(presets.filter({ hasText: "High contrast" })).toBeVisible({ timeout: 10_000 });
	const saved = await value("contrast").textContent();
	sam.did("adjust-preset-save");

	await sam.caption("Reset takes it back to the slide as it is");
	await sam.press("Reset all sliders", panel);
	await expect(value("contrast")).toHaveText("0.00");
	await sam.pause(1100);
	sam.did("adjust-reset");

	await sam.caption("Apply brings the preset back in one click");
	await sam.press("Apply High contrast", panel);
	await expect(value("contrast")).toHaveText(saved);
	await sam.pause(1200);
	sam.did("adjust-preset-apply");

	await sam.caption("Update saves new values over it");
	await slideTo(sam, slider("contrast"), 0.1);
	const changed = await value("contrast").textContent();
	await more(sam, panel, "More options for High contrast", "Update from sliders");
	await sam.pause(700);
	await sam.press("Reset all sliders", panel);
	await sam.press("Apply High contrast", panel);
	await expect(value("contrast")).toHaveText(changed);
	await sam.pause(900);
	sam.did("adjust-preset-update");

	await sam.caption("Rename it");
	await more(sam, panel, "More options for High contrast", "Rename…");
	await sam.type(page.getByLabel("New preset name"), "Soft contrast");
	await sam.press("Rename", page.locator(".pn-menu"));
	await expect(presets.filter({ hasText: "Soft contrast" })).toBeVisible({ timeout: 8000 });
	sam.did("adjust-preset-rename");

	await sam.caption("Save it to this image, and everyone who opens the slide has it");
	await more(sam, panel, "More options for Soft contrast", "Save to this image");
	await expect(panel.getByText("This image", { exact: true })).toBeVisible({ timeout: 8000 });
	const both = presets.filter({ hasText: "Soft contrast" });
	await expect(both).toHaveCount(2);
	await sam.pause(1300);
	sam.did("adjust-preset-image");

	await sam.caption("Deleting has an undo, in case it was the wrong one");
	const deleteFirst = async () => {
		await sam.click(both.first().getByRole("button", { name: "More options for Soft contrast" }));
		await sam.pause(400);
		await sam.click(page.getByRole("menuitem", { name: "Delete preset" }));
	};
	await deleteFirst();
	await expect(both).toHaveCount(1, { timeout: 8000 });
	await answerToast(sam, "Preset deleted", "Undo");
	await expect(both).toHaveCount(2, { timeout: 8000 });
	sam.did("adjust-preset-undo");
	await deleteFirst();
	await expect(both).toHaveCount(1, { timeout: 8000 });
	await deleteFirst();
	await expect(both).toHaveCount(0, { timeout: 8000 });
	await sam.pause(800);
	sam.did("adjust-preset-delete");
}

// Everything it changes is put back, as this one starts signed out and so isn't
// reset first.
export async function user({ visitor }, { url }) {
	const page = visitor.page;
	const logIn = async (person) => {
		await page.locator("#username").waitFor();
		await visitor.type(page.locator("#username"), person.username);
		await visitor.type(page.locator("#password"), PASSWORD, 90);
		await visitor.click(page.locator("#kc-login"));
		await page.locator("[data-testid=toolbar]").waitFor({ timeout: 20_000 });
		await visitor.tiles();
	};

	await page.goto(`${url}/`);
	await visitor.caption("Signing in, through Keycloak", 600);
	await logIn(PEOPLE.sam);
	visitor.did("account-sign-in");

	await visitor.caption("Who you are is in the User panel, at the right of the bar", 500);
	await visitor.tool("User");
	const panel = visitor.panel("User");
	const name = panel.locator(".user-panel-name");
	await expect(name).toHaveText("Sam Reid");
	await visitor.pause(1000);
	visitor.did("user-details");

	await visitor.caption("Edit the name everyone else sees", 500);
	for (const [first, shown] of [
		["Samantha", "Samantha Reid"],
		["Sam", "Sam Reid"],
	]) {
		await visitor.press("Edit details", panel);
		await retype(visitor, panel.getByLabel("First name"), first);
		await visitor.press("Save", panel);
		await expect(name).toHaveText(shown, { timeout: 10_000 });
		await visitor.pause(800);
	}
	visitor.did("user-edit");

	const choice = (group, option) => panel.getByRole("group", { name: group }).getByRole("button", { name: option, exact: true });
	const choose = async (group, option) => {
		await visitor.click(choice(group, option), 900);
		await expect(choice(group, option)).toHaveAttribute("aria-pressed", "true");
	};

	await visitor.caption("Preferences are saved to the account. The theme", 500);
	const background = () => panel.evaluate((element) => getComputedStyle(element).backgroundColor);
	const dark = await background();
	await choose("Theme", "Light");
	await expect.poll(background).not.toBe(dark);
	await visitor.pause(1200);
	await choose("Theme", "System");
	await choose("Theme", "Dark");
	await expect.poll(background).toBe(dark);
	visitor.did("user-theme");

	await visitor.caption("The gallery as cards, or a filmstrip", 500);
	await choose("Gallery", "Filmstrip");
	await visitor.tool("Gallery");
	await expect(page.locator(".gallery-tile").first()).toBeVisible();
	await visitor.pause(1400);
	await visitor.tool("Gallery");
	await choose("Gallery", "Cards");
	visitor.did("user-gallery");

	await visitor.caption("Messages in one column, or the list and the chat side by side", 500);
	await choose("Messages", "Expanded");
	await visitor.tool("Messages");
	await expect(visitor.panel("Messages")).toBeVisible();
	await visitor.pause(1400);
	await closePanel(visitor, "Messages");
	await choose("Messages", "Compact");
	visitor.did("user-messages");

	await visitor.caption("And smooth edges, which rounds off the blocky edge of the scan", 500);
	await choose("Smooth edges", "On");
	await visitor.tiles();
	await visitor.pause(1500);
	await choose("Smooth edges", "Off");
	await visitor.tiles();
	visitor.did("user-smooth-edges");

	await visitor.caption("Right-click the slide for the shortcut wheel", 500);
	const wheel = page.getByRole("menu", { name: "Shortcut wheel" });
	const at = { x: 1000, y: 430 };
	const openWheel = async () => {
		await visitor.moveTo(at);
		await page.mouse.click(at.x, at.y, { button: "right" });
		await expect(wheel).toBeVisible();
		await visitor.pause(1300);
	};
	await openWheel();
	await visitor.clickAt(around(at, 80, 0));
	await expect(wheel).toHaveCount(0);
	await expect(visitor.panel("Annotations").or(visitor.panel("Adjustments")).or(visitor.panel("Ruler")).first()).toBeVisible();
	await visitor.pause(1000);
	visitor.did("wheel-open");
	for (const title of ["Annotations", "Adjustments", "Ruler"]) if (await visitor.panel(title).count()) await closePanel(visitor, title);

	await visitor.caption("The Wheel tab says what each slot does", 500);
	await visitor.click(tab(panel, "Wheel"));
	const slots = panel.locator(".wheel-settings-slots select");
	await expect(slots).toHaveCount(8);
	const before = await slots.first().inputValue();
	await visitor.choose(slots.first(), "panel:collections");
	await visitor.pause(900);
	await openWheel();
	await visitor.caption("Keys 1 to 8 pick from it too", 400);
	await page.keyboard.press("1");
	await expect(visitor.panel("Collections")).toBeVisible();
	await visitor.pause(1000);
	await closePanel(visitor, "Collections");
	visitor.did("wheel-slots");

	await visitor.caption("Back to the defaults", 500);
	await visitor.press("Back to the defaults", panel);
	await expect(slots.first()).toHaveValue(before);
	await visitor.pause(900);
	visitor.did("wheel-reset");
	await visitor.click(tab(panel, "Account"));

	await visitor.caption("The documentation opens in its own tab", 500);
	const docs = page.context().waitForEvent("page");
	await visitor.click(panel.getByRole("link", { name: "Documentation" }));
	const opened = await docs;
	await expect(opened.locator("h1").first()).toBeVisible({ timeout: 15_000 });
	await visitor.pause(700);
	await opened.close();
	visitor.did("user-docs");

	await visitor.caption("Change password goes to Keycloak's own page for it", 500);
	await visitor.press("Change password", panel);
	await expect(page.locator("#password-new").or(page.locator("#password"))).toBeVisible({ timeout: 15_000 });
	await visitor.pause(1800);
	await page.goto(`${url}/`);
	await page.locator("[data-testid=toolbar]").waitFor({ timeout: 20_000 });
	await visitor.tiles();
	visitor.did("user-password");

	await visitor.caption("Switch user asks for the password again - the icon picks another account", 500);
	if (!(await panel.isVisible())) await visitor.tool("User");
	await visitor.press("Switch user", panel);
	const another = page.locator("#reset-login");
	await expect(another).toBeVisible({ timeout: 15_000 });
	await visitor.pause(1300);
	await visitor.click(another);
	await logIn(PEOPLE.jo);
	await visitor.tool("User");
	await expect(name).toContainText("Jo Bell", { timeout: 8000 });
	await visitor.pause(1100);
	visitor.did("account-switch");

	await visitor.caption("Sign out ends it", 500);
	await visitor.press("Sign out", panel);
	await expect(page.locator("[data-testid=toolbar]")).toHaveCount(0, { timeout: 15_000 });
	await visitor.pause(1500);
	visitor.did("account-sign-out");
}
