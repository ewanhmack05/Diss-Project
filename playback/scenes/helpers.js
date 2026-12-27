import { expect } from "playwright/test";

export { expect };

export const SLIDE = "003";
export const SLIDE_SIZE = { width: 101832, height: 219976 };

// Where the tissue is on slide 003 before zooming. Zooming keeps the point under
// the pointer still, so aiming here leaves tissue filling the view.
export const TISSUE = { x: 800, y: 330 };
export const TISSUE_NARROW = { x: 480, y: 330 };

// Clear of the panels, which open over the left of the map.
export const MIDDLE = { x: 1000, y: 430 };
export const MIDDLE_NARROW = { x: 720, y: 400 };

export const DOTS = [
	[-90, -60],
	[-30, -85],
	[40, -50],
	[85, -10],
	[20, 15],
	[-55, 25],
	[-100, 60],
	[-10, 75],
	[60, 60],
	[105, 80],
];

export function around(center, dx, dy) {
	return { x: center.x + dx, y: center.y + dy };
}

export async function fillName(person, placeholder, label, notes) {
	const field = person.page.getByPlaceholder(placeholder);
	await person.type(field, label);
	if (notes) await person.type(person.page.locator(".an-panel, .cc-panel").locator("textarea").first(), notes, 25);
}

export async function saveAnnotation(person, label, notes) {
	await fillName(person, "Name this annotation", label, notes);
	await person.press("Save", person.page.locator(".ff-foot"));
	await person.pause(700);
}

export async function saveCount(person, label, notes) {
	await fillName(person, "Name this count", label, notes);
	await person.press("Save", person.page.locator(".cc-foot"));
	await person.pause(700);
}

export async function drawPolygon(person, points) {
	for (const point of points) {
		await person.clickAt(point);
		await person.pause(160);
	}
	await person.clickAt(points[0]);
	await person.pause(450);
}

export async function drawTwoClick(person, from, to) {
	await person.clickAt(from);
	await person.pause(130);
	await person.moveTo(to);
	await person.clickAt(to);
	await person.pause(450);
}

export function shape(panel, label) {
	return panel.getByRole("button", { name: label, exact: true });
}

// One of the tabs along the top of a panel. Some have a count after the name.
export function tab(panel, name) {
	return panel
		.locator(".pn-seg")
		.first()
		.getByRole("button", { name: new RegExp(`^${name}( ?\\(?[\\d,]+\\)?)?$`) });
}

export function savedTabButton(panel, count) {
	return panel.getByRole("button", { name: `Saved (${count})`, exact: true });
}

export async function openSaved(person, panel, count) {
	const button = savedTabButton(panel, count);
	await expect(button).toBeVisible({ timeout: 10_000 });
	await person.click(button);
	return button;
}

// A saved annotation or count in its list.
export function row(panel, label) {
	return panel.locator(".gl-row").filter({ has: panel.page().locator(".gl-name", { hasText: label }) });
}

export async function openRow(person, panel, label) {
	const found = row(panel, label).first();
	if ((await found.getAttribute("class")).includes("open")) return;
	await person.click(found.locator(".pn-row-main"));
}

// A group's heading, in Saved and on the Groups tabs. A Saved list with more
// than one starts folded.
export function group(panel, name) {
	return panel.locator(".gl-group").filter({ has: panel.page().locator(".gl-group-name", { hasText: new RegExp(`^${name}$`) }) });
}

export function groupCount(panel, name) {
	return group(panel, name).locator(".gl-group-h .pn-count");
}

export async function unfold(person, panel, name) {
	const heading = group(panel, name).locator(".gl-group-h .pn-row-main");
	await expect(heading).toBeVisible({ timeout: 10_000 });
	if ((await heading.getAttribute("aria-expanded")) === "false") await person.click(heading);
}

// Picks from the menu that's open, going into each one that opens another.
export async function pickItem(person, ...labels) {
	for (const label of labels) {
		await person.pause(450);
		await person.click(person.page.locator(".pn-menu").getByRole("menuitem", { name: label, exact: true }));
	}
}

