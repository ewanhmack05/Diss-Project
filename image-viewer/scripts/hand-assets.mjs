// Puts what hand tracking needs under public/mediapipe/, so the viewer
// serves it itself and works offline: the wasm from the installed
// @mediapipe/tasks-vision, and Google's hand_landmarker.task model.
// Kept out of git (it's model weights) - run `npm run hand-assets` once.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "mediapipe");
const wasmFrom = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const MODEL_URL =
	"https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

mkdirSync(join(out, "wasm"), { recursive: true });
for (const name of readdirSync(wasmFrom)) copyFileSync(join(wasmFrom, name), join(out, "wasm", name));
console.log(`wasm copied to ${join(out, "wasm")}`);

const model = join(out, "hand_landmarker.task");
if (existsSync(model) && statSync(model).size > 0 && !process.argv.includes("--force")) {
	console.log(`model already there: ${model}`);
} else {
	const response = await fetch(MODEL_URL);
	if (!response.ok) throw new Error(`model download failed: ${response.status} ${response.statusText}`);
	writeFileSync(model, Buffer.from(await response.arrayBuffer()));
	console.log(`model saved: ${model} (${statSync(model).size} bytes)`);
}
