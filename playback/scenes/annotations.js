// The Annotations tab: Draw, then Saved, then Groups.
import { arc, wobblyLoop } from "../lib/motion.js";
import {
	answerDialog,
	answerToast,
	around,
	drawPolygon,
	drawTwoClick,
	expect,
	filters,
	filterSection,
	group,
	groupCount,
	groupMenu,
	MIDDLE,
	more,
	openRow,
	openSaved,
	rightClick,
	row,
	saveAnnotation,
	savedTabButton,
	shape,
	tab,
	TISSUE,
	unfold,
} from "./helpers.js";

async function pickCustomColour(person, within) {
	await person.click(within.getByRole("button", { name: "Custom", exact: true }), 500);
	const hex = person.page.locator(".rcp-hex-input-single");
	const before = await hex.inputValue();
	const hue = await person.page.locator(".rcp-hue").boundingBox();
	await person.drag(
		[
			{ x: hue.x + hue.width * 0.6, y: hue.y + hue.height / 2 },
			{ x: hue.x + hue.width * 0.1, y: hue.y + hue.height / 2 },
		],
		{ stepsEach: 14 },
	);
	const area = await person.page.locator(".rcp-sat").boundingBox();
	await person.drag(
		[
			{ x: area.x + area.width * 0.9, y: area.y + area.height * 0.1 },
			{ x: area.x + area.width * 0.7, y: area.y + area.height * 0.25 },
		],
		{ stepsEach: 14 },
	);
	await expect(hex).not.toHaveValue(before);
	await person.page.keyboard.press("Escape");
	await person.pause(400);
}

function swatch(within, colour) {
	return within.getByRole("button", { name: colour, exact: true });
}

const BLUE = "#0913FB";
const GREEN = "#168304";
const PINK = "#FB09FB";

async function draw(sam, panel) {
	const thickness = panel.getByLabel("Thickness");
	const style = panel.getByLabel("Style");

	await sam.caption("Line - click each end. Redraw throws it away", 500);
	await sam.click(shape(panel, "Line"));
	await drawTwoClick(sam, around(MIDDLE, -240, -300), around(MIDDLE, -60, -210));
	await sam.press("Redraw", panel);
	await expect(panel.locator(".ff-tools")).toBeVisible();
	sam.did("draw-redraw");
	await drawTwoClick(sam, around(MIDDLE, -240, -250), around(MIDDLE, -60, -160));
	await saveAnnotation(sam, "A line");
	sam.did("draw-line");

	await sam.caption("Freehand - just drag", 500);
	await sam.click(shape(panel, "Freehand"));
	await sam.drag(wobblyLoop(around(MIDDLE, -40, 190), 75), { stepsEach: 2 });
	await saveAnnotation(sam, "Traced by hand");
	sam.did("draw-freehand");

	await sam.caption("Polygon - and it can be dragged before saving", 500);
	await sam.click(shape(panel, "Polygon"));
	await drawPolygon(sam, [around(MIDDLE, -120, -100), around(MIDDLE, 20, -140), around(MIDDLE, 110, -60), around(MIDDLE, 40, 30), around(MIDDLE, -100, 10)]);
	await sam.drag([around(MIDDLE, 0, -60), around(MIDDLE, 40, -40)], { stepsEach: 16 });
	sam.did("draw-move-pending");
	await sam.caption("The colour can change on the save form too", 400);
	await sam.click(swatch(panel, GREEN));
	sam.did("draw-form-colour");
	await saveAnnotation(sam, "Example region", "Notes can go with it");
	sam.did("draw-polygon");

	await sam.caption("Arrow, dashed", 500);
	await sam.click(shape(panel, "Arrow"));
	await sam.choose(style, { label: "Dashed" });
	sam.did("draw-dashed");
	await drawTwoClick(sam, around(MIDDLE, 170, 220), around(MIDDLE, 60, 150));
	await saveAnnotation(sam, "Look here");
	sam.did("draw-arrow");

	await sam.caption("Rectangle, blue, with a thicker line", 500);
	await sam.click(shape(panel, "Rectangle"));
	await sam.choose(style, { label: "Solid" });
	await sam.choose(thickness, { label: "5px" });
	sam.did("draw-thickness");
	await sam.click(swatch(panel, BLUE));
	sam.did("draw-palette");
	await drawTwoClick(sam, around(MIDDLE, 200, -170), around(MIDDLE, 380, -40));
	await saveAnnotation(sam, "Area to review");
	sam.did("draw-rectangle");

	await sam.caption("Circle, in a custom colour", 500);
	await sam.click(shape(panel, "Circle"));
	await pickCustomColour(sam, panel);
	sam.did("draw-custom-colour");
	await drawTwoClick(sam, around(MIDDLE, 280, 130), around(MIDDLE, 350, 130));
	await saveAnnotation(sam, "Round area");
	sam.did("draw-circle");

	await sam.caption("Quick draw: every shape saves straight away, into a group if you name one", 500);
	const quick = panel.getByLabel("Save every shape with these details");
	await sam.click(quick);
	await sam.type(panel.getByPlaceholder("Used for every shape"), "Quick mark");
	await sam.type(panel.locator(".ff-quick").getByLabel("Group"), "Quick ones");
	await sam.click(shape(panel, "Rectangle"));
	await drawTwoClick(sam, around(MIDDLE, -300, 80), around(MIDDLE, -240, 140));
	await drawTwoClick(sam, around(MIDDLE, -210, 80), around(MIDDLE, -150, 140));
	await expect(savedTabButton(panel, 8)).toBeVisible({ timeout: 10_000 });
	sam.did("draw-quick");
	await sam.click(quick);
}

