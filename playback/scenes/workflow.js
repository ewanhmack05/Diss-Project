// One case from opening the slide to agreeing on it: 47 sections of a mouse
// liver, first one pathologist alone, then a second joining to talk it through.
// Positions are for the "kliver" slide, which opens on its middle section.
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { nuclei } from "../lib/pixels.js";
import {
	activeTab,
	answerDialog,
	around,
	closePanel,
	dragPanel,
	drawPolygon,
	drawTwoClick,
	expect,
	group,
	groupCount,
	more,
	openPanel,
	openRow,
	retype,
	row,
	saveAnnotation,
	saveCount,
	savedTabButton,
	seesSaved,
	shape,
	slideTo,
	tab,
	tally,
	toast,
	unfold,
} from "./helpers.js";
import { openDepth } from "./depth.js";
import { slideInAddress } from "./gallery.js";

const LIVER = "kliver";
const SECTIONS = 47;
const MIDDLE_SECTION = 24;

// The whole slide in view: the forked vessel near the top. Zooming in here three
// steps puts everything below on screen.
const FORK = { wide: { x: 1010, y: 325 }, narrow: { x: 530, y: 325 } };

// Zoomed in on the fork, one person across the whole frame.
const FORKED_VESSEL = [
	[920, 205],
	[965, 215],
	[1005, 285],
	[1130, 125],
	[1168, 135],
	[1160, 195],
	[1050, 340],
	[965, 480],
	[912, 492],
	[925, 400],
	[955, 330],
].map(([x, y]) => ({ x, y }));
const ROUND_VEIN = { x: 1400, y: 592 };
const DARK_PATCH = { x: 1130, y: 318 };
const CLEAR_TISSUE = { x: 1254, y: 419 };

// The same place with the frame split in two.
const PATCH = { x: 650, y: 330 };
const PATCH_OUTLINE = [
	[618, 300],
	[650, 285],
	[700, 305],
	[694, 350],
	[655, 385],
	[610, 360],
].map(([x, y]) => ({ x, y }));

const FIRST_LOOK = joinPath(tmpdir(), "playback-first-look.geojson");

function depth(person) {
	return person.panel("Depth");
}

async function onSection(person, n) {
	await expect(depth(person).locator(".depth-slice-label")).toHaveText(`Slice ${n} of ${SECTIONS}`, { timeout: 10_000 });
	await person.tiles();
}

async function step(person, way, times, holdMs = 500) {
	for (let i = 0; i < times; i++) {
		await person.press(`${way} slice`, depth(person));
		await person.tiles();
		await person.pause(holdMs);
	}
}

// Real nuclei on screen in this area of a count's box, so a count lands on cells.
async function cellsIn(person, area, count) {
	await person.tiles();
	const found = nuclei(await person.pixels(area), area.width, { darkest: 120, bluer: -25, smallest: 80, apart: 24 });
	expect(found.length).toBeGreaterThanOrEqual(count);
	return found.slice(0, count).map(({ x, y }) => ({ x: x + area.x, y: y + area.y }));
}

// Left to right, the way someone works across a field.
async function countCells(person, cells) {
	for (const cell of [...cells].sort((a, b) => Math.floor(a.y / 45) - Math.floor(b.y / 45) || a.x - b.x)) {
		await person.clickAt(cell);
		await person.pause(120);
	}
}

async function openCase(sam) {
	await sam.caption("A new case: a mouse liver, cut into 47 sections. Sam takes the first look", 2200);
	await sam.tool("Gallery");
	const gallery = sam.panel("Gallery");
	await sam.type(gallery.getByLabel("Search slides by name"), LIVER);
	const card = gallery.locator(".gallery-card");
	await expect(card).toHaveCount(1);
	await sam.pause(700);
	await sam.click(card);
	await expect.poll(() => slideInAddress(sam), { timeout: 10_000 }).toBe(LIVER);
	await sam.tiles();
	await closePanel(sam, "Gallery");

	await sam.caption("First the whole section, then a pass across it closer in", 900);
	await sam.zoomAt({ x: 960, y: 430 }, 2);
	await sam.drag(
		[
			{ x: 1200, y: 560 },
			{ x: 900, y: 330 },
		],
		{ stepsEach: 40 },
	);
	await sam.tiles();
	await sam.pause(700);
	await sam.drag(
		[
			{ x: 800, y: 300 },
			{ x: 1150, y: 640 },
		],
		{ stepsEach: 40 },
	);
	await sam.tiles();
	await sam.pause(700);
	await sam.tool("Navigation");
	await sam.press("Reset all", sam.panel("Navigation"));
	await sam.tiles();
	await closePanel(sam, "Navigation");
}

