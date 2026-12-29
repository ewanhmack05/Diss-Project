// Runs map_bench.js in a headless Chrome on the GPU, so the numbers don't
// depend on a browser window being on screen - a hidden tab throttles its
// frames and timers, and times nothing useful. Compares the annotation
// renderers at several counts in one go:
//
//   node --experimental-websocket scripts/map_bench_headless.mjs
//   node --experimental-websocket scripts/map_bench_headless.mjs --counts 10000 25000 50000 --renderers webgl custom --runs 3
//   node --experimental-websocket scripts/map_bench_headless.mjs --hide arrowheads tiles   // what's left costs what
//   node --experimental-websocket scripts/map_bench_headless.mjs --out bench.json
//   node --experimental-websocket scripts/map_bench_headless.mjs --compare compare.png
//   node --experimental-websocket scripts/map_bench_headless.mjs --cpu 4 --profile pan   // where the main thread goes
//
// --profile records a CPU profile of the last counted run, saves it as
// <name>-<count>-<renderer>.cpuprofile (open it in devtools' Performance
// panel) and prints the functions that took the most time themselves.
//
// Other hardware, without having it - two tiers that bracket it:
//
//   --cpu 4             Chrome's own CPU throttling (DevTools' "4x slowdown",
//                       what Lighthouse uses for a mid-range phone). Slows the
//                       main thread only - the GPU runs at full speed.
//   --gpu software      SwiftShader, Chrome's software WebGL, instead of the GPU
//                       - what a machine with no usable GPU gets (a VM, remote
//                       desktop, a blocklisted driver). The floor.
//
// Chrome can't slow a GPU down, so anything between the two is a projection.
//
// --compare runs map_compare.js instead - whether the custom layer draws
// what OpenLayers draws - and saves OL, custom and where they differ at
// 40 slide pixels a screen pixel to the file given.
//
// Needs the viewer's dev server (npm run dev:http, port 5174) and what it
// talks to: Keycloak, the tiler and annotation-store. Signs in as a test
// user from the realm (alice / password, as seed_stress.py does), opens the
// default slide, and opens the Annotations tool so the layer draws.
//
// The count is set in the page, not the database: past what's saved, saved
// shapes are copied, shifted a little so they don't sit on top of each other;
// under it, shapes are taken off. Every renderer gets the same shapes.
// Each count and renderer is a fresh page load, the first run a warm-up -
// the rest are kept. Node 22 and later don't need the flag.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function options(argv) {
	const opts = {
		url: "http://localhost:5174/",
		username: "alice",
		password: "password",
		counts: [10_000, 25_000, 50_000],
		renderers: ["webgl", "custom"],
		runs: 3,
		size: [1600, 900],
		chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
		out: null,
		port: 9333,
		hide: [],
		profile: null,
		compare: null,
		cpu: 1,
		gpu: "hardware",
	};
	for (let i = 2; i < argv.length; i++) {
		const name = argv[i].replace(/^--/, "");
		const values = [];
		while (argv[i + 1] && !argv[i + 1].startsWith("--")) values.push(argv[++i]);
		if (name === "counts") opts.counts = values.map(Number);
		else if (name === "renderers") opts.renderers = values;
		else if (name === "hide") opts.hide = values;
		else if (name === "size") opts.size = values[0].split("x").map(Number);
		else if (name === "runs" || name === "port" || name === "cpu") opts[name] = Number(values[0]);
		else if (name in opts) opts[name] = values[0];
		else throw new Error(`Unknown option --${name}`);
	}
	if (!(opts.cpu >= 1)) throw new Error("--cpu is a slowdown, 1 or more");
	if (!["hardware", "software"].includes(opts.gpu)) throw new Error("--gpu is hardware or software");
	return opts;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Longest one count and renderer can take before it's called a hang.
const ConfigTimeoutMs = 20 * 60_000;

// Just enough of the DevTools protocol: send a command, wait for its answer.
async function connect(wsUrl) {
	const socket = new WebSocket(wsUrl);
	await new Promise((resolve, reject) => {
		socket.onopen = resolve;
		socket.onerror = reject;
	});
	let next = 0;
	const waiting = new Map();
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		const pending = waiting.get(message.id);
		if (!pending) return;
		waiting.delete(message.id);
		if (message.error) pending.reject(new Error(message.error.message));
		else pending.resolve(message.result);
	};
	const send = (method, params = {}) =>
		new Promise((resolve, reject) => {
			const id = ++next;
			waiting.set(id, { resolve, reject });
			socket.send(JSON.stringify({ id, method, params }));
		});
	// Runs an expression in the page and gives back its value.
	const evaluate = async (expression) => {
		const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	};
	return { send, evaluate, close: () => socket.close() };
}

async function until(evaluate, expression, what, timeoutMs = 60_000) {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		if (await evaluate(expression).catch(() => false)) return;
		await sleep(250);
	}
	const where = await evaluate(`location.href + " - " + document.body.innerText.slice(0, 200).split(/\\s+/).join(" ")`).catch(() => "?");
	throw new Error(`Timed out waiting for ${what}, on ${where}`);
}