async function saved(sam, panel) {
	const page = sam.page;
	const rows = panel.locator(".gl-row");

	await sam.caption("Everything saved is listed, under its group", 500);
	await openSaved(sam, panel, 8);
	await expect(groupCount(panel, "Quick ones")).toHaveText("2");
	await unfold(sam, panel, "Quick ones");
	await unfold(sam, panel, "Ungrouped");
	await expect(rows).toHaveCount(8);
	await sam.pause(700);
	sam.did("saved-list");

	await sam.caption("Point at one on the slide and it says what it is. Click it and it opens in the list", 600);
	await sam.moveTo(around(MIDDLE, 290, -100));
	await expect(page.locator(".annotation-hover")).toContainText("Area to review");
	await sam.pause(1500);
	await sam.clickAt(around(MIDDLE, 290, -100));
	await expect(row(panel, "Area to review")).toHaveClass(/open/, { timeout: 8000 });
	await sam.pause(900);
	sam.did("annotation-hover");

	await sam.caption("Search", 400);
	const search = panel.getByLabel("Search saved annotations");
	await sam.type(search, "quick");
	await expect(rows).toHaveCount(2, { timeout: 8000 });
	sam.did("saved-search");
	await sam.pause(500);
	await search.fill("");
	await expect(rows).toHaveCount(8, { timeout: 8000 });

	await sam.caption("Filter by shape, colour, person, notes or date - the slide shows only what's left", 500);
	await sam.click(panel.locator(".saved-filter-toggle"));
	await sam.click(filterSection(sam, "Shape").getByRole("button", { name: /^Circle/ }));
	await expect(rows).toHaveCount(1, { timeout: 8000 });
	sam.did("saved-filter-shape");
	await sam.press("Clear all", filters(sam));
	sam.did("saved-filter-clear");

	await sam.click(filterSection(sam, "Colour").getByRole("button", { name: new RegExp(`^${BLUE}`) }));
	await expect(rows).toHaveCount(1, { timeout: 8000 });
	sam.did("saved-filter-colour");
	await sam.press("Clear all", filters(sam));

	await sam.click(filterSection(sam, "Saved by").getByRole("button", { name: /^You/ }));
	await expect(rows).toHaveCount(8, { timeout: 8000 });
	sam.did("saved-filter-person");
	await sam.press("Clear all", filters(sam));

	await sam.press("With", filterSection(sam, "Notes"));
	await expect(rows).toHaveCount(1, { timeout: 8000 });
	sam.did("saved-filter-notes");
	await sam.press("Clear all", filters(sam));

	const dates = filterSection(sam, "Saved").locator("input[type=date]");
	const today = new Date().toISOString().slice(0, 10);
	await sam.moveTo(await sam.center(dates.first()));
	await dates.first().fill("2020-01-01");
	await dates.nth(1).fill("2020-01-02");
	await expect(rows).toHaveCount(0, { timeout: 8000 });
	await sam.pause(700);
	await dates.nth(1).fill(today);
	await expect(rows).toHaveCount(8, { timeout: 8000 });
	sam.did("saved-filter-date");
	await sam.press("Clear all", filters(sam));

	await sam.click(filterSection(sam, "Group").getByRole("button", { name: /^Quick ones/ }));
	await expect(rows).toHaveCount(2, { timeout: 8000 });
	await sam.pause(600);
	sam.did("saved-filter-group");
	await sam.press("Clear all", filters(sam));
	await sam.press("Done", filters(sam));

	await sam.caption("View on map takes you straight to it", 500);
	await openRow(sam, panel, "Example region");
	await sam.press("View on map", row(panel, "Example region"));
	await sam.pause(1100);
	await sam.tiles();
	const stop = row(panel, "Example region").getByRole("button", { name: "Stop viewing", exact: true });
	await expect(stop).toBeVisible();
	await sam.click(stop, 700);
	sam.did("saved-view");

	await sam.caption("Edit: label, notes and colour save as you go", 500);
	await sam.press("Edit", row(panel, "Example region"));
	const label = panel.getByLabel("Label");
	await sam.click(label, 150);
	await page.keyboard.press("End");
	await page.keyboard.type(" (checked)", { delay: 45 });
	await sam.click(swatch(panel, PINK));
	await sam.type(panel.getByLabel("Notes"), " - and changed", 30);
	await sam.pause(900);
	await sam.press("Done", panel);
	await expect(row(panel, "Example region (checked)")).toBeVisible({ timeout: 8000 });
	sam.did("saved-edit");

	await sam.caption("Everything else is in a row's menu - recolour it without opening it", 500);
	await more(sam, panel, "More options for Look here", "Recolour", "Blue");
	await expect(row(panel, "Look here").locator("[style*='9, 19, 251'], [stroke*='0913FB' i], [style*='0913FB' i]").first()).toBeVisible({ timeout: 8000 });
	sam.did("saved-row-menu");

	await sam.caption("or right-click it. Draw another like this starts one with the same details", 500);
	await rightClick(sam, row(panel, "Look here").locator(".pn-row-main"), "Draw another like this");
	await expect(shape(panel, "Arrow")).toHaveAttribute("aria-pressed", "true");
	await sam.pause(700);
	await drawTwoClick(sam, around(MIDDLE, -180, 250), around(MIDDLE, -60, 180));
	await saveAnnotation(sam, "Look here too");
	sam.did("saved-draw-another");

	await sam.caption("And delete from there", 500);
	await openSaved(sam, panel, 9);
	await unfold(sam, panel, "Ungrouped");
	await more(sam, panel, "More options for A line", "Delete");
	await expect(row(panel, "A line")).toHaveCount(0, { timeout: 8000 });
	sam.did("saved-delete");
	await sam.pause(900);
}