async function throughTheSections(sam) {
	await sam.caption("The Depth tab moves through the sections, from the first cut to the last", 700);
	await openDepth(sam);
	await dragPanel(sam, "Depth", { x: 1580, y: 200 });
	await onSection(sam, MIDDLE_SECTION);
	const slider = depth(sam).getByRole("slider", { name: "Slice" });
	await slideTo(sam, slider, 0);
	await onSection(sam, 1);
	await sam.pause(700);
	await slideTo(sam, slider, SECTIONS - 1);
	await onSection(sam, SECTIONS);
	await sam.pause(700);
	await sam.press(`Back to slice ${MIDDLE_SECTION}`, depth(sam));
	await onSection(sam, MIDDLE_SECTION);

	await sam.caption("A forked vessel. Stepping through shows where it goes, section by section", 500);
	await sam.zoomAt(FORK.wide, 3);
	await step(sam, "Next", 4);
	await step(sam, "Previous", 4, 250);
	await onSection(sam, MIDDLE_SECTION);
}

async function adjust(sam) {
	await sam.caption("A little more contrast brings the nuclei out, kept as a preset for next time", 500);
	await sam.tool("Adjustments");
	const panel = sam.panel("Adjustments");
	await slideTo(sam, panel.locator("#adjustments-contrast"), 0.18);
	await slideTo(sam, panel.locator("#adjustments-gamma"), 0.9);
	await sam.type(panel.getByLabel("Preset name"), "Nuclei");
	await sam.press("Save", panel);
	await expect(panel.locator(".adjustments-list li").filter({ hasText: "Nuclei" })).toBeVisible({ timeout: 10_000 });
	await sam.pause(900);
	await sam.press("Reset all sliders", panel);
	await sam.pause(500);
	await closePanel(sam, "Adjustments");
}

async function measureAndMark(sam) {
	await sam.caption("How wide is this vein? The ruler gives it in real units", 500);
	await sam.tool("Measure distance");
	const ruler = sam.panel("Ruler");
	await drawTwoClick(sam, around(ROUND_VEIN, -58, 0), around(ROUND_VEIN, 56, 0));
	const width = ruler.locator(".ruler-readout");
	await expect(width).toHaveText(/\d.*(µm|mm)/);
	const measured = await width.textContent();
	await sam.pause(1500);
	await closePanel(sam, "Ruler");

	await sam.caption("Marking what matters: the vein, with its width in the notes", 500);
	await sam.tool("Annotations");
	const panel = sam.panel("Annotations");
	await sam.click(shape(panel, "Circle"));
	await drawTwoClick(sam, ROUND_VEIN, around(ROUND_VEIN, 82, 0));
	await saveAnnotation(sam, "Round vein", `${measured} across`);

	await sam.caption("The forked vessel, traced round", 300);
	await sam.click(shape(panel, "Polygon"));
	await drawPolygon(sam, FORKED_VESSEL);
	await saveAnnotation(sam, "Forked vessel");

	await sam.caption("And a darker patch beside it that Sam isn't sure about", 500);
	await sam.click(shape(panel, "Arrow"));
	await drawTwoClick(sam, around(DARK_PATCH, 150, -110), around(DARK_PATCH, 40, -25));
	await saveAnnotation(sam, "Darker patch", "A fold in the section, or real?");

	await sam.caption("The two vessels go in a group", 500);
	await sam.click(savedTabButton(panel, 3));
	await sam.click(tab(panel, "Groups"));
	await sam.press("Box", panel);
	await sam.clickAt(around(ROUND_VEIN, 0, 30));
	// Two clicks close together are a double click, which zooms.
	await sam.pause(1200);
	await sam.page.keyboard.down("Shift");
	await sam.clickAt({ x: 985, y: 360 });
	await sam.page.keyboard.up("Shift");
	await expect(panel.locator(".sel-count").first()).toHaveText("2 picked");
	await sam.type(panel.locator(".gm-new").getByLabel("New group name"), "Vessels");
	await sam.press("Make from 2 picked", panel);
	await expect(groupCount(panel, "Vessels")).toHaveText("2", { timeout: 8000 });
	await sam.pause(700);
	await closePanel(sam, "Annotations");
}

