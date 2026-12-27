// The Collections tab: On the map, then Collections, then History.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	around,
	closePanel,
	dragPanel,
	drawTwoClick,
	expect,
	filters,
	filterSection,
	geoJsonSquares,
	MIDDLE,
	more,
	openPanel,
	openRow,
	openSaved,
	retype,
	rightClick,
	row,
	saveAnnotation,
	savedTabButton,
	shape,
	tab,
	TISSUE,
	toast,
	unfold,
} from "./helpers.js";

async function drawGroup(sam, panel, name, x) {
	await retype(sam, panel.locator(".ff-quick").getByLabel("Group"), name);
	for (const y of [200, 330, 460]) await drawTwoClick(sam, { x, y }, { x: x + 90, y: y + 80 });
}

async function onTheMap(sam, panel) {
	const tally = panel.locator(".co-map-tally");
	const chip = (name) => panel.locator(".co-chip").filter({ hasText: name });

	await sam.caption("On the map: what's drawn here, by person and by group", 700);
	await expect(tally).toHaveText("All 8 shown", { timeout: 10_000 });
	await sam.pause(700);
	sam.did("layers-tally");

	await sam.caption("Click a group to hide it, and again to bring it back", 500);
	await sam.click(chip("Vessels"), 900);
	await expect(tally).toContainText("5 of 8 shown");
	await sam.click(chip("Vessels"), 700);
	await expect(tally).toHaveText("All 8 shown");
	sam.did("layers-hide");

	await sam.caption("Double-click for only that one", 500);
	const at = await sam.center(chip("Glands"));
	await sam.moveTo(at);
	await sam.page.mouse.dblclick(at.x, at.y);
	await sam.pause(900);
	await expect(chip("Glands")).toHaveAttribute("aria-pressed", "true");
	await expect(chip("Vessels")).toHaveAttribute("aria-pressed", "false");
	await sam.press("Show all", panel);
	await expect(tally).toHaveText("All 8 shown");
	sam.did("layers-only");

	await sam.caption("People are the same - hide everything one person drew", 500);
	const people = panel.getByRole("region", { name: "People" });
	await sam.click(people.locator(".co-chip").first(), 900);
	await expect(tally).toContainText("0 of 8 shown");
	await sam.click(people.locator(".co-chip").first(), 600);
	sam.did("layers-people");

	await sam.caption("A group opens from here too", 500);
	await rightClick(sam, chip("Vessels"), "Open group");
	await expect(panel.getByLabel("Group name")).toHaveValue("Vessels");
	await sam.pause(1100);
	await sam.click(panel.locator(".an-back"));
	sam.did("layers-open-group");
}

async function yours(sam, panel) {
	const page = sam.page;
	await sam.caption("Collections: everything of yours on this slide", 500);
	await sam.press("Switch", panel);
	const own = panel.getByRole("region", { name: "Your own" });
	const title = own.locator(".co-row-title");
	const menu = async (item) => more(sam, own, `More for ${await title.textContent()}`, item);

	await sam.caption("Rename it", 500);
	await menu("Rename");
	await retype(sam, panel.getByLabel("Collection name"), "Slide review");
	await page.keyboard.press("Enter");
	await expect(title).toHaveText("Slide review", { timeout: 8000 });
	sam.did("collection-rename");

	await sam.caption("Let others look at it, read only", 500);
	const share = panel.getByLabel("Let others view it");
	await sam.click(share);
	await expect(share).toBeChecked({ timeout: 8000 });
	await expect(own.getByText("read-only")).toBeVisible();
	await sam.pause(700);
	sam.did("collection-share");
	await sam.click(share);
	await expect(share).not.toBeChecked({ timeout: 8000 });

	await sam.caption("Export it as GeoJSON", 500);
	const download = page.waitForEvent("download");
	await menu("Export");
	expect((await download).suggestedFilename()).toMatch(/\.(geo)?json$/);
	sam.did("collection-export");
	await sam.pause(900);

	await sam.caption("Import GeoJSON, with a look at what's in it first", 500);
	const file = join(tmpdir(), "playback-import.geojson");
	writeFileSync(file, JSON.stringify(geoJsonSquares(60)));
	const chooser = page.waitForEvent("filechooser");
	await menu("Import");
	await (await chooser).setFiles(file);
	const preview = panel.getByRole("heading", { name: "Import GeoJSON" });
	await expect(preview).toBeVisible({ timeout: 8000 });
	await sam.pause(1500);
	await sam.click(panel.locator(".co-foot .pn-btn-primary"));
	await expect(preview).toHaveCount(0, { timeout: 15_000 });
	sam.did("collection-import");
	await sam.pause(900);

	await sam.caption("A long list goes page by page", 500);
	const annotations = await openPanel(sam, "Annotations");
	await openSaved(sam, annotations, 68);
	await unfold(sam, annotations, "Ungrouped");
	const rows = annotations.locator(".gl-row");
	await expect(rows).toHaveCount(50, { timeout: 8000 });
	const next = annotations.getByRole("button", { name: /^Next page|^Next/ }).first();
	await sam.click(next);
	// 18 more, with the 6 in groups folded away.
	await expect(rows).toHaveCount(12, { timeout: 8000 });
	await sam.pause(500);
	await sam.click(annotations.getByRole("button", { name: /^Previous/ }).first());
	await expect(rows).toHaveCount(50, { timeout: 8000 });
	sam.did("saved-pager");
	await sam.pause(700);
}

