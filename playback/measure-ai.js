// Measures how the viewer copes with a whole slide of AI outlines: loads a
// run's _cells_for_app.geojson into the AI panel, then times zoom steps, pans
// (view stops until drawn) and the frame rate while dragging, zoomed in and out.
//
//   node measure-ai.js FILE [--slide 003] [--at X,Y] [--in 1.9] [--url https://localhost:5173] [--headed]
//
// --at is a map point in tissue to zoom in on (the default is in 003's).
// --in is the zoom for the zoomed-in pans and drag, map units a pixel: the
// default is just under OUTLINE_MAX_RESOLUTION in aiTiles.ts, the most
// outlines the viewer ever draws at once.
// Needs the stack running (python scripts/run_all.py). Signs in as the
// recording's Sam, so run node record.js once first.
import { execSync } from "node:child_process";
import { chromium } from "playwright";
import { PASSWORD, PEOPLE } from "./lib/people.js";
import { frameStats } from "./lib/measure.js";

const args = process.argv.slice(2);
const option = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : fallback;
};
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) {
	console.error("usage: node measure-ai.js FILE [--slide 003] [--at X,Y] [--in 1.9] [--url URL] [--headed]");
	process.exit(2);
}
const slide = option("slide", "003");
const at = option("at", "61598,-94502").split(",").map(Number);
const base = option("url", "https://localhost:5173");
const zoomedIn = Number(option("in", "1.9"));

// Every Chrome process this script started, in MB. Windows only.
function chromeMB() {
	try {
		const out = execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"Name='chrome.exe'\\" | Where-Object CommandLine -like '*playwright*' | Measure-Object WorkingSetSize -Sum).Sum"`);
		return Math.round(Number(out.toString()) / 1e6);
	} catch {
		return null;
	}
}

const browser = await chromium.launch({
	channel: "chrome",
	headless: !args.includes("--headed"),
	// D3D11 is the real GPU on Windows; without it headless Chrome draws slower.
	args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
	const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1600, height: 900 } })).newPage();
	await page.goto(`${base}/?slide=${slide}`);
	await page.locator("#username").waitFor({ timeout: 30_000 });
	await page.fill("#username", PEOPLE.sam.username);
	await page.fill("#password", PASSWORD);
	await page.click("#kc-login");
	await page.locator("[data-testid=toolbar]").waitFor({ timeout: 30_000 });
	await page.waitForTimeout(3000);

	const renderer = await page.evaluate(() => {
		const gl = document.createElement("canvas").getContext("webgl2");
		const info = gl?.getExtension("WEBGL_debug_renderer_info");
		return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
	});
	console.log(`Drawing on ${renderer}`);
	await page.click('button[title="AI"]');
	const started = Date.now();
	await page.locator(".ai-panel input[type=file]").setInputFiles(file);
	await page.locator(".ai-run", { hasText: "From a file" }).waitFor({ timeout: 120_000 });
	console.log(`Loaded ${file} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
	await page.waitForTimeout(3000);

	const result = await page.evaluate(async ({ at, zoomedIn }) => {
		// The map isn't on window in a production build, so find it through
		// React: the first hook ref holding something with a view and layers.
		const findMap = () => {
			for (let el = document.querySelector(".ol-viewport"); el; el = el.parentElement) {
				const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
				for (let f = key && el[key]; f; f = f.return) {
					for (let h = f.memoizedState; h && typeof h === "object" && "next" in h; h = h.next) {
						const v = h.memoizedState?.current;
						if (v && typeof v.getView === "function" && typeof v.getLayers === "function") return v;
					}
				}
			}
		};
		const map = window.viewerMap?.map ?? findMap();
		const view = map.getView();
		const settled = (change) =>
			new Promise((resolve) => {
				const t = performance.now();
				const timer = setTimeout(() => resolve(null), 60_000);
				map.once("rendercomplete", () => {
					clearTimeout(timer);
					resolve(Math.round(performance.now() - t));
				});
				change();
				map.render();
			});
		const drag = async (dx, dy) => {
			const times = [];
			let on = true;
			const tick = (now) => {
				times.push(now);
				if (on) requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
			const c = view.getCenter();
			await new Promise((r) => view.animate({ center: [c[0] + dx, c[1] + dy], duration: 2000 }, r));
			on = false;
			return times;
		};
		const out = { zoom: [], pans: [] };
		await settled(() => view.setCenter(at));
		for (const res of [256, 64, 16, 8, zoomedIn, 1]) out.zoom.push({ res, ms: await settled(() => view.setResolution(res)) });
		await settled(() => view.setResolution(zoomedIn));
		for (let i = 0; i < 5; i++) {
			const c = view.getCenter();
			out.pans.push(await settled(() => view.setCenter([c[0] + 2500, c[1] - 1200])));
		}
		out.dragIn = await drag(4000, 2000);
		await settled(() => view.setResolution(32));
		out.dragOut = await drag(40000, 20000);
		gc();
		await new Promise((r) => setTimeout(r, 500));
		gc();
		out.heapMB = Math.round(performance.memory.usedJSHeapSize / 1e6);
		return out;
	}, { at, zoomedIn });

	const sorted = [...result.pans].sort((a, b) => a - b);
	console.log(`Zoom steps (map units a pixel: ms until drawn): ${result.zoom.map((z) => `${z.res}: ${z.ms}`).join(", ")}`);
	console.log(`Pans zoomed in at ${zoomedIn}: median ${sorted[2]} ms until drawn, max ${sorted[4]} ms`);
	for (const [name, times] of [["in", result.dragIn], ["out", result.dragOut]]) {
		const s = frameStats(times);
		console.log(`Dragging zoomed ${name}: ${s.fps} fps, median frame ${s.median} ms, 95th ${s.p95} ms`);
	}
	console.log(`Memory: JS heap ${result.heapMB} MB after GC, Chrome ${chromeMB() ?? "?"} MB in all`);
} finally {
	await browser.close();
}