async function countNuclei(sam) {
	await sam.caption("Next, how dense the cells are. Counting nuclei inside a measured box", 500);
	// The box goes in the middle of the screen, so solid tissue has to be there.
	await sam.drag([CLEAR_TISSUE, { x: 960, y: 450 }], { stepsEach: 30 });
	await sam.tiles();
	await sam.tool("Cell Count");
	const panel = sam.panel("Cell Count");
	await sam.press("With region of interest", panel);
	await sam.choose(panel.getByLabel("Box size"), "250");
	await sam.press("Start counting", panel);
	await sam.pause(1200);
	await sam.tiles();
	await sam.press("Confirm placement", panel);
	const cells = await cellsIn(sam, { x: 700, y: 190, width: 520, height: 520 }, 18);
	await countCells(sam, cells);
	await expect(tally(panel)).toHaveText("18");
	await sam.pause(700);
	await sam.press("Stop counting", panel);
	await saveCount(sam, "Nuclei, section 24", "Darkest nuclei only");
	await closePanel(sam, "Cell Count");
}

async function block(sam) {
	const page = sam.page;
	await sam.caption("The same sections stacked back into a block, to see the shape of it in 3D", 500);
	await sam.press("3D", depth(sam));
	await expect(page.locator(".volume-view canvas")).toBeVisible({ timeout: 30_000 });
	await expect(page.locator(".volume-view-status")).toHaveCount(0, { timeout: 60_000 });
	await sam.pause(1500);
	const view = await page.locator(".volume-view").boundingBox();
	const middle = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
	await sam.drag([middle, around(middle, 240, -70), around(middle, 120, 40)], { stepsEach: 36 });
	await sam.pause(900);
	await sam.caption("Cut open, the vessels run on inside", 500);
	await sam.press("X", depth(sam));
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Where" }), 0.62);
	await sam.pause(900);
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Where" }), 0.52);
	await sam.pause(1800);
	await sam.press("2D", depth(sam));
	await expect(page.locator(".volume-view")).toHaveCount(0);
	await sam.tiles();
	await closePanel(sam, "Depth");
}

async function putInOrder(sam) {
	await sam.caption("Everything's saved as it's made. Sam names the collection, and exports a copy", 500);
	await sam.tool("Collections");
	const panel = sam.panel("Collections");
	await sam.click(tab(panel, "Collections"));
	const own = panel.getByRole("region", { name: "Your own" });
	const title = own.locator(".co-row-title");
	await more(sam, own, `More for ${await title.textContent()}`, "Rename");
	await retype(sam, panel.getByLabel("Collection name"), "Liver, first look");
	await sam.page.keyboard.press("Enter");
	await expect(title).toHaveText("Liver, first look", { timeout: 8000 });
	const download = sam.page.waitForEvent("download");
	await more(sam, own, "More for Liver, first look", "Export");
	await (await download).saveAs(FIRST_LOOK);
	await sam.pause(900);
	await sam.caption("Its history already has every step so far", 500);
	await sam.click(tab(panel, "History"));
	await expect(panel.locator(".co-list .pn-row-main").first()).toBeVisible({ timeout: 8000 });
	await sam.pause(2200);
	await closePanel(sam, "Collections");
}