// The three dots on a row or a panel, then what to pick from it.
export async function more(person, within, name, ...labels) {
	await person.click(within.getByRole("button", { name, exact: true }));
	await pickItem(person, ...labels);
}

export async function rightClick(person, target, ...labels) {
	const still = "x" in target;
	let at = still ? target : await person.center(target);
	await person.moveTo(at);
	// The overview map grows and shrinks as the pointer comes and goes, taking its label with it.
	for (let i = 0; i < 5 && !still; i++) {
		await person.pause(450);
		const now = await person.center(target);
		if (Math.hypot(now.x - at.x, now.y - at.y) < 2) break;
		at = now;
		await person.moveTo(at);
	}
	await person.page.mouse.click(at.x, at.y, { button: "right" });
	await expect(person.page.locator(".pn-menu")).toBeVisible();
	await pickItem(person, ...labels);
}

// A group's three dots open their menu under the headings below it, so this is
// the same menu from a right-click.
export async function groupMenu(person, panel, name, ...labels) {
	await rightClick(person, group(panel, name).locator(".gl-group-h .pn-row-main"), ...labels);
}

export async function closeMenu(person) {
	await person.page.keyboard.press("Escape");
	await expect(person.page.locator(".pn-menu")).toHaveCount(0);
}

// That someone else's save reached this person, by finding it in their list.
// Not by the tab's count - the live update goes out before the save, so the
// count another person sees can be one behind until the next change. With more
// than one group they start folded, so inGroup says which to open.
export async function seesSaved(person, panel, label, inGroup) {
	await person.pause(800);
	await person.click(tab(panel, "Saved"));
	if (inGroup) await unfold(person, panel, inGroup);
	await expect(row(panel, label)).toBeVisible({ timeout: 10_000 });
}

export async function countDots(person, center, offsets) {
	for (const [dx, dy] of offsets) {
		await person.clickAt(around(center, dx, dy));
		await person.pause(140);
	}
}

// The big number while counting.
export function tally(panel) {
	return panel.locator(".cc-big").first();
}

export async function closePanel(person, title) {
	await person.press(`Close ${title}`);
}

// A button in whatever dialog is showing.
export async function answerDialog(person, label) {
	const button = person.page.locator(".dialog-actions").getByRole("button", { name: label, exact: true });
	await expect(button).toBeVisible({ timeout: 10_000 });
	await person.pause(700);
	await person.click(button);
}

export function toast(person, text) {
	return person.page.locator(".toast").filter({ hasText: text });
}

export async function answerToast(person, text, label) {
	const found = toast(person, text);
	await expect(found).toBeVisible({ timeout: 10_000 });
	await person.pause(700);
	await person.click(found.getByRole("button", { name: label, exact: true }));
}

export function filters(person) {
	return person.page.getByRole("dialog", { name: "Filters" });
}

export function filterSection(person, title) {
	return filters(person)
		.locator(".saved-filter-section")
		.filter({
			has: person.page.locator(".saved-filter-section-title", { hasText: new RegExp(`^${title}$`) }),
		});
}

// The toolbar button toggles, so only pressed when the panel isn't up.
export async function openPanel(person, tool, title = tool) {
	if (!(await person.panel(title).isVisible())) await person.tool(tool);
	await expect(person.panel(title)).toBeVisible();
	return person.panel(title);
}

export async function retype(person, field, text) {
	await person.click(field, 150);
	await person.page.keyboard.press("Control+A");
	await person.page.keyboard.type(text, { delay: 60 });
	await person.pause(250);
}

// A panel's own sliders. Dragged from the thumb's middle - at either end that's
// a thumb's width in from the edge, where Actor.slide would start just off it.
const THUMB = 8;
export async function slideTo(person, slider, value) {
	await slider.scrollIntoViewIfNeeded();
	await person.pause(200);
	const box = await slider.boundingBox();
	const { min, max, now } = await slider.evaluate((input) => ({ min: Number(input.min), max: Number(input.max), now: Number(input.value) }));
	const x = (v) => box.x + THUMB + (box.width - 2 * THUMB) * Math.min(1, Math.max(0, (v - min) / (max - min)));
	const y = box.y + box.height / 2;
	await person.drag(
		[
			{ x: x(now), y },
			{ x: x(value), y },
		],
		{ stepsEach: 16 },
	);
}

