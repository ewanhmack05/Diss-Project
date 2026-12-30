import { describe, expect, it } from "vitest";
import css from "./palette.css?raw";
import mapCss from "./components/MapNode.css?raw";

type Rgb = [number, number, number];
type Colours = Record<string, string>;

function colours(selector: string): Colours {
	const start = css.indexOf(`${selector} {`);
	const block = css.slice(start, css.indexOf("\n}", start));
	return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
}

function parse(value: string): { rgb: Rgb; alpha: number } {
	if (/^#\w{3}$/.test(value)) return parse(value.replace(/\w/g, "$&$&"));
	const parts = value.startsWith("#") ? [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)) : (value.match(/[\d.]+/g) ?? []).map(Number);
	return { rgb: parts.slice(0, 3) as Rgb, alpha: parts[3] ?? 1 };
}

function over(value: string, under: Rgb): Rgb {
	const { rgb, alpha } = parse(value);
	return rgb.map((channel, i) => channel * alpha + under[i] * (1 - alpha)) as Rgb;
}

// WCAG 2's formula.
function luminance(rgb: Rgb): number {
	const [r, g, b] = rgb.map((channel) => channel / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

// The 0.9 in rgba(var(--chrome-bg-rgb), 0.9).
function alphaOf(value: string): string {
	return value.match(/([\d.]+)\)$/)?.[1] ?? "1";
}

const dark = colours(":root");
const themes: [string, Colours][] = [
	["dark", dark],
	["light", { ...dark, ...colours('[data-theme="light"]') }],
];
const TEXT = ["panel-text", "panel-text-2", "panel-text-3", "panel-accent", "panel-danger", "panel-warn"];

describe("text over the slide", () => {
	it.each(themes.flatMap(([name, theme]) => [255, 0].map((slide) => ({ name, theme, slide }))))("is AA in $name with $slide behind it", ({ theme, slide }) => {
		const chip = over(`rgba(${theme["chrome-bg-rgb"]}, ${alphaOf(theme["chrome-bg"])})`, [slide, slide, slide]);
		expect(contrast(parse(theme["chrome-text"]).rgb, chip)).toBeGreaterThanOrEqual(4.5);
	});

	it("follows the theme on the scale bar and slice number", () => {
		expect(mapCss).not.toContain("var(--black)");
	});
});

describe("panel text contrast", () => {
	it("matches WCAG's own black on white", () => {
		expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21);
	});

	describe.each(themes)("%s", (_, theme) => {
		const panel = parse(theme["panel-bg"]).rgb;
		const backgrounds: [string, Rgb][] = [
			["the panel", panel],
			["raised parts", parse(theme["panel-raised"]).rgb],
			["a row under the pointer", parse(theme["panel-hover"]).rgb],
			["a picked row", over(theme["panel-accent-soft"], panel)],
		];

		it.each(TEXT.flatMap((text) => backgrounds.map(([where, background]) => ({ text, where, background }))))("$text is AA on $where", ({ text, background }) => {
			expect(contrast(parse(theme[text]).rgb, background)).toBeGreaterThanOrEqual(4.5);
		});
	});
});