async function both(sam, jo, samText, joText, holdMs = 150) {
	await sam.caption(`Sam: ${samText}`, 150, { keepOthers: true });
	await jo.caption(`Jo: ${joText}`, holdMs, { keepOthers: true });
}

async function say(person, words) {
	const box = person.panel("Messages").locator(".ms-input");
	await person.type(box, words, 35);
	await person.page.keyboard.press("Enter");
	await person.pause(500);
}

async function hears(person, words) {
	await expect(person.panel("Messages").locator(".ms-bubble", { hasText: words })).toBeVisible({ timeout: 10_000 });
	await person.pause(900);
}

async function openMessages(person) {
	await person.click(person.page.locator('.toolbar [title^="Messages"]'), 700);
	return person.panel("Messages");
}

async function openSessionChat(person) {
	const panel = await openMessages(person);
	// It opens on the last conversation, if there was one.
	const conversations = panel.getByRole("button", { name: /^Conversations/ });
	if (await conversations.isVisible()) await person.click(conversations);
	await person.click(panel.locator(".ms-session .ms-row"));
	return panel;
}

async function bringIn(sam, jo, makeRoom) {
	await sam.caption("That darker patch needs a second opinion. Sam starts a session", 700);
	await sam.tool("Collaboration");
	const samPanel = sam.panel("Collaboration");
	await sam.press("Start a session", samPanel);
	await sam.click(samPanel.getByLabel("Rename session"));
	await retype(sam, samPanel.getByLabel("Session name"), "Liver review");
	await sam.page.keyboard.press("Enter");
	await expect(samPanel.getByRole("heading", { name: "Liver review" })).toBeVisible({ timeout: 8000 });
	await sam.pause(700);

	await sam.caption("", 0);
	await makeRoom();
	await both(sam, jo, "finds Jo in Users, and invites them", "is on another slide, on their own machine", 1500);
	await sam.click(tab(samPanel, "Users"));
	await sam.click(samPanel.getByLabel("Invite Jo Bell to your session"));
	await expect(sam.panel("Messages").locator(".ms-card").filter({ hasText: "Liver review" })).toBeVisible({ timeout: 10_000 });
	await expect(toast(jo, "New message from Sam Reid")).toBeVisible({ timeout: 10_000 });
	await jo.pause(700);
	await closePanel(sam, "Messages");

	await both(sam, jo, "waits", "opens the message, and joins from it");
	const joMessages = await openMessages(jo);
	await jo.click(joMessages.locator(".ms-list .ms-row").filter({ hasText: "Sam Reid" }));
	await jo.click(joMessages.getByRole("button", { name: "Have a look" }));
	await jo.pause(1500);
	await jo.press(`Join session on slide ${LIVER}`);
	await expect.poll(() => slideInAddress(jo), { timeout: 10_000 }).toBe(LIVER);
	await jo.tiles();
	await expect(activeTab(samPanel, 2)).toBeVisible({ timeout: 15_000 });
	await closePanel(jo, "Messages");
}

async function shareFirstLook(sam, jo) {
	await both(sam, jo, "brings the first look into the session", "sees all of it arrive");
	await closePanel(sam, "Collaboration");
	await sam.tool("Collections");
	const panel = sam.panel("Collections");
	await sam.click(tab(panel, "Collections"));
	const chooser = sam.page.waitForEvent("filechooser");
	await more(sam, panel.getByRole("region", { name: "Sessions" }), "More for Liver review", "Import");
	await (await chooser).setFiles(FIRST_LOOK);
	await expect(panel.getByRole("heading", { name: "Import GeoJSON" })).toBeVisible({ timeout: 8000 });
	await sam.pause(1300);
	await sam.click(panel.locator(".co-foot .pn-btn-primary"));
	await jo.tool("Annotations");
	const joAnnotations = jo.panel("Annotations");
	await expect(savedTabButton(joAnnotations, 3)).toBeVisible({ timeout: 15_000 });
	await jo.click(savedTabButton(joAnnotations, 3));
	await unfold(jo, joAnnotations, "Vessels");
	await unfold(jo, joAnnotations, "Ungrouped");
	await jo.pause(1200);
	await closePanel(sam, "Collections");
}