async function groups(sam, panel) {
	const page = sam.page;
	const count = panel.locator(".sel-count").first();
	const foot = panel.locator(".sel-picked");
	const pickedForm = panel.locator(".sel-picked-sec");

	await sam.caption("Groups: pick many at once, and keep them together. First, a clean start", 500);
	await sam.click(tab(panel, "Groups"));
	await expect(count).toHaveText("Nothing picked");
	await sam.press("All", panel);
	await expect(count).toHaveText("8 picked");
	await more(sam, foot, "More for the picked annotations", "Delete 8 annotations");
	await answerDialog(sam, "Delete");
	await expect(count).toHaveText("Nothing picked", { timeout: 8000 });
	await groupMenu(sam, panel, "Quick ones", "Delete group");
	await answerDialog(sam, "Delete group");
	await expect(group(panel, "Quick ones")).toHaveCount(0, { timeout: 8000 });

	await sam.click(tab(panel, "Draw"));
	const quick = panel.getByLabel("Save every shape with these details");
	await sam.click(quick);
	await sam.type(panel.getByPlaceholder("Used for every shape"), "Mark", 30);
	const intoGroup = panel.locator(".ff-quick").getByLabel("Group");
	await intoGroup.fill("");
	await sam.click(swatch(panel, BLUE));
	await sam.click(shape(panel, "Rectangle"));
	for (const y of [290, 470]) {
		for (const x of [880, 1040, 1200]) await drawTwoClick(sam, { x, y }, { x: x + 100, y: y + 100 });
	}
	await expect(savedTabButton(panel, 6)).toBeVisible({ timeout: 10_000 });
	await sam.click(quick);
	await sam.click(tab(panel, "Groups"));

	await sam.caption("Box: drag round them", 500);
	const topRow = [
		{ x: 850, y: 260 },
		{ x: 1330, y: 420 },
	];
	await sam.drag(topRow, { stepsEach: 24 });
	await expect(count).toHaveText("3 picked");
	sam.did("select-box");

	await sam.caption("Shift adds to what's picked", 500);
	await page.keyboard.down("Shift");
	await sam.drag(
		[
			{ x: 850, y: 450 },
			{ x: 1000, y: 600 },
		],
		{ stepsEach: 20 },
	);
	await page.keyboard.up("Shift");
	await expect(count).toHaveText("4 picked");
	sam.did("select-shift");

	await sam.caption("Clicking a shape puts it in or takes it out", 500);
	await sam.clickAt({ x: 1090, y: 520 });
	await sam.pause(400);
	await expect(count).toHaveText("5 picked");
	await sam.clickAt({ x: 1090, y: 520 });
	await sam.pause(400);
	await expect(count).toHaveText("4 picked");
	sam.did("select-click");

	await sam.caption("Esc clears it", 500);
	await page.keyboard.press("Escape");
	await expect(count).toHaveText("Nothing picked");
	sam.did("select-escape");

	await sam.caption("Hold Space and drag to move the map without picking", 500);
	// The overview recentres on the view, so its box can't show a small move. The map itself can.
	const clip = { x: 700, y: 100, width: 400, height: 300 };
	const beforeSpace = await sam.pixels(clip);
	const across = [
		{ x: 1100, y: 700 },
		{ x: 1040, y: 660 },
	];
	await page.keyboard.down("Space");
	await sam.drag(across, { stepsEach: 14 });
	await page.keyboard.up("Space");
	await sam.pause(500);
	expect(beforeSpace.equals(await sam.pixels(clip))).toBe(false);
	await expect(count).toHaveText("Nothing picked");
	await page.keyboard.down("Space");
	await sam.drag([...across].reverse(), { stepsEach: 14 });
	await page.keyboard.up("Space");
	await sam.pause(500);
	sam.did("select-move-map");

	await sam.caption("Lasso: draw round them", 500);
	await sam.press("Lasso", panel);
	await sam.drag(
		arc({ x: 1170, y: 340 }, 190, 0, 360, 36).map((p) => ({ x: p.x, y: 340 + (p.y - 340) * 0.7 })),
		{ stepsEach: 2 },
	);
	await expect(count).toHaveText("2 picked");
	sam.did("select-lasso");

	await sam.caption("All, and Clear", 500);
	await sam.press("All", panel);
	await expect(count).toHaveText("6 picked");
	await sam.press("Clear", panel);
	await expect(count).toHaveText("Nothing picked");
	sam.did("select-all-clear");
	await sam.press("Box", panel);

	await sam.caption("Recolour everything picked", 500);
	await sam.drag(topRow, { stepsEach: 20 });
	await sam.press("Recolour", foot);
	await sam.click(swatch(pickedForm, GREEN));
	await sam.press("Recolour 3 annotations", pickedForm);
	await sam.pause(700);
	sam.did("select-recolour");
	await sam.press("Recolour", foot);

	await sam.caption("Make a group from them", 500);
	await sam.type(panel.locator(".gm-new").getByLabel("New group name"), "Top row");
	await sam.press("Make from 3 picked", panel);
	await expect(groupCount(panel, "Top row")).toHaveText("3", { timeout: 8000 });
	sam.did("group-new");

	await sam.press("Clear", panel);
	await sam.drag(
		[
			{ x: 850, y: 450 },
			{ x: 1170, y: 600 },
		],
		{ stepsEach: 20 },
	);
	await sam.press("Group", foot);
	await sam.type(pickedForm.getByLabel("New group name"), "Bottom row");
	await sam.press("Group 2", pickedForm);
	await expect(groupCount(panel, "Bottom row")).toHaveText("2", { timeout: 8000 });
	await sam.press("Clear", panel);

	await sam.caption("Add more to a group", 500);
	await sam.drag(
		[
			{ x: 1180, y: 450 },
			{ x: 1330, y: 600 },
		],
		{ stepsEach: 20 },
	);
	if (!(await pickedForm.isVisible())) await sam.press("Group", foot);
	await sam.choose(pickedForm.getByLabel("Add to a group"), { label: "Bottom row" });
	await sam.press("Add 1", pickedForm);
	await expect(groupCount(panel, "Bottom row")).toHaveText("3", { timeout: 8000 });
	sam.did("group-add");

	await sam.caption("Or take them back out", 500);
	await more(sam, foot, "More for the picked annotations", "Take them out of their groups");
	await expect(groupCount(panel, "Bottom row")).toHaveText("2", { timeout: 8000 });
	sam.did("group-take-out");
	await sam.press("Clear", panel);

	await sam.caption("Open a group to see what's in it, take one out, or find more to add", 500);
	const bottom = group(panel, "Bottom row");
	await sam.click(bottom.locator(".gl-group-h .pn-row-main"));
	await expect(bottom.locator(".gm-body .gm-member")).toHaveCount(2);
	await sam.pause(600);
	await sam.type(bottom.getByLabel("Find annotations to add"), "Mark");
	await sam.click(bottom.locator(".gm-lookup").getByRole("button", { name: "Add", exact: true }).last());
	await expect(groupCount(panel, "Bottom row")).toHaveText("3", { timeout: 8000 });
	await sam.pause(600);
	await bottom.getByLabel("Find annotations to add").fill("");
	await sam.click(bottom.locator(".gl-group-h .pn-row-main"));
	sam.did("group-members");

	await sam.caption("Its eye takes it off the map and puts it back", 500);
	await sam.press("Hide Top row on the map", panel);
	await sam.pause(1000);
	await sam.press("Show Top row on the map", panel);
	await sam.pause(500);
	sam.did("group-hide");
	await groupMenu(sam, panel, "Top row", "Only Top row on the map");
	await sam.pause(1000);
	await groupMenu(sam, panel, "Top row", "Show the rest again");
	await sam.pause(500);
	sam.did("group-only");

	await sam.caption("Pick everything in one", 500);
	await groupMenu(sam, panel, "Bottom row", "Pick these");
	await expect(count).toHaveText("3 picked");
	await sam.pause(500);
	sam.did("group-select");
	await sam.press("Clear", panel);

	await sam.caption("Rename it", 500);
	await groupMenu(sam, panel, "Top row", "Rename");
	const nameBox = panel.getByLabel("Rename Top row");
	await sam.click(nameBox, 150);
	await page.keyboard.press("End");
	await page.keyboard.type(" of marks", { delay: 45 });
	await page.keyboard.press("Enter");
	await expect(group(panel, "Top row of marks")).toBeVisible({ timeout: 8000 });
	sam.did("group-rename");

	await sam.caption("Each group has its own page, with notes", 500);
	await groupMenu(sam, panel, "Top row of marks", "Notes and more");
	await sam.type(panel.getByLabel("Group notes"), "What this group is for", 30);
	await sam.pause(900);
	sam.did("group-notes");
	await sam.click(swatch(panel, PINK));
	await sam.press("Recolour 3 annotations", panel);
	await sam.pause(800);
	sam.did("group-recolour");

	await sam.caption("Merge it into another", 500);
	await sam.choose(panel.getByLabel("Merge into"), { label: "Bottom row" });
	await sam.press("Merge", panel);
	await answerDialog(sam, "Merge");
	await expect(groupCount(panel, "Bottom row")).toHaveText("6", { timeout: 8000 });
	sam.did("group-merge");

	await sam.caption("Delete everything in a group - with a chance to undo", 500);
	await groupMenu(sam, panel, "Bottom row", "Notes and more");
	const groupMore = "More options for Bottom row";
	await more(sam, panel, groupMore, "Delete its 6 annotations");
	await answerDialog(sam, "Delete");
	await answerToast(sam, "Deleted 6 annotations", "Undo");
	await expect(count).toHaveText("6 annotations", { timeout: 8000 });
	sam.did("group-delete-members");

	await sam.caption("Or delete the group and keep what's in it", 500);
	await more(sam, panel, groupMore, "Delete the group, keep its annotations");
	await answerDialog(sam, "Delete group");
	await expect(group(panel, "Bottom row")).toHaveCount(0, { timeout: 8000 });
	sam.did("group-delete");

	await sam.caption("Deleting what's picked can be undone too", 500);
	await sam.press("All", panel);
	await more(sam, foot, "More for the picked annotations", "Delete 6 annotations");
	await answerDialog(sam, "Delete");
	await answerToast(sam, "Deleted 6 annotations", "Undo");
	await sam.press("All", panel);
	await expect(count).toHaveText("6 picked", { timeout: 8000 });
	sam.did("select-delete-undo");
	await sam.pause(800);
}

export async function annotations({ sam }) {
	await sam.caption("Annotations: six shapes, each named and saved");
	await sam.zoomAt(TISSUE, 1);
	await sam.tool("Annotations");
	const panel = sam.panel("Annotations");
	await draw(sam, panel);
	await saved(sam, panel);
	await groups(sam, panel);
}
