// A volume: serial sections of one liver, stepped through, drawn on and
// turned into a block. On the "liver" slide, 15 slices.
import {
	around,
	countDots,
	dragPanel,
	drawTwoClick,
	expect,
	openPanel,
	openRow,
	retype,
	rightClick,
	row,
	saveAnnotation,
	saveCount,
	shape,
	slideTo,
	tab,
	tally,
	toast,
} from "./helpers.js";

export const VOLUME = "liver";
const SLICES = 15;

// Somewhere on the tissue, at the size recordings use.
const ON_TISSUE = { x: 900, y: 420 };

function depth(person) {
	return person.panel("Depth");
}

// "Slice 3 of 15", at the top of the Depth tab.
function sliceText(person) {
	return depth(person).locator(".depth-slice-label");
}

async function onSlice(person, n) {
	await expect(sliceText(person)).toHaveText(`Slice ${n} of ${SLICES}`, { timeout: 10_000 });
}

export const openDepth = (person) => openPanel(person, "Depth - move through the slices", "Depth");

async function openVolume(person) {
	const url = new URL(person.page.url());
	url.searchParams.set("slide", VOLUME);
	await person.page.goto(url.toString());
	await person.tiles();
}

export async function depthAlone({ sam }) {
	const page = sam.page;
	await openVolume(sam);

	await sam.caption("A volume: 15 sections cut one after another through a liver, lined up");
	await openDepth(sam);
	const panel = depth(sam);
	await expect(panel).toBeVisible();
	const start = Number((await sliceText(sam).textContent()).match(/Slice (\d+)/)[1]);

	await sam.caption("Next and Previous step a slice at a time", 500);
	await sam.press("Next slice", panel);
	await onSlice(sam, start + 1);
	await sam.press("Previous slice", panel);
	await onSlice(sam, start);
	sam.did("depth-step");

	await sam.caption("or Page Down and Page Up", 500);
	await sam.clickAt(ON_TISSUE);
	await page.keyboard.press("PageDown");
	await onSlice(sam, start + 1);
	await sam.pause(500);
	await page.keyboard.press("PageUp");
	await onSlice(sam, start);
	sam.did("depth-keys");

	await sam.caption("The slider goes anywhere in the stack", 500);
	await slideTo(sam, panel.getByRole("slider", { name: "Slice" }), 2);
	await onSlice(sam, 3);
	sam.did("depth-slider");

	await sam.caption("A break in the row of marks is where sections are missing", 500);
	const gap = await panel.locator(".depth-mark").evaluateAll((marks) => marks.findIndex((mark) => mark.classList.contains("gap")));
	if (gap >= 0) {
		await rightClick(sam, sliceText(sam), "Go to slice…");
		await sam.type(page.locator(".pn-menu input"), String(gap + 1));
		await sam.press("Go", page.locator(".pn-menu"));
		await onSlice(sam, gap + 1);
		await expect(panel.locator(".depth-gap")).toContainText("Missing cuts before this slice");
		await sam.pause(1200);
		sam.did("depth-gap");
	}
	await sam.press(`Back to slice ${start}`, panel);
	await onSlice(sam, start);
	await rightClick(sam, sliceText(sam), "First slice");
	await onSlice(sam, 1);
	await sam.press("Next slice", panel);
	await sam.press("Next slice", panel);
	await onSlice(sam, 3);
	sam.did("depth-slice-menu");

	await dragPanel(sam, "Depth", { x: 1300, y: 60 });
	await sam.caption("A shape drawn on a volume goes on the slice it was drawn on");
	await openPanel(sam, "Annotations");
	const annotations = sam.panel("Annotations");
	await sam.click(shape(annotations, "Rectangle"));
	await drawTwoClick(sam, { x: ON_TISSUE.x - 120, y: ON_TISSUE.y - 80 }, { x: ON_TISSUE.x + 60, y: ON_TISSUE.y + 40 });
	await expect(annotations.locator(".ff-every")).toContainText("not just slice 3");
	await saveAnnotation(sam, "On slice 3");
	await sam.click(tab(annotations, "Saved"));
	await expect(row(annotations, "On slice 3")).toContainText("Slice 3");
	sam.did("depth-shape-on-slice");

	await sam.caption("On another slice it isn't drawn; viewing it goes back to its slice", 500);
	await sam.press("Next slice", panel);
	await onSlice(sam, 4);
	await openRow(sam, annotations, "On slice 3");
	await sam.press("View on map", row(annotations, "On slice 3"));
	await onSlice(sam, 3);
	await sam.press("Stop viewing", row(annotations, "On slice 3"));
	sam.did("depth-view-on-slice");

	await sam.caption("A cell count belongs to the slice it was counted on", 500);
	await openPanel(sam, "Cell Count");
	const counter = sam.panel("Cell Count");
	await sam.press("Start counting", counter);
	await countDots(sam, ON_TISSUE, [
		[-40, -20],
		[10, 30],
		[50, -10],
	]);
	await expect(tally(counter)).toHaveText("3");
	await sam.caption("Off its slice its dots are hidden, and a click doesn't add to it", 500);
	await sam.press("Next slice", panel);
	await onSlice(sam, 4);
	await sam.clickAt(around(ON_TISSUE, 0, 60));
	await expect(toast(sam, "This count is on another slice")).toBeVisible({ timeout: 5000 });
	await expect(tally(counter)).toHaveText("3");
	await sam.press("Go back to it", counter);
	await onSlice(sam, 3);
	sam.did("depth-count-off-slice");
	await sam.press("Stop counting", counter);
	await saveCount(sam, "Counted on 3");
	await sam.click(tab(counter, "Saved"));
	await expect(row(counter, "Counted on 3")).toContainText("Slice 3");
	sam.did("depth-count-on-slice");

	await sam.caption("3D shows the stack as a block");
	await openDepth(sam);
	await sam.press("3D", depth(sam));
	await expect(page.locator(".volume-view canvas")).toBeVisible({ timeout: 20_000 });
	await expect(page.locator(".volume-view-status")).toHaveCount(0, { timeout: 30_000 });
	await sam.pause(1500);
	sam.did("depth-block");

	await sam.caption("Drag to turn it", 500);
	const view = await page.locator(".volume-view").boundingBox();
	const middle = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
	await sam.drag([middle, { x: middle.x + 160, y: middle.y - 60 }], { stepsEach: 20 });
	sam.did("depth-turn");

	await sam.caption("Draw only some of the slices", 500);
	const drawn = depth(sam).locator(".depth-value").first();
	await slideTo(sam, depth(sam).getByRole("slider", { name: "First slice drawn" }), 5);
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Last slice drawn" }), 10);
	await expect(drawn).not.toHaveText(`1-${SLICES}`);
	await sam.pause(1200);
	await rightClick(sam, drawn, `Draw all ${SLICES} slices`);
	await expect(drawn).toHaveText(`1-${SLICES}`);
	sam.did("depth-range");

	await sam.caption("Cut it open on an axis, and move the cut", 500);
	await sam.press("X", depth(sam));
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Where" }), 0.4);
	await expect(depth(sam).getByRole("button", { name: "X", exact: true })).toHaveAttribute("aria-pressed", "true");
	sam.did("depth-cut");

	await sam.caption("Opacity, and how deep it's drawn", 500);
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Opacity" }), 0.5);
	await expect(depth(sam).locator(".pn-sl").filter({ hasText: "Opacity" })).toContainText("50%");
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Depth", exact: true }), 2);
	await expect(depth(sam).locator(".pn-sl").filter({ hasText: /^Depth/ })).toContainText("x2");
	await slideTo(sam, depth(sam).getByRole("slider", { name: "Gap between slices" }), 3);
	await sam.pause(900);
	await sam.caption("True depth is as thick as the sections really are", 500);
	await sam.press("True depth", depth(sam));
	await expect(depth(sam).locator(".pn-sl").filter({ hasText: /^Depth/ })).toContainText("True");
	await sam.pause(1200);
	await sam.press("Outline and grid", depth(sam));
	await sam.pause(1200);
	sam.did("depth-block-settings");

	await sam.caption("Reset view puts the block back", 500);
	await rightClick(sam, sam.button("Block", depth(sam)), "Reset block settings");
	await sam.press("Reset view", depth(sam));
	await sam.pause(700);
	sam.did("depth-reset");

	await sam.caption("Click the tissue to open that slice in 2D", 500);
	const onBlock = { x: middle.x, y: middle.y + 150 };
	await sam.clickAt(onBlock);
	await expect(page.locator(".volume-view")).toHaveCount(0, { timeout: 8000 });
	await sam.tiles();
	await sam.pause(1000);
	await sam.press("3D", depth(sam));
	await expect(page.locator(".volume-view canvas")).toBeVisible({ timeout: 20_000 });
	await expect(page.locator(".volume-view-status")).toHaveCount(0, { timeout: 30_000 });
	await sam.pause(1000);
	sam.did("depth-open-slice");

	await sam.caption("Mark a box round something that runs through the slices");
	await sam.press("Mark a box", depth(sam));
	// After Reset view the middle of the block is the gap between the liver's
	// two pieces; the lower sheet is just below it.
	const first = { x: middle.x - 60, y: middle.y + 120 };
	const second = { x: middle.x + 70, y: middle.y + 190 };
	await sam.clickAt(first);
	await sam.moveTo(second);
	await sam.pause(600);
	await sam.clickAt(second);
	await sam.caption("A third click says how deep", 500);
	const deep = { x: second.x + 20, y: second.y - 15 };
	await sam.moveTo(deep);
	await sam.pause(600);
	await sam.clickAt(deep);
	const form = depth(sam).locator(".depth-marker-form");
	await expect(form).toBeVisible({ timeout: 5_000 });
	await sam.caption("Name it, and set which slices it spans", 500);
	const label = form.locator('input[type="text"]');
	await label.fill("");
	await sam.type(label, "Duct");
	// Typed, as fill adds to what's in a number box in Firefox.
	await retype(sam, form.locator('input[type="number"]').nth(0), "4");
	await retype(sam, form.locator('input[type="number"]').nth(1), "9");
	await sam.pause(400);
	await sam.press("Save", form);
	await expect(form).toHaveCount(0);
	sam.did("depth-marker");

	await sam.caption("In 2D it's only on the slices it spans", 500);
	await openPanel(sam, "Annotations");
	await expect(row(sam.panel("Annotations"), "Duct")).toContainText("3D · slices 4 to 9", { timeout: 10_000 });
	await openDepth(sam);
	await sam.press("2D", depth(sam));
	await expect(page.locator(".volume-view")).toHaveCount(0);
	sam.did("depth-marker-flat");

	await sam.caption("A marker can be made deeper after it's saved", 500);
	await openPanel(sam, "Annotations");
	await openRow(sam, annotations, "Duct");
	await sam.press("Edit", row(annotations, "Duct"));
	const last = annotations.getByRole("spinbutton", { name: "Last slice" });
	await sam.click(last, 150);
	await page.keyboard.press("Control+A");
	await page.keyboard.type("12", { delay: 80 });
	await sam.pause(1200);
	await sam.press("Done", annotations);
	await expect(row(annotations, "Duct")).toContainText("3D · slices 4 to 12", { timeout: 8000 });
	sam.did("depth-marker-edit");

	await sam.caption("and a 2D shape put on every slice", 500);
	await openRow(sam, annotations, "On slice 3");
	await sam.press("Edit", row(annotations, "On slice 3"));
	await sam.click(annotations.getByLabel("On every slice"));
	await sam.pause(800);
	await sam.press("Done", annotations);
	await expect(row(annotations, "On slice 3")).not.toContainText("Slice 3", { timeout: 8000 });
	sam.did("depth-every-slice");

	// Both came from the store, not just this page: still there after a reload.
	await page.reload();
	await sam.tiles();
	await openPanel(sam, "Annotations");
	await sam.click(tab(annotations, "Saved"));
	await expect(row(annotations, "Duct")).toContainText("3D · slices 4 to 12", { timeout: 10_000 });
	await expect(row(annotations, "On slice 3")).not.toContainText("Slice 3");
	await sam.pause(800);
}
