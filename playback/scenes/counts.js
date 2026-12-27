// The Cell Count tab: New, then Saved, then Groups.
import {
	answerDialog,
	around,
	countDots,
	DOTS,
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
	row,
	saveCount,
	tab,
	tally,
	TISSUE,
	unfold,
} from "./helpers.js";

async function count(sam, panel) {
	const page = sam.page;
	const total = tally(panel);

	await sam.caption("Pick a dot size and start", 500);
	await sam.choose(panel.getByLabel("Dot size"), "10");
	sam.did("count-dot-size");
	await sam.press("Start counting", panel);
	await countDots(sam, MIDDLE, DOTS.slice(0, 5));
	await expect(total).toHaveText("5");
	sam.did("count-dots");

	await sam.caption("Colours can change part way through", 500);
	await sam.click(panel.locator(".colour-picker-swatch").nth(1));
	await countDots(sam, MIDDLE, DOTS.slice(5));
	await expect(total).toHaveText("10");
	sam.did("count-colour");
	await expect(panel.locator(".cc-list-row")).toHaveCount(10);
	sam.did("count-history");

	await sam.caption("Undo and redo, with the buttons", 500);
	await sam.press("Undo", panel);
	await sam.press("Undo", panel);
	await expect(total).toHaveText("8");
	await sam.press("Redo", panel);
	await expect(total).toHaveText("9");
	sam.did("count-undo-redo");

	await sam.caption("or the Z and Y keys", 500);
	await page.keyboard.press("z");
	await expect(total).toHaveText("8");
	await sam.pause(500);
	await page.keyboard.press("y");
	await expect(total).toHaveText("9");
	await sam.pause(500);
	sam.did("count-keys");

	await sam.caption("Recount throws it away and starts again", 500);
	await sam.press("Stop counting", panel);
	await sam.press("Recount", panel);
	await expect(sam.button("Start counting", panel)).toBeVisible();
	sam.did("count-recount");

	await sam.press("Start counting", panel);
	await countDots(sam, MIDDLE, DOTS);
	await sam.press("Stop counting", panel);
	await saveCount(sam, "Example count", "Notes can go with it");

	await sam.caption("Without annotation it's just a tally", 500);
	await sam.press("With annotation", panel);
	await sam.press("Start counting", panel);
	await countDots(sam, around(MIDDLE, 100, 60), DOTS.slice(0, 4));
	await expect(total).toHaveText("4");
	sam.did("count-no-annotation");
	await sam.pause(600);
	await sam.press("Stop counting", panel);
	await saveCount(sam, "Tally only");
	await sam.press("With annotation", panel);

	await sam.caption("Or inside a region of interest, in microns", 500);
	await sam.press("With region of interest", panel);
	await sam.choose(panel.getByLabel("Box size"), "250");
	await sam.click(panel.getByRole("group", { name: "Box colour" }).locator(".colour-picker-swatch").nth(1));
	sam.did("count-roi-colour");
	await sam.press("Start counting", panel);
	await sam.pause(1200);
	await sam.tiles();
	await sam.caption("Cancel backs out of placing it", 500);
	await sam.press("Cancel", panel);
	await expect(sam.button("Start counting", panel)).toBeVisible();
	sam.did("count-roi-cancel");

	await sam.choose(panel.getByLabel("Box size"), "500");
	await sam.press("Start counting", panel);
	await sam.pause(1200);
	await sam.tiles();
	await sam.caption("Drag the box into place and confirm", 500);
	await sam.drag(
		[
			{ x: 800, y: 430 },
			{ x: 900, y: 450 },
		],
		{ stepsEach: 20 },
	);
	sam.did("count-roi-drag");
	await sam.press("Confirm placement", panel);
	await countDots(
		sam,
		{ x: 900, y: 450 },
		DOTS.slice(0, 6).map(([x, y]) => [x / 2, y / 2]),
	);
	await expect(total).toHaveText("6");
	sam.did("count-roi");
	await sam.press("Stop counting", panel);
	await saveCount(sam, "Region count");
}

async function saved(sam, panel) {
	const page = sam.page;
	const rows = panel.locator(".gl-row");

	await sam.caption("Saved counts", 500);
	await openSaved(sam, panel, 3);
	await expect(rows).toHaveCount(3);
	sam.did("count-saved");

	await sam.caption("Search and filter them", 500);
	const search = panel.getByLabel("Search saved counts");
	await sam.type(search, "region");
	await expect(rows).toHaveCount(1, { timeout: 8000 });
	sam.did("count-search");
	await search.fill("");
	await expect(rows).toHaveCount(3, { timeout: 8000 });
	await sam.click(panel.locator(".saved-filter-toggle"));
	await sam.press("With", filterSection(sam, "Region of interest"));
	await expect(rows).toHaveCount(1, { timeout: 8000 });
	sam.did("count-filter");
	await sam.press("Clear all", filters(sam));
	await sam.press("Done", filters(sam));

	await sam.caption("Back on the map, dots and all", 500);
	await openRow(sam, panel, "Example count");
	const open = row(panel, "Example count");
	await sam.press("View on map", open);
	await sam.pause(1500);
	await sam.tiles();
	const hide = sam.button("Hide from map", open);
	await expect(hide).toBeVisible();
	await sam.pause(1000);
	await sam.click(hide, 700);
	sam.did("count-view");

	await sam.caption("Label and notes can be edited", 500);
	await sam.press("Edit", open);
	const label = panel.getByLabel("Label");
	await sam.click(label, 150);
	await page.keyboard.press("End");
	await page.keyboard.type(" (checked)", { delay: 45 });
	await sam.pause(900);
	await sam.press("Done", panel);
	await expect(row(panel, "Example count (checked)")).toBeVisible({ timeout: 8000 });
	sam.did("count-edit");

	await sam.caption("A count has its own timeline too", 500);
	await openRow(sam, panel, "Example count (checked)");
	await sam.press("History", row(panel, "Example count (checked)"));
	await expect(panel.getByRole("heading", { name: /History of/ })).toBeVisible({ timeout: 8000 });
	await sam.pause(1300);
	await sam.click(panel.locator(".co-back"));
	await expect(rows).toHaveCount(3, { timeout: 8000 });
	sam.did("count-timeline");
}

