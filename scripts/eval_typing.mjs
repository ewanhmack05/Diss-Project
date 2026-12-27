// Two people typing in one notes box at the same moment, in the real viewer: two
// signed in browsers in a session, through the hub. Counts how often everything
// they typed is there, whole, and the same on both screens. eval_text_merge.mjs is
// the merge on its own, without the viewer. See docs/evaluation.md.
//
// Needs everything running, Chrome, and playback's node_modules. Uses its two made
// up people (playback-sam and playback-jo), and clears what they've got on the slide
// before and after.
//
//   node scripts/eval_typing.mjs
//   node scripts/eval_typing.mjs --tries 5 --json typing.json
//
// Exits 1 if any try went wrong.

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const BASE = "Beside a small vessel. ";
const SAM = "Not a fold. ";
const JO = "Seen on sections 23 to 26. ";

// How long each takes over a key, in ms. Jo types at the end of the box.
const CASES = [
	{ name: "One at a time", sam: 90, jo: 60, inTurn: true },
	{ name: "At once, 30ms a key", sam: 30, jo: 30 },
	{ name: "At once, 60 and 90ms a key", sam: 90, jo: 60 },
	{ name: "At once, 150 and 200ms a key", sam: 200, jo: 150 },
	{ name: "At once, in the same place", sam: 90, jo: 60, samAt: "End" },
];

// Whole, once each, with nothing else in there, and the same for both.
function wentRight(samSees, joSees) {
	return samSees === joSees && samSees.length === BASE.length + SAM.length + JO.length && [BASE, SAM, JO].every((part) => samSees.includes(part));
}

function parseArgs(argv) {
	const options = { tries: 20, json: null };
	for (let i = 0; i < argv.length; i += 2) {
		const value = argv[i + 1];
		if (argv[i] === "--tries" && Number.isInteger(Number(value)) && Number(value) > 0) options.tries = Number(value);
		else if (argv[i] === "--json" && value) options.json = value;
		else throw new Error("Takes --tries N and --json FILE");
	}
	return options;
}

function table(results) {
	const rows = results.map(({ name, tries, right }) => `| ${name} | ${tries} | ${right} |`);
	return ["| Typing | Tries | Right |", "| --- | --- | --- |", ...rows].join("\n");
}

async function main() {
	const { tries, json } = parseArgs(process.argv.slice(2));
	const { chromium } = createRequire(new URL("../playback/record.js", import.meta.url))("playwright");
	const { Actor } = await import("../playback/lib/actor.js");
	const { DEFAULTS } = await import("../playback/lib/options.js");
	const { collectionsToDelete, ensurePeople, PASSWORD, PEOPLE } = await import("../playback/lib/people.js");
	const scene = await import("../playback/scenes/helpers.js");

	// What they own on the slide showing, which ends a session left from last time.
	async function clear(page) {
		const { token, collections } = await page.evaluate(async () => {
			const key = Object.keys(sessionStorage).find((name) => name.startsWith("oidc.user:"));
			const token = JSON.parse(sessionStorage.getItem(key)).access_token;
			const slide = new URL(location.href).searchParams.get("slide");
			const response = await fetch(`/store/collections?slideId=${encodeURIComponent(slide)}`, { headers: { Authorization: `Bearer ${token}` } });
			if (!response.ok) throw new Error(`listing collections on ${slide}: ${response.status}`);
			return { token, collections: await response.json() };
		});
		for (const id of collectionsToDelete(collections)) {
			const status = await page.evaluate(
				async ({ id, token }) => (await fetch(`/store/collections/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } })).status,
				{ id, token },
			);
			if (status >= 300) throw new Error(`deleting collection ${id}: ${status}`);
		}
	}

	async function signIn(browser, name) {
		const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 960, height: 900 } })).newPage();
		const toolbar = page.locator("[data-testid=toolbar]");
		await page.goto(`${DEFAULTS.url}/?slide=003`);
		await page.fill("#username", PEOPLE[name].username);
		await page.fill("#password", PASSWORD);
		await page.click("#kc-login");
		await toolbar.waitFor();
		await clear(page);
		await page.reload();
		await toolbar.waitFor();
		const actor = new Actor(page, name);
		await actor.tiles();
		return actor;
	}

	await ensurePeople(DEFAULTS);
	const browser = await chromium.launch({ channel: "chrome", args: ["--ignore-gpu-blocklist", "--enable-webgl"] });
	const results = [];
	try {
		const [sam, jo] = [await signIn(browser, "sam"), await signIn(browser, "jo")];
		[sam.others, jo.others] = [[jo], [sam]];
		await scene.startTogether(sam, jo);
		for (const person of [sam, jo]) {
			await scene.closePanel(person, "Collaboration");
			await person.tool("Annotations");
		}
		const [samPanel, joPanel] = [sam.panel("Annotations"), jo.panel("Annotations")];
		await sam.click(scene.shape(samPanel, "Rectangle"));
		await scene.drawTwoClick(sam, { x: 600, y: 300 }, { x: 760, y: 420 });
		await scene.saveAnnotation(sam, "Typing");
		await scene.seesSaved(jo, joPanel, "Typing");
		await scene.openSaved(sam, samPanel, 1);
		for (const [person, panel] of [[sam, samPanel], [jo, joPanel]]) {
			await scene.openRow(person, panel, "Typing");
			await person.press("Edit", scene.row(panel, "Typing"));
		}
		const [samNotes, joNotes] = [samPanel.getByLabel("Notes"), joPanel.getByLabel("Notes")];
		await sam.pause(1500);

		for (const { name, inTurn, samAt = "Home", ...delay } of CASES) {
			const wrong = [];
			for (let i = 0; i < tries; i++) {
				await samNotes.fill(BASE);
				await sam.page.waitForTimeout(700);
				await joNotes.click();
				await jo.page.keyboard.press("Control+End");
				await samNotes.click();
				await sam.page.keyboard.press(`Control+${samAt}`);
				const joTypes = jo.page.keyboard.type(JO, { delay: delay.jo });
				if (inTurn) await joTypes;
				await Promise.all([joTypes, sam.page.keyboard.type(SAM, { delay: delay.sam })]);
				await sam.page.waitForTimeout(1200);
				const [samSees, joSees] = [await samNotes.inputValue(), await joNotes.inputValue()];
				if (!wentRight(samSees, joSees)) wrong.push({ samSees, joSees });
			}
			results.push({ name, tries, right: tries - wrong.length, wrong });
			console.log(`${name}: ${tries - wrong.length} of ${tries} right`);
			for (const { samSees, joSees } of wrong) console.log(`  Sam ${JSON.stringify(samSees)}\n  Jo  ${JSON.stringify(joSees)}`);
		}
		await clear(sam.page);
		await clear(jo.page);
	} finally {
		await browser.close();
	}
	console.log(`\n${table(results)}`);
	if (json) writeFileSync(json, `${JSON.stringify(results, null, 2)}\n`);
	if (results.some(({ wrong }) => wrong.length)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

export { parseArgs, table, wentRight };
