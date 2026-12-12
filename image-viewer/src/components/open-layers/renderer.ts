// How saved annotations get drawn. Our own WebGL layer (AnnotationLayer.ts)
// unless the address says ?renderer=webgl (OpenLayers' WebGL layer) or
// ?renderer=canvas, which are for comparing - see docs/rendering.md and
// docs/evaluation.md. Ours needs WebGL2; without it, OpenLayers' layer,
// which manages on WebGL1.
type AnnotationRenderer = "custom" | "webgl" | "canvas";

function annotationRenderer(search: string, webgl2: boolean): AnnotationRenderer {
	const asked = new URLSearchParams(search).get("renderer");
	if (asked === "canvas" || asked === "webgl") return asked;
	return webgl2 ? "custom" : "webgl";
}

// Asks for a context and gives it straight back - browsers only allow about
// 16 at once, and the map's layers need theirs.
function hasWebGL2(): boolean {
	const gl = document.createElement("canvas").getContext("webgl2");
	gl?.getExtension("WEBGL_lose_context")?.loseContext();
	return !!gl;
}

export { annotationRenderer, hasWebGL2 };
export type { AnnotationRenderer };