async function history(sam, collections) {
	const annotations = sam.panel("Annotations");

	await sam.caption("History: every change is kept. Change one annotation, then delete another by accident", 600);
	const search = annotations.getByLabel("Search saved annotations");
	await sam.type(search, "one");
	await openRow(sam, annotations, "First one");
	await sam.press("Edit", row(annotations, "First one"));
	const label = annotations.getByLabel("Label");
	await sam.click(label, 150);
	await sam.page.keyboard.press("End");
	await sam.page.keyboard.type(" edited", { delay: 45 });
	await sam.pause(900);
	await sam.press("Done", annotations);
	await expect(row(annotations, "First one edited")).toBeVisible({ timeout: 8000 });
	await more(sam, annotations, "More options for Keep this one", "Delete");
	await expect(row(annotations, "Keep this one")).toHaveCount(0, { timeout: 10_000 });
	await sam.pause(700);

	await sam.caption("It's all in the collection's history", 500);
	await sam.click(tab(collections, "History"));
	const rows = collections.locator(".co-list .pn-row-main");
	await expect(rows.first()).toBeVisible({ timeout: 8000 });
	await sam.pause(900);
	sam.did("history-list");

	await sam.caption("Newest or oldest first", 500);
	await sam.click(collections.getByLabel("Newest first - show oldest first"));
	await expect(collections.getByLabel("Oldest first - show newest first")).toBeVisible();
	await sam.pause(700);
	await sam.click(collections.getByLabel("Oldest first - show newest first"));
	sam.did("history-order");

	await sam.caption("Filter by kind of change", 500);
	const all = await rows.count();
	await sam.click(collections.locator(".saved-filter-toggle").first());
	await sam.click(filterSection(sam, "Kind").locator(".saved-filter-chip").filter({ hasText: /delet/i }).first());
	await expect.poll(() => rows.count()).toBeLessThan(all);
	await sam.pause(600);
	sam.did("history-filter");
	await sam.press("Clear all", filters(sam));
	await sam.press("Done", filters(sam));

	await sam.caption("Open a change to see what it did", 500);
	await sam.click(rows.filter({ hasText: "Changed an annotation" }).first());
	await expect(collections.locator(".history-change").first()).toBeVisible({ timeout: 8000 });
	await sam.pause(1500);
	await sam.click(collections.locator(".co-back"));
	sam.did("history-detail");

	await sam.caption("Put back brings a deleted one straight back", 500);
	await sam.click(rows.filter({ hasText: /delet/i }).first());
	await sam.press("Put back", collections);
	await expect(row(annotations, "Keep this one")).toHaveCount(1, { timeout: 10_000 });
	await sam.pause(900);
	sam.did("history-put-back");

	await sam.caption("One annotation has its own timeline", 500);
	await openRow(sam, annotations, "First one edited");
	await sam.press("History", row(annotations, "First one edited"));
	await expect(annotations.getByRole("heading", { name: /History of/ })).toBeVisible({ timeout: 8000 });
	await sam.pause(1100);
	await sam.caption("And it can go back to any point on it", 500);
	await sam.click(annotations.locator(".history-version-back").first());
	await sam.pause(900);
	await sam.click(annotations.locator(".co-foot .pn-btn-primary"));
	await expect(annotations.getByRole("heading", { name: /History of First one$/ })).toBeVisible({ timeout: 10_000 });
	sam.did("history-item");
	await sam.pause(900);
	await sam.click(annotations.locator(".co-back"));

	await sam.caption("Or put the whole collection back to a moment - before the import", 500);
	await sam.click(collections.locator(".co-back"));
	await expect(rows.first()).toBeVisible({ timeout: 8000 });
	// The second one added, the oldest being the first.
	const added = rows.filter({ hasText: "Added an annotation" });
	await sam.click(added.nth((await added.count()) - 2));
	await more(sam, collections, "More for this change", "Put whole collection back to here…");
	const go = sam.button("Put it all back", collections);
	await expect(go).toBeVisible({ timeout: 10_000 });
	await sam.pause(1800);
	await sam.click(go);
	await expect(toast(sam, "Put the collection back")).toBeVisible({ timeout: 10_000 });
	await expect(tab(annotations, "Saved")).toHaveText("Saved (2)", { timeout: 10_000 });
	sam.did("history-rollback");
	await sam.pause(1500);
}

export async function collections({ sam }) {
	await sam.caption("Collections: what's on this slide, whose it is, and everything that's changed");
	await sam.zoomAt(TISSUE, 1);
	await sam.tool("Annotations");
	const annotations = sam.panel("Annotations");
	await sam.click(shape(annotations, "Rectangle"));
	await drawTwoClick(sam, around(MIDDLE, -150, -80), around(MIDDLE, 120, 60));
	await saveAnnotation(sam, "First one");
	await drawTwoClick(sam, around(MIDDLE, -150, 100), around(MIDDLE, 120, 240));
	await saveAnnotation(sam, "Keep this one");

	await sam.caption("A few more, in two groups", 500);
	const quick = annotations.getByLabel("Save every shape with these details");
	await sam.click(quick);
	await sam.type(annotations.getByPlaceholder("Used for every shape"), "Mark", 30);
	await drawGroup(sam, annotations, "Vessels", 1200);
	await sam.click(annotations.getByRole("button", { name: "#0913FB", exact: true }));
	await drawGroup(sam, annotations, "Glands", 1330);
	await expect(savedTabButton(annotations, 8)).toBeVisible({ timeout: 10_000 });
	await sam.click(quick);
	await closePanel(sam, "Annotations");

	await sam.tool("Collections");
	const panel = sam.panel("Collections");
	await onTheMap(sam, panel);
	// Beside the Annotations panel, not over its list.
	await dragPanel(sam, "Collections", { x: 700, y: 60 });
	await yours(sam, panel);
	await history(sam, panel);
}