async function openViewer(page, opts, renderer) {
	const url = new URL(opts.url);
	// "default" leaves the address alone, so the viewer picks.
	if (renderer !== "default") url.searchParams.set("renderer", renderer);
	await page.send("Page.navigate", { url: url.toString() });
	// The viewer sends you to Keycloak once its own script has run.
	await until(page.evaluate, `!!document.querySelector("#username") || !!window.viewerMap`, "the viewer or the sign-in page");
	if (await page.evaluate(`!!document.querySelector("#username")`)) {
		await page.evaluate(`(() => {
			document.querySelector("#username").value = ${JSON.stringify(opts.username)};
			document.querySelector("#password").value = ${JSON.stringify(opts.password)};
			document.querySelector("#kc-form-login").submit();
		})()`);
	}
	await until(page.evaluate, `!!window.viewerMap && window.viewerMap.annotationsSource.getFeatures().length > 0`, "the slide and its annotations");
	await page.evaluate(`document.querySelector('button[title="Annotations"]').click()`);
	await until(page.evaluate, `window.viewerMap.layers.annotations.getVisible()`, "the annotations layer to show");
}

// Copies or removes saved shapes until there are `count`. Copies are
// shifted by a few hundred slide pixels so they're new shapes to draw, not
// the same ones twice.
const setCount = (count) => `(() => {
	const source = window.viewerMap.annotationsSource;
	const features = source.getFeatures();
	if (features.length > ${count}) {
		source.removeFeatures(features.slice(${count}));
	} else {
		const copies = [];
		for (let i = features.length; i < ${count}; i++) {
			const original = features[i % features.length];
			const copy = original.clone();
			const round = Math.floor(i / features.length);
			copy.getGeometry().translate(round * 313, round * -271);
			copies.push(copy);
		}
		source.addFeatures(copies);
	}
	return source.getFeatures().length;
})()`;

// Time each function spent itself (not in what it called), from a sampled
// CPU profile, biggest first.
function selfTimes(profile) {
	const byId = new Map(profile.nodes.map((n) => [n.id, n]));
	const ms = new Map();
	const total = (profile.endTime - profile.startTime) / 1000;
	profile.samples.forEach((id, i) => {
		const gap = (profile.timeDeltas[i + 1] ?? 0) / 1000;
		const { functionName, url, lineNumber } = byId.get(id).callFrame;
		const file = url.split("/").pop()?.split("?")[0] || "";
		const key = `${functionName || "(anonymous)"} ${file}${file ? `:${lineNumber + 1}` : ""}`;
		ms.set(key, (ms.get(key) ?? 0) + gap);
	});
	return [...ms]
		.sort((a, b) => b[1] - a[1])
		.map(([fn, t]) => ({ function: fn, ms: +t.toFixed(1), "%": +((100 * t) / total).toFixed(1) }));
}