export async function dragPanel(person, title, to, stepsEach = 20) {
	const handle = person.panel(title).locator(".draggable-panel-handle");
	const from = await person.center(handle);
	await person.drag([from, around(from, 12, 12), to], { stepsEach, stepMs: 14 });
	await person.pause(400);
}

// Saves a copy of one of a collection's annotations straight to the store, the
// way a script would, so no live update goes out with it.
export async function saveBehind(person, collectionName, label) {
	await person.page.evaluate(
		async ({ slide, collectionName, label }) => {
			const key = Object.keys(sessionStorage).find((name) => name.startsWith("oidc.user:"));
			const headers = { Authorization: `Bearer ${JSON.parse(sessionStorage.getItem(key)).access_token}`, "Content-Type": "application/json" };
			const collections = await (await fetch(`/store/collections?slideId=${encodeURIComponent(slide)}`, { headers })).json();
			const collection = collections.find((c) => c.collectionName.includes(collectionName));
			if (!collection) throw new Error(`no collection called ${collectionName}`);
			const { collectionId } = collection;
			const [first] = await (await fetch(`/store/annotations?collectionId=${collectionId}`, { headers })).json();
			const response = await fetch("/store/annotations", {
				method: "POST",
				headers,
				body: JSON.stringify({ ...first, id: crypto.randomUUID(), label, collectionId }),
			});
			if (!response.ok) throw new Error(`saving behind: ${response.status}`);
		},
		{ slide: SLIDE, collectionName, label },
	);
}

// The Active tab, once it says how many are in. The host's row of tabs has no
// room to show the number, but it's still in the text.
export function activeTab(panel, count) {
	return panel.locator(".rt-tabs button").filter({ hasText: new RegExp(`^Active\\s*${count}$`) });
}

// The two of them in one session. Returns their Collaboration panels, left open.
export async function startTogether(sam, jo, { maxEditors, policy } = {}) {
	await sam.tool("Collaboration");
	const samPanel = sam.panel("Collaboration");
	if (maxEditors) await retype(sam, samPanel.getByLabel("Editors through the link", { exact: true }), String(maxEditors));
	if (policy) await sam.press(policy, samPanel);
	await sam.press("Start a session", samPanel);
	await sam.press("Make a link", samPanel);
	const link = samPanel.getByLabel("Invite link");
	await expect(link).toHaveValue(/invite=/, { timeout: 10_000 });
	const invite = await link.inputValue();

	await jo.tool("Collaboration");
	const joPanel = jo.panel("Collaboration");
	await jo.type(joPanel.getByLabel("Invite code"), invite, 6);
	await jo.press("Join", joPanel);
	await jo.press("Join session");
	await expect(activeTab(samPanel, 2)).toBeVisible({ timeout: 15_000 });
	return { samPanel, joPanel, invite };
}

// A GeoJSON file of little squares near the tissue, for importing.
export function geoJsonSquares(count, { name = "Imported", centerX = SLIDE_SIZE.width / 2, centerY = SLIDE_SIZE.height * 0.38 } = {}) {
	const size = 900;
	const columns = Math.ceil(Math.sqrt(count));
	const features = [];
	for (let i = 0; i < count; i++) {
		const x = centerX + (i % columns) * size * 1.6 - (columns * size * 1.6) / 2;
		const y = centerY + Math.floor(i / columns) * size * 1.6 - (columns * size * 1.6) / 2;
		features.push({
			type: "Feature",
			geometry: {
				type: "Polygon",
				coordinates: [
					[
						[x, y],
						[x + size, y],
						[x + size, y + size],
						[x, y + size],
						[x, y],
					],
				],
			},
			properties: { label: `${name} ${i + 1}` },
		});
	}
	return { type: "FeatureCollection", name, features };
}