async function showAround(sam, jo) {
	await both(sam, jo, "turns on Follow me, to show Jo round", "is taken along, zoom and all");
	const samPanel = await openPanel(sam, "Collaboration");
	await sam.click(tab(samPanel, "Session"));
	await sam.press("Follow me", samPanel);
	const following = jo.page.locator(".presence-chip--leading");
	await expect(following).toContainText("Following Sam Reid", { timeout: 10_000 });
	await closePanel(sam, "Collaboration");
	await sam.tool("Navigation");
	await sam.press("Reset all", sam.panel("Navigation"));
	await closePanel(sam, "Navigation");
	await sam.zoomAt(FORK.narrow, 3);
	await expect.poll(() => jo.zoomLevel(), { timeout: 10_000 }).toBe(await sam.zoomLevel());
	await jo.tiles();
	// Saved marks only show with this open, or Collections.
	await sam.tool("Annotations");
	await sam.pause(1200);

	await both(sam, jo, "steps through the sections by the patch", "goes through them too");
	for (const person of [jo, sam]) {
		await openDepth(person);
		await dragPanel(person, "Depth", { x: 780, y: 600 });
		await onSection(person, MIDDLE_SECTION);
	}
	await step(sam, "Next", 2, 700);
	await onSection(jo, MIDDLE_SECTION + 2);
	await jo.pause(700);
	await step(sam, "Previous", 3, 700);
	await onSection(jo, MIDDLE_SECTION - 1);
	await step(sam, "Next", 1, 700);
	await onSection(jo, MIDDLE_SECTION);

	await both(sam, jo, "carries on", "stops following, to look for themselves");
	await jo.click(following.getByRole("button", { name: "Stop" }));
	await expect(following).toContainText("Sam Reid is leading", { timeout: 8000 });
	const samAt = await sam.zoomLevel();
	await jo.zoomAt({ x: 655, y: 330 }, 1);
	await step(jo, "Next", 1, 900);
	await step(jo, "Previous", 1, 700);
	expect(await sam.zoomLevel()).toBe(samAt);
	await jo.pause(700);
	await closePanel(jo, "Depth");
	await closePanel(jo, "Annotations");
	return following;
}

async function talk(sam, jo) {
	await both(sam, jo, "asks in the session's chat", "answers", 300);
	await closePanel(sam, "Depth");
	await closePanel(sam, "Annotations");
	const samChat = await openSessionChat(sam);
	const joChat = await openSessionChat(jo);
	await say(sam, "Is this patch a fold, or is it real?");
	await hears(jo, "Is this patch a fold");
	await say(jo, "It's there on the sections either side. A fold wouldn't be");
	await hears(sam, "A fold wouldn't be");

	await both(sam, jo, "gets a view of exactly where Jo means", "sends the area on screen");
	await jo.press("Attach an area or an invite", joChat);
	await jo.click(jo.page.getByRole("menuitem", { name: /^The area you/ }));
	await say(jo, "Look at the nuclei here");
	const card = samChat.locator(".ms-card").last();
	await expect(card.locator("canvas")).toBeVisible({ timeout: 15_000 });
	await sam.pause(1200);
	await sam.click(card.locator("button.ms-preview"));
	await expect.poll(() => sam.zoomLevel(), { timeout: 10_000 }).toBe(await jo.zoomLevel());
	await sam.tiles();
	await sam.pause(1500);
	await sam.press("Stop showing", card);
	await say(sam, "Crowded, and darker. Can you outline it?");
	await hears(jo, "Can you outline it");
	await closePanel(sam, "Messages");
	await closePanel(jo, "Messages");
}

