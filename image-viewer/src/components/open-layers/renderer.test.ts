import { describe, expect, it } from "vitest";
import { annotationRenderer } from "./renderer";

describe("annotationRenderer", () => {
	it("is our own WebGL layer unless the address asks otherwise", () => {
		expect(annotationRenderer("", true)).toBe("custom");
		expect(annotationRenderer("?invite=abc", true)).toBe("custom");
		expect(annotationRenderer("?renderer=custom", true)).toBe("custom");
	});

	it("is OpenLayers' WebGL layer or canvas when asked", () => {
		expect(annotationRenderer("?renderer=webgl", true)).toBe("webgl");
		expect(annotationRenderer("?renderer=canvas", true)).toBe("canvas");
		expect(annotationRenderer("?invite=abc&renderer=canvas", true)).toBe("canvas");
	});

	it("falls back to ours for anything it does not know", () => {
		expect(annotationRenderer("?renderer=webgpu", true)).toBe("custom");
		expect(annotationRenderer("?renderer=", true)).toBe("custom");
	});

	it("uses OpenLayers' WebGL layer where there's no WebGL2", () => {
		expect(annotationRenderer("", false)).toBe("webgl");
		expect(annotationRenderer("?renderer=custom", false)).toBe("webgl");
		expect(annotationRenderer("?renderer=canvas", false)).toBe("canvas");
	});
});