function median(values) {
	const ordered = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
	if (!ordered.length) return null;
	const middle = ordered.length >> 1;
	return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

async function main() {
	const opts = options(process.argv);
	const bench = readFileSync(join(here, "map_bench.js"), "utf8");
	const profile = mkdtempSync(join(tmpdir(), "map-bench-"));
	const chrome = spawn(
		opts.chrome,
		[
			"--headless=new",
			`--remote-debugging-port=${opts.port}`,
			`--user-data-dir=${profile}`,
			`--window-size=${opts.size[0]},${opts.size[1]}`,
			"--force-device-scale-factor=1",
			...(opts.gpu === "software" ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--ignore-gpu-blocklist", "--enable-gpu"]),
			"--disable-renderer-backgrounding",
			"--disable-background-timer-throttling",
			"--no-first-run",
			"about:blank",
		],
		{ stdio: "ignore" },
	);
	const rows = [];
	const save = () => opts.out && writeFileSync(opts.out, JSON.stringify(rows, null, "\t"));
	try {
		let target;
		for (let i = 0; i < 40 && !target; i++) {
			await sleep(250);
			target = await fetch(`http://127.0.0.1:${opts.port}/json/list`)
				.then((r) => r.json())
				.then((list) => list.find((t) => t.type === "page"))
				.catch(() => undefined);
		}
		if (!target) throw new Error("Chrome didn't start");
		const attach = async (t) => {
			const tab = await connect(t.webSocketDebuggerUrl);
			await tab.send("Page.enable");
			await tab.send("Runtime.enable");
			return tab;
		};
		let page = await attach(target);

		if (opts.compare) {
			await openViewer(page, opts, "webgl");
			await page.evaluate(readFileSync(join(here, "map_compare.js"), "utf8"));
			const { results, kinds } = await page.evaluate(`window.mapCompare({ resolutions: [8, 40, 200] })`);
			const placement = await page.evaluate(`window.mapCompare.placement()`);
			console.table(results);
			console.table(kinds);
			console.table(placement);
			await page.evaluate(`window.mapCompare.show(40)`);
			await sleep(500);
			const { data } = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
			writeFileSync(opts.compare, Buffer.from(data, "base64"));
			if (opts.out) writeFileSync(opts.out, JSON.stringify({ results, kinds, placement }, null, "\t"));
			opts.counts = [];
			opts.out = null;
		}

		const benchOne = async (count, renderer) => {
			await openViewer(page, opts, renderer);
			const gpu = await page.evaluate(`(() => {
				const gl = document.createElement("canvas").getContext("webgl2");
				const info = gl.getExtension("WEBGL_debug_renderer_info");
				return gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
			})()`);
			const have = await page.evaluate(setCount(count));
			for (const name of opts.hide) await page.evaluate(`window.viewerMap.layers[${JSON.stringify(name)}]?.setVisible(false)`);
			// Slowed from here, once signed in and loaded - the timing, and
			// the layers taking in the new shapes, are what it's for.
			await page.send("Emulation.setCPUThrottlingRate", { rate: opts.cpu });
			// Give the layers time to take in the new shapes before timing.
			await sleep(3000 * opts.cpu);
			await page.evaluate(bench);
			const runs = [];
			for (let run = 0; run < opts.runs; run++) {
				const profiling = opts.profile && run === opts.runs - 1;
				if (profiling) {
					await page.send("Profiler.enable");
					await page.send("Profiler.setSamplingInterval", { interval: 200 });
					await page.send("Profiler.start");
				}
				const result = await page.evaluate(`window.mapBench().then((r) => JSON.parse(JSON.stringify(r)))`);
				if (profiling) {
					const { profile } = await page.send("Profiler.stop");
					const file = `${opts.profile}-${count}-${renderer}.cpuprofile`;
					writeFileSync(file, JSON.stringify(profile));
					console.log(`
${renderer}, ${count} annotations - main thread by function, saved as ${file}`);
					console.table(selfTimes(profile).slice(0, 20));
				}
				if (run > 0 || opts.runs === 1) runs.push(result);
				process.stderr.write(`${renderer} ${have} run ${run + 1}/${opts.runs}${run === 0 ? " (warm-up)" : ""}\n`);
			}
			await page.send("Emulation.setCPUThrottlingRate", { rate: 1 });
			const size = await page.evaluate(`window.viewerMap.map.getSize().join("x")`);
			const custom = await page.evaluate(`window.viewerMap.layers.annotations.gl?.stats() ?? null`);
			for (const step of runs[0].map((r) => r.step)) {
				const of = runs.map((r) => r.find((s) => s.step === step));
				rows.push({
					annotations: have,
					renderer,
					cpu: opts.cpu,
					gpu: opts.gpu,
					step,
					fps: median(of.map((s) => s.fps)),
					"p50 ms": median(of.map((s) => s["p50 ms"])),
					"p95 ms": median(of.map((s) => s["p95 ms"])),
					"max ms": median(of.map((s) => s["max ms"])),
					"long task ms": median(of.map((s) => s["long task ms"])),
					// For saying there were none at all, which a median can't.
					"most long task ms": Math.max(...of.map((s) => s["long task ms"] ?? 0)),
					runs: of,
				});
			}
			rows.push({ annotations: have, renderer, step: "-", note: `${gpu}, CPU ${opts.cpu}x slower, map ${size}${custom ? `, ${custom.chunks} chunks, ${custom.gpuMegabytes} MB on the GPU` : ""}` });
		};

		for (const count of opts.counts) {
			for (const renderer of opts.renderers) {
				// A tab that crashes or hangs is a result too - software
				// rendering can run out of memory. Note it, open a fresh tab, and
				// carry on with the rest.
				let timer;
				try {
					await Promise.race([
						benchOne(count, renderer),
						new Promise((_, reject) => {
							timer = setTimeout(() => reject(new Error(`no result after ${ConfigTimeoutMs / 60_000} minutes`)), ConfigTimeoutMs);
						}),
					]);
				} catch (error) {
					process.stderr.write(`${renderer} ${count} failed: ${error.message}\n`);
					rows.push({ annotations: count, renderer, cpu: opts.cpu, gpu: opts.gpu, step: "-", note: `failed: ${error.message}` });
					page.close();
					const fresh = await fetch(`http://127.0.0.1:${opts.port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
					page = await attach(fresh);
				}
				// A timer left running keeps Node alive for up to 20 minutes after the last run.
				clearTimeout(timer);
				// Saved after each one, so a crash later loses nothing.
				save();
			}
		}
		page.close();
	} finally {
		chrome.kill();
		// Chrome can still be letting go of its files for a moment after it's
		// killed. A profile left in the temp folder isn't worth losing a
		// run's results over.
		try {
			rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
		} catch (error) {
			console.warn(`Couldn't remove ${profile}: ${error.message}`);
		}
	}
	if (rows.length) console.table(rows);
	save();
}

export { median };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