async function markTogether(sam, jo, following) {
	await both(sam, jo, "watches it being drawn", "goes back to Sam's view, and outlines the patch");
	await jo.click(following.getByRole("button", { name: "Follow" }));
	await expect(following).toContainText("Following Sam Reid", { timeout: 8000 });
	await sam.tool("Navigation");
	await sam.press("Reset all", sam.panel("Navigation"));
	await closePanel(sam, "Navigation");
	await sam.zoomAt(FORK.narrow, 3);
	await expect.poll(() => jo.zoomLevel(), { timeout: 10_000 }).toBe(await sam.zoomLevel());
	await jo.tiles();

	// Anyone else's drawing only shows with this open too.
	await sam.tool("Annotations");
	const samPanel = sam.panel("Annotations");
	await jo.tool("Annotations");
	const joPanel = jo.panel("Annotations");
	await jo.click(tab(joPanel, "Draw"));
	await jo.click(shape(joPanel, "Polygon"));
	await jo.click(joPanel.getByRole("button", { name: "#06EAF9", exact: true }));
	await sam.seesChange(() => drawPolygon(jo, PATCH_OUTLINE));
	await saveAnnotation(jo, "Crowded nuclei");
	await seesSaved(sam, samPanel, "Crowded nuclei", "Ungrouped");

	await both(sam, jo, "writes the notes with Jo", "adds to the same box, with both of them in it");
	await jo.click(tab(joPanel, "Saved"));
	for (const [person, panel] of [
		[sam, samPanel],
		[jo, joPanel],
	]) {
		await unfold(person, panel, "Ungrouped");
		await openRow(person, panel, "Crowded nuclei");
		await person.press("Edit", row(panel, "Crowded nuclei"));
	}
	const samNotes = samPanel.getByLabel("Notes");
	const joNotes = joPanel.getByLabel("Notes");
	await sam.type(samNotes, "Beside a small vessel. ", 40);
	await expect(joNotes).toHaveValue("Beside a small vessel. ", { timeout: 8000 });
	await jo.click(joNotes, 150);
	await jo.page.keyboard.press("Control+End");
	await jo.page.keyboard.type("Seen on sections 23 to 26. ", { delay: 50 });
	await expect(samNotes).toHaveValue(/23 to 26\. $/, { timeout: 8000 });
	await sam.page.keyboard.press("Control+Home");
	await sam.page.keyboard.type("Not a fold. ", { delay: 60 });
	const agreed = "Not a fold. Beside a small vessel. Seen on sections 23 to 26. ";
	await expect(samNotes).toHaveValue(agreed, { timeout: 8000 });
	await expect(joNotes).toHaveValue(agreed, { timeout: 8000 });
	await sam.pause(1600);
	await sam.press("Done", samPanel);
	await jo.press("Done", joPanel);
	await closePanel(sam, "Annotations");
	await closePanel(jo, "Annotations");
}

async function countTogether(sam, jo) {
	await both(sam, jo, "asks for a comparison: one box, two counts", "is asked to count too");
	await sam.drag([PATCH, { x: 480, y: 450 }], { stepsEach: 30 });
	await sam.tiles();
	await sam.tool("Cell Count");
	const samPanel = sam.panel("Cell Count");
	await jo.tool("Cell Count");
	const joPanel = jo.panel("Cell Count");
	// Still on from the count before, unless the panel was cleared.
	const region = sam.button("With region of interest", samPanel);
	if ((await region.getAttribute("aria-pressed")) !== "true") await sam.click(region);
	await sam.choose(samPanel.getByLabel("Box size"), "250");
	await sam.press("Comparison", samPanel);
	await sam.pause(1200);
	await sam.tiles();
	await sam.press("Confirm placement", samPanel);
	const invite = joPanel.locator(".cc-invite");
	await expect(invite).toContainText("Comparison count", { timeout: 10_000 });
	await jo.pause(900);
	await jo.press("Join", invite);
	await jo.pause(1200);
	await jo.tiles();

	await both(sam, jo, "counts, and can't see Jo's dots", "counts, and can't see Sam's");
	const area = { x: 490, y: 190, width: 250, height: 520 };
	const cells = await cellsIn(sam, area, 13);
	await countCells(sam, cells.slice(0, 12));
	// Jo misses one of Sam's, and has one Sam didn't.
	await countCells(jo, [...cells.slice(0, 11), cells[12]]);
	await expect(tally(samPanel)).toHaveText("12");
	await expect(tally(joPanel)).toHaveText("12");
	await both(sam, jo, "hands in", "hands in");
	await sam.press("Hand in count", samPanel);
	await expect(samPanel.locator(".cmp-state", { hasText: "Handed in" }).first()).toBeVisible({ timeout: 10_000 });
	await jo.press("Hand in count", joPanel);
	const agreement = samPanel.locator(".cc-text", { hasText: "agreement" });
	await expect(agreement).toBeVisible({ timeout: 15_000 });
	await expect(joPanel.locator(".cc-text", { hasText: "agreement" })).toBeVisible({ timeout: 15_000 });
	await both(sam, jo, "sees how far they agree", "sees rings where one of them missed a cell", 3200);
	await both(sam, jo, "keeps their count with the session", "finds it under Saved");
	await jo.press("Done", joPanel);
	await sam.press("Save my count", samPanel);
	await saveCount(sam, "Nuclei beside the patch");
	await seesSaved(jo, joPanel, "Nuclei beside the patch");
	await sam.pause(900);
	await closePanel(sam, "Cell Count");
	await closePanel(jo, "Cell Count");
}

