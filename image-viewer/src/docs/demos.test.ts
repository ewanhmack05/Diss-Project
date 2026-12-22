import { describe, expect, it } from "vitest";

const demos = Object.entries(import.meta.glob<string>("../../public/demos/**/*.html", { query: "?raw", import: "default", eager: true })).map(
	([file, html]) => [file.replace("../../public/demos/", ""), html] as const,
);
const live = demos.filter(([, html]) => html.includes("run(Component)"));

class Demo {
	state = {};
	props = { theme: "dark" };
	setState(change: object) {
		this.state = { ...this.state, ...change };
	}
}

describe("demos", () => {
	it("are found", () => {
		expect(live.length).toBeGreaterThan(0);
		expect(live.length).toBeLessThan(demos.length);
	});

	// Fonts are the only thing they fetch, same as the viewer.
	it.each(demos)("%s loads nothing else from outside", (_, html) => {
		const outside = [...html.matchAll(/(?:src|href)="(?:https?:)?\/\/([^/"]+)|url\(['"]?https?:\/\/([^/'")]+)/g)].map((match) => match[1] ?? match[2]);
		expect(outside.filter((host) => !/^fonts\.(googleapis|gstatic)\.com$/.test(host))).toEqual([]);
	});

	it.each(live)("%s has a value for everything it shows", (_, html) => {
		const [, view, script] = html.match(/<template id="view">([\s\S]*)<\/template>\s*<script>([\s\S]*)run\(Component\);/)!;
		const values = new Function("Demo", `${script}\nreturn new Component().renderVals();`)(Demo);
		const names = [...view.matchAll(/\{\{\s*([\w$]+)|data-(?:if|for)="([\w$]+)/g)].map((match) => match[1] ?? match[2]);
		const loops = [...view.matchAll(/data-as="([\w$]+)"/g)].map((match) => match[1]);
		const known = new Set([...Object.keys(values), ...loops, "$index", "true", "false"]);
		expect([...new Set(names)].filter((name) => !known.has(name))).toEqual([]);
	});
});