async function groups(sam, panel) {
	const page = sam.page;
	const foot = panel.locator(".cc-picked");

	await sam.caption("Groups keep counts together. Tick them in Saved", 500);
	await sam.click(panel.getByLabel("Pick Example count (checked)"));
	await sam.click(panel.getByLabel("Pick Region count"));
	await expect(foot.locator(".cc-picked-count")).toHaveText("2 picked");
	await sam.press("Group", foot);
	await sam.type(panel.locator(".cc-picked-sec").getByLabel("New group name"), "First area");
	await sam.press("Group 2", panel.locator(".cc-picked-sec"));
	await expect(groupCount(panel, "First area")).toHaveText("2", { timeout: 8000 });
	await sam.pause(700);
	sam.did("count-group-new");

	await sam.caption("The Groups tab manages them. Its eye draws every count in one", 500);
	await sam.click(tab(panel, "Groups"));
	await sam.press("Draw every count in First area", panel);
	await sam.pause(1500);
	await sam.press("Stop drawing First area", panel);
	sam.did("count-group-draw");

	await sam.caption("Open one to add to it, or take one out", 500);
	const first = group(panel, "First area");
	await sam.click(first.locator(".gl-group-h .pn-row-main"));
	await expect(first.locator(".gm-body .gm-member")).toHaveCount(2, { timeout: 8000 });
	await sam.type(first.getByLabel("Find counts to add"), "Tally");
	await sam.press("Add", first.locator(".gm-lookup"));
	await expect(groupCount(panel, "First area")).toHaveText("3", { timeout: 8000 });
	await first.getByLabel("Find counts to add").fill("");
	await sam.pause(600);
	await sam.press("Take Tally only out of the group", first);
	await expect(groupCount(panel, "First area")).toHaveText("2", { timeout: 8000 });
	await sam.click(first.locator(".gl-group-h .pn-row-main"));
	sam.did("count-group-members");

	await sam.caption("Rename it", 500);
	await groupMenu(sam, panel, "First area", "Rename");
	const box = panel.getByLabel("Rename First area");
	await sam.click(box, 150);
	await page.keyboard.press("End");
	await page.keyboard.type(" counted", { delay: 45 });
	await page.keyboard.press("Enter");
	await expect(group(panel, "First area counted")).toBeVisible({ timeout: 8000 });
	sam.did("count-group-rename");

	await sam.caption("Its own page has notes, and merging it into another", 500);
	await sam.type(panel.locator(".gm-new").getByLabel("New group name"), "Everything");
	await sam.press("Make", panel);
	await expect(group(panel, "Everything")).toBeVisible({ timeout: 8000 });
	await groupMenu(sam, panel, "First area counted", "Notes and more");
	await sam.type(panel.getByLabel("Group notes"), "Both from the same field", 30);
	await sam.pause(600);
	await sam.choose(panel.getByLabel("Merge into"), { label: "Everything" });
	await sam.press("Merge", panel);
	await answerDialog(sam, "Merge");
	await expect(groupCount(panel, "Everything")).toHaveText("2", { timeout: 8000 });
	await expect(group(panel, "First area counted")).toHaveCount(0);
	await sam.pause(900);
	sam.did("count-group-merge");

	await sam.caption("Deleting a group keeps the counts in it", 500);
	await groupMenu(sam, panel, "Everything", "Delete group");
	await answerDialog(sam, "Delete group");
	await expect(group(panel, "Everything")).toHaveCount(0, { timeout: 8000 });
	sam.did("count-group-delete");

	await sam.caption("And a count can be deleted from its menu", 500);
	await openSaved(sam, panel, 3);
	await unfold(sam, panel, "Ungrouped").catch(() => {});
	await more(sam, panel, "More options for Tally only", "Delete");
	await answerDialog(sam, "Delete");
	await expect(panel.locator(".gl-row")).toHaveCount(2, { timeout: 8000 });
	sam.did("count-delete");
	await sam.pause(800);
}

export async function cellCounter({ sam }) {
	await sam.caption("Cell counter: click each cell, and it keeps the tally");
	await sam.zoomAt(TISSUE, 2);
	await sam.tool("Cell Count");
	const panel = sam.panel("Cell Count");
	await count(sam, panel);
	await saved(sam, panel);
	await groups(sam, panel);
}