async function presentBlock(sam, jo, following) {
	await both(sam, jo, "presents, and opens the block", "sees exactly what Sam sees");
	const samPanel = await openPanel(sam, "Collaboration");
	await sam.press("Present", samPanel);
	await expect(following).toContainText("Sam Reid is presenting", { timeout: 10_000 });
	await closePanel(sam, "Collaboration");
	await openDepth(sam);
	await sam.press("3D", depth(sam));
	for (const person of [sam, jo]) {
		await expect(person.page.locator(".volume-view canvas")).toBeVisible({ timeout: 30_000 });
		await expect(person.page.locator(".volume-view-status")).toHaveCount(0, { timeout: 60_000 });
	}
	await sam.pause(900);
	const at = { x: 680, y: 430 };
	await jo.seesChange(() => sam.drag([at, around(at, 130, -60), around(at, 40, 50)], { stepsEach: 36 }));
	await sam.pause(1500);
	await sam.press("2D", depth(sam));
	await expect(jo.page.locator(".volume-view")).toHaveCount(0, { timeout: 10_000 });
	await closePanel(sam, "Depth");
	const again = await openPanel(sam, "Collaboration");
	await sam.press("Free", again);
	await expect(following).toHaveCount(0, { timeout: 10_000 });
	await closePanel(sam, "Collaboration");
	await jo.pause(700);
}

async function lookBack(sam, jo) {
	await both(sam, jo, "is still on the same slide", "tidies up, and deletes one too many");
	const joPanel = await openPanel(jo, "Annotations");
	const samPanel = await openPanel(sam, "Annotations");
	await jo.click(tab(joPanel, "Saved"));
	await seesSaved(sam, samPanel, "Crowded nuclei", "Ungrouped");
	await unfold(jo, joPanel, "Vessels");
	await unfold(sam, samPanel, "Vessels");
	await more(jo, joPanel, "More options for Forked vessel", "Delete");
	await expect(row(samPanel, "Forked vessel")).toHaveCount(0, { timeout: 10_000 });
	await sam.pause(1200);

	await both(sam, jo, "sees it go, and opens the history: every change, and who made it", "waits", 700);
	await closePanel(sam, "Annotations");
	await sam.tool("Collections");
	const history = sam.panel("Collections");
	await sam.click(tab(history, "History"));
	const changes = history.locator(".co-list .pn-row-main");
	await expect(changes.first()).toBeVisible({ timeout: 8000 });
	await expect(history.locator(".co-avatar[aria-label='Jo Bell']").first()).toBeVisible();
	await expect(history.locator(".co-avatar[aria-label='Sam Reid']").first()).toBeVisible();
	await sam.pause(2500);
	await sam.click(changes.filter({ hasText: /delet/i }).first());
	await sam.pause(1500);
	await both(sam, jo, "puts it back", "has it back too");
	await sam.press("Put back", history);
	await expect(row(joPanel, "Forked vessel")).toHaveCount(1, { timeout: 10_000 });
	await sam.pause(1500);

	await both(sam, jo, "is done with that one", "renames the patch, then thinks better of it");
	await unfold(jo, joPanel, "Ungrouped");
	await openRow(jo, joPanel, "Crowded nuclei");
	await jo.press("Edit", row(joPanel, "Crowded nuclei"));
	await retype(jo, joPanel.getByLabel("Label"), "Inflammation");
	await jo.pause(900);
	await jo.press("Done", joPanel);
	await expect(row(joPanel, "Inflammation")).toBeVisible({ timeout: 8000 });

	await both(sam, jo, "can see the same timeline", "opens its own timeline: each version, by whom");
	await openRow(jo, joPanel, "Inflammation");
	await jo.press("History", row(joPanel, "Inflammation"));
	const versions = joPanel.locator(".history-version");
	await expect(versions.first()).toBeVisible({ timeout: 8000 });
	await jo.pause(2500);
	await jo.caption("Jo: goes back to how it was before the rename", 300, { keepOthers: true });
	await jo.click(joPanel.locator(".history-version-back").first());
	await jo.pause(1600);
	await jo.click(joPanel.locator(".co-foot .pn-btn-primary"));
	await expect(joPanel.getByRole("heading", { name: "History of Crowded nuclei" })).toBeVisible({ timeout: 10_000 });
	await jo.pause(1500);
	await jo.click(joPanel.locator(".co-back"));
	await closePanel(jo, "Annotations");
	await closePanel(sam, "Collections");
}

async function wrapUp(sam, jo) {
	await both(sam, jo, "sums up", "agrees");
	await openSessionChat(sam);
	await openSessionChat(jo);
	await say(sam, "So: real, crowded nuclei, sections 23 to 26. I'll write it up");
	await hears(jo, "I'll write it up");
	await say(jo, "Agreed. The count backs it up");
	await hears(sam, "The count backs it up");
	await closePanel(sam, "Messages");

	await both(sam, jo, "ends the session", "is told, and keeps a read-only copy");
	const samPanel = await openPanel(sam, "Collaboration");
	await sam.click(tab(samPanel, "Session"));
	await sam.press("End session", samPanel);
	await sam.press("End session", samPanel.locator(".rt-confirm"));
	await expect(samPanel.getByText(/read-only/).first()).toBeVisible({ timeout: 10_000 });
	await jo.pause(1500);
	await answerDialog(jo, "Stay and look");
	await closePanel(jo, "Messages");
	await jo.tool("Annotations");
	const joPanel = jo.panel("Annotations");
	await expect(joPanel.getByLabel("Search saved annotations")).toBeVisible({ timeout: 10_000 });
	await expect(joPanel.getByRole("button", { name: "Draw", exact: true })).toHaveCount(0);
	await unfold(jo, joPanel, "Vessels");
	await expect(group(joPanel, "Vessels")).toBeVisible();
	await jo.pause(1200);
	await closePanel(sam, "Collaboration");
	await sam.tool("Collections");
	await sam.click(tab(sam.panel("Collections"), "History"));
	await expect(sam.panel("Collections").locator(".co-list .pn-row-main").first()).toBeVisible({ timeout: 8000 });
	await both(sam, jo, "has the whole review on record: what changed, when, and who by", "can still open all of it", 3500);
}

export async function workflow({ sam, jo }, { makeRoom }) {
	await openCase(sam);
	await throughTheSections(sam);
	await adjust(sam);
	await measureAndMark(sam);
	await countNuclei(sam);
	await block(sam);
	await putInOrder(sam);

	await bringIn(sam, jo, makeRoom);
	await shareFirstLook(sam, jo);
	const following = await showAround(sam, jo);
	await talk(sam, jo);
	await markTogether(sam, jo, following);
	await countTogether(sam, jo);
	await presentBlock(sam, jo, following);
	await lookBack(sam, jo);
	await wrapUp(sam, jo);
}
