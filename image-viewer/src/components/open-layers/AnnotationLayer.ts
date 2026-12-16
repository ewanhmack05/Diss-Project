import type Feature from "ol/Feature";
import type { FrameState } from "ol/Map";
import type { EventsKey } from "ol/events";
import { unByKey } from "ol/Observable";
import ViewHint from "ol/ViewHint";
import Layer from "ol/layer/Layer";
import type VectorSource from "ol/source/Vector";
import { ArrowStride, type Buffers, buildBuffers, CircleStride, FillStride, SegmentStride } from "./AnnotationBuffers";
import { detailLevel } from "./LessDetail";

// Saved annotations, arrowheads and all, drawn with our own WebGL - see
// docs/rendering.md. OpenLayers' WebGL layer rebuilds its buffers each time
// the view stops moving, which is the hitch at the end of every pan. Here a
// shape's buffers are built once, in slide coordinates, and the view is a
// uniform - so moving the view never rebuilds anything.
//
// Annotations go into chunks of ChunkSize, a group's together (see Chunks), so
// an edit rebuilds only its chunk and hiding a group leaves the others alone.
// Each chunk keeps the LessDetail level it's drawing and the one before, so
// zooming back a step is free and GPU memory stays at about two levels however
// much someone zooms about. Building is spread across frames, BuildBudgetMs at
// a time, so a big load or a new level never freezes the page.

export const ChunkSize = 512;
export const BuildBudgetMs = 6;
// Groups share this many sets of chunks, so thousands of tiny groups don't
// each cost a chunk of their own to draw.
export const BucketCount = 64;

// Which of a chunk's built levels to free once it's drawing `level`, having
// drawn `previous` before - all but those two.
export function levelsToFree(built: Iterable<number>, level: number, previous: number | null): number[] {
	return [...built].filter((l) => l !== level && l !== previous);
}

interface Gpu {
	segments: WebGLBuffer;
	segmentCount: number;
	circles: WebGLBuffer;
	circleCount: number;
	fillVertices: WebGLBuffer;
	fillIndices: WebGLBuffer;
	fillIndexCount: number;
	arrows: WebGLBuffer;
	arrowCount: number;
	// Each kind's buffers and attribute layout, set up once at upload, so a
	// draw is a bind and a draw call - setting attributes up again on every
	// draw was most of this layer's main-thread time on a slow CPU.
	vaos: { fill: WebGLVertexArrayObject; circle: WebGLVertexArrayObject; segment: WebGLVertexArrayObject; arrow: WebGLVertexArrayObject };
	origin: [number, number];
	bytes: number;
}

export interface ChunkState {
	dirty: boolean;
	levels: { has(level: number): boolean };
	shown: number | null;
}

// The level a chunk draws at: the one the zoom wants if it's built and up
// to date, otherwise whatever it showed last (a bit stale for a frame or
// two beats a gap).
export function drawLevel(chunk: ChunkState, target: number): number | null {
	return !chunk.dirty && chunk.levels.has(target) ? target : chunk.shown;
}

// Which chunks to build next, at the target level. Edits first, then chunks
// never drawn. A level a chunk lacks only once the view stops, as LessDetail
// does, so a zoom isn't slowed by building levels it passes straight through.
export function buildOrder(chunks: readonly ChunkState[], target: number, settled: boolean): number[] {
	const order: number[] = [];
	chunks.forEach((c, i) => c.dirty && c.shown !== null && order.push(i));
	chunks.forEach((c, i) => c.shown === null && order.push(i));
	if (settled) chunks.forEach((c, i) => !c.dirty && c.shown !== null && !c.levels.has(target) && order.push(i));
	return order;
}

// From OpenLayers' world-to-CSS-pixel transform to the shader's uniforms,
// with the chunk's origin folded into the offset in float64 so the GPU only
// ever sees small numbers.
export function viewUniforms(transform: readonly number[], origin: readonly [number, number]) {
	const [a, b, c, d, e, f] = transform;
	return {
		linear: [a, b, c, d],
		offset: [a * origin[0] + c * origin[1] + e, b * origin[0] + d * origin[1] + f],
		scale: Math.hypot(a, b),
	};
}

class Chunk implements ChunkState {
	readonly bucket: number;
	features = new Set<Feature>();
	dirty = true;
	built = new Map<number, Gpu>();
	shown: number | null = null;
	constructor(bucket: number) {
		this.bucket = bucket;
	}
	get levels(): { has(level: number): boolean } {
		return this.built;
	}
}

// Which chunk each annotation's in. A group only shares chunks with another
// once there are more than BucketCount of them.
export class Chunks {
	list: Chunk[] = [];
	private chunkOf = new Map<Feature, Chunk>();
	private buckets = new Map<unknown, number>();
	// The one each bucket's filling.
	private open = new Map<number, Chunk>();

	add(feature: Feature): void {
		if (this.chunkOf.has(feature)) return;
		const chunk = this.withRoom(this.bucketOf(feature.get("groupId") ?? null));
		chunk.features.add(feature);
		chunk.dirty = true;
		this.chunkOf.set(feature, chunk);
	}

	remove(feature: Feature): boolean {
		const chunk = this.chunkOf.get(feature);
		if (!chunk) return false;
		chunk.features.delete(feature);
		chunk.dirty = true;
		this.chunkOf.delete(feature);
		return true;
	}

	touch(feature: Feature): boolean {
		const chunk = this.chunkOf.get(feature);
		if (chunk) chunk.dirty = true;
		return chunk !== undefined;
	}

	// Takes out the ones emptied by removals.
	takeEmpty(): Chunk[] {
		const empty = this.list.filter((c) => c.features.size === 0);
		if (empty.length > 0) {
			this.list = this.list.filter((c) => c.features.size > 0);
			for (const chunk of empty) if (this.open.get(chunk.bucket) === chunk) this.open.delete(chunk.bucket);
		}
		return empty;
	}

	takeAll(): Chunk[] {
		const all = this.list;
		this.list = [];
		this.chunkOf.clear();
		this.open.clear();
		return all;
	}

	private bucketOf(groupId: unknown): number {
		let bucket = this.buckets.get(groupId);
		if (bucket === undefined) {
			bucket = this.buckets.size % BucketCount;
			this.buckets.set(groupId, bucket);
		}
		return bucket;
	}

	// Gaps left by removals are filled before there's a new chunk, so they
	// don't pile up. Kept in bucket order, so a group that's hidden and shown
	// again goes back where it was in front of or behind the others.
	private withRoom(bucket: number): Chunk {
		const open = this.open.get(bucket);
		if (open && open.features.size < ChunkSize) return open;
		let chunk = this.list.find((c) => c.bucket === bucket && c.features.size < ChunkSize);
		if (!chunk) {
			chunk = new Chunk(bucket);
			const after = this.list.findIndex((c) => c.bucket > bucket);
			this.list.splice(after < 0 ? this.list.length : after, 0, chunk);
		}
		this.open.set(bucket, chunk);
		return chunk;
	}
}

const header = `#version 300 es
precision highp float;
uniform mat2 u_linear;
uniform vec2 u_offset;
uniform vec2 u_size;
uniform float u_scale;
vec4 clip(vec2 px) { vec2 c = px / u_size * 2.0 - 1.0; return vec4(c.x, -c.y, 0.0, 1.0); }
// Dash period in CSS pixels, as dashPeriod in Styles.ts: a third of the
// outline on screen, at most 5x the line width.
float period(float dashLength, float width) { return dashLength > 0.0 ? clamp(dashLength * u_scale / 3.0, 0.01, width * 5.0) : 0.0; }
`;

const dashDistance = `// How far a point is from the nearest dash, each dash a capsule like
// OpenLayers draws them: s along the line, perp across it.
float dashDistance(float s, float perp, float period) {
	float m = mod(s, period);
	float on = period * 0.6;
	float outside = m < on ? 0.0 : min(m - on, period - m);
	return length(vec2(outside, perp));
}
`;

const segmentVertex = `${header}
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec2 a_p0;
layout(location = 2) in vec2 a_p1;
layout(location = 3) in vec3 a_info;
layout(location = 4) in vec4 a_colour;
out vec2 v_px;
flat out vec2 v_s0;
flat out vec2 v_s1;
flat out vec4 v_colour;
flat out vec3 v_line;
void main() {
	vec2 s0 = u_linear * a_p0 + u_offset;
	vec2 s1 = u_linear * a_p1 + u_offset;
	vec2 d = s1 - s0;
	float len = length(d);
	vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
	vec2 n = vec2(-dir.y, dir.x);
	float hw = a_info.y * 0.5;
	float r = hw + 1.0;
	v_px = (a_corner.x < 0.5 ? s0 - dir * r : s1 + dir * r) + n * a_corner.y * r;
	v_s0 = s0;
	v_s1 = s1;
	v_colour = a_colour;
	v_line = vec3(a_info.x * u_scale, hw, period(a_info.z, a_info.y));
	gl_Position = clip(v_px);
}`;

const segmentFragment = `#version 300 es
precision highp float;
in vec2 v_px;
flat in vec2 v_s0;
flat in vec2 v_s1;
flat in vec4 v_colour;
flat in vec3 v_line;
out vec4 o;
${dashDistance}void main() {
	vec2 d = v_s1 - v_s0;
	float l2 = dot(d, d);
	float t = l2 > 0.0 ? dot(v_px - v_s0, d) / l2 : 0.0;
	float dist = length(v_px - (v_s0 + clamp(t, 0.0, 1.0) * d));
	if (v_line.z > 0.0) {
		float len = sqrt(l2);
		float perp = len > 0.0 ? abs(d.x * (v_px.y - v_s0.y) - d.y * (v_px.x - v_s0.x)) / len : dist;
		dist = max(dist, dashDistance(v_line.x + t * len, perp, v_line.z));
	}
	float a = clamp(v_line.y + 0.5 - dist, 0.0, 1.0) * v_colour.a;
	if (a <= 0.0) discard;
	o = vec4(v_colour.rgb * a, a);
}`;

const circleVertex = `${header}
uniform float u_fillPass;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_circle;
layout(location = 2) in vec2 a_info;
layout(location = 3) in vec4 a_stroke;
layout(location = 4) in vec4 a_fill;
out vec2 v_px;
flat out vec2 v_c;
flat out vec4 v_colour;
flat out vec3 v_ring;
void main() {
	v_c = u_linear * a_circle.xy + u_offset;
	float rpx = a_circle.z * u_scale;
	float hw = a_info.x * 0.5;
	v_px = v_c + vec2(a_corner.x * 2.0 - 1.0, a_corner.y) * (rpx + hw + 1.0);
	v_colour = u_fillPass > 0.5 ? a_fill : a_stroke;
	v_ring = vec3(rpx, hw, period(a_info.y, a_info.x));
	gl_Position = clip(v_px);
}`;

const circleFragment = `#version 300 es
precision highp float;
uniform float u_fillPass;
in vec2 v_px;
flat in vec2 v_c;
flat in vec4 v_colour;
flat in vec3 v_ring;
out vec4 o;
${dashDistance}void main() {
	vec2 rel = v_px - v_c;
	float d = length(rel) - v_ring.x;
	float a;
	if (u_fillPass > 0.5) {
		a = clamp(0.5 - d, 0.0, 1.0);
	} else {
		float dist = abs(d);
		if (v_ring.z > 0.0) dist = dashDistance((atan(rel.y, rel.x) + 3.14159265) * v_ring.x, dist, v_ring.z);
		a = clamp(v_ring.y + 0.5 - dist, 0.0, 1.0);
	}
	a *= v_colour.a;
	if (a <= 0.0) discard;
	o = vec4(v_colour.rgb * a, a);
}`;

// An arrowhead: a triangle round the arrow's last point, one corner along
// the arrow, sized as Styles.ts' arrowHeadRadius - the smaller of its
// largest size and what the last segment's length on screen allows. Drawn
// 2px bigger, the edge softened in the fragment shader.
const arrowVertex = `${header}
layout(location = 1) in vec2 a_tip;
layout(location = 2) in vec2 a_direction;
layout(location = 3) in vec2 a_size;
layout(location = 4) in vec4 a_colour;
out vec2 v_px;
flat out vec2 v_c;
flat out vec2 v_dir;
flat out float v_r;
flat out vec4 v_colour;
vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
void main() {
	v_c = u_linear * a_tip + u_offset;
	vec2 d = u_linear * a_direction;
	v_dir = length(d) > 0.0 ? normalize(d) : vec2(1.0, 0.0);
	v_r = min(a_size.x, a_size.y * u_scale);
	v_px = v_c + turn(v_dir, float(gl_VertexID) * 2.0943951) * (v_r + 2.0);
	v_colour = a_colour;
	gl_Position = clip(v_px);
}`;

const arrowFragment = `#version 300 es
precision highp float;
in vec2 v_px;
flat in vec2 v_c;
flat in vec2 v_dir;
flat in float v_r;
flat in vec4 v_colour;
out vec4 o;
vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
void main() {
	// Inside when on the inner side of all three edges. Each edge faces away
	// from the corner opposite it, half the radius out from the centre.
	vec2 p = v_px - v_c;
	float d = -1e9;
	for (int i = 0; i < 3; i++) d = max(d, dot(p, -turn(v_dir, float(i) * 2.0943951)) - v_r * 0.5);
	float a = clamp(0.5 - d, 0.0, 1.0) * v_colour.a;
	if (a <= 0.0) discard;
	o = vec4(v_colour.rgb * a, a);
}`;

const fillVertex = `${header}
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_colour;
flat out vec4 v_colour;
void main() {
	v_colour = a_colour;
	gl_Position = clip(u_linear * a_position + u_offset);
}`;

const fillFragment = `#version 300 es
precision highp float;
flat in vec4 v_colour;
out vec4 o;
void main() { o = vec4(v_colour.rgb * v_colour.a, v_colour.a); }`;

type Program = { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> };

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
	const program = gl.createProgram();
	for (const [type, text] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("Couldn't create a shader");
		gl.shaderSource(shader, text);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader didn't compile: ${gl.getShaderInfoLog(shader)}`);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Program didn't link: ${gl.getProgramInfoLog(program)}`);
	const uniforms: Program["uniforms"] = {};
	for (const name of ["u_linear", "u_offset", "u_size", "u_scale", "u_fillPass"]) uniforms[name] = gl.getUniformLocation(program, name);
	return { program, uniforms };
}

export class AnnotationGL {
	readonly canvas = document.createElement("canvas");
	onChange: () => void = () => {};
	private gl: WebGL2RenderingContext | null;
	private programs: { segment: Program; circle: Program; fill: Program; arrow: Program } | null = null;
	private corners: WebGLBuffer | null = null;
	private chunks = new Chunks();
	private keys: EventsKey[];
	private lost = false;

	constructor(source: VectorSource) {
		Object.assign(this.canvas.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", pointerEvents: "none" });
		this.gl = this.canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true });
		if (!this.gl) console.warn("No WebGL2 here, so this layer draws nothing - the viewer should have used OpenLayers' instead");
		this.setUp();
		this.canvas.addEventListener("webglcontextlost", (e) => {
			e.preventDefault();
			this.lost = true;
		});
		// Everything on the GPU went with the context, so start again.
		this.canvas.addEventListener("webglcontextrestored", () => {
			this.lost = false;
			this.setUp();
			for (const chunk of this.chunks.list) {
				chunk.built.clear();
				chunk.shown = null;
				chunk.dirty = true;
			}
			this.onChange();
		});
		this.keys = [
			source.on("addfeature", (e) => e.feature && this.add(e.feature)),
			source.on("removefeature", (e) => e.feature && this.remove(e.feature)),
			source.on("changefeature", (e) => e.feature && this.touch(e.feature)),
			source.on("clear", () => this.reset()),
		];
		for (const feature of source.getFeatures()) this.add(feature);
	}

	// Totals for map_bench.js and the docs.
	stats() {
		let bytes = 0;
		let segments = 0;
		let circles = 0;
		let arrows = 0;
		for (const chunk of this.chunks.list) {
			for (const gpu of chunk.built.values()) bytes += gpu.bytes;
			const shown = chunk.shown === null ? undefined : chunk.built.get(chunk.shown);
			segments += shown?.segmentCount ?? 0;
			circles += shown?.circleCount ?? 0;
			arrows += shown?.arrowCount ?? 0;
		}
		return { chunks: this.chunks.list.length, segments, circles, arrows, gpuMegabytes: +(bytes / 2 ** 20).toFixed(1) };
	}

	dispose(): void {
		unByKey(this.keys);
		this.reset();
		this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
		this.gl = null;
	}

	private setUp(): void {
		const gl = this.gl;
		if (!gl) return;
		this.programs = {
			segment: compile(gl, segmentVertex, segmentFragment),
			circle: compile(gl, circleVertex, circleFragment),
			fill: compile(gl, fillVertex, fillFragment),
			arrow: compile(gl, arrowVertex, arrowFragment),
		};
		this.corners = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
	}

	private add(feature: Feature): void {
		this.chunks.add(feature);
		this.onChange();
	}

	private remove(feature: Feature): void {
		if (this.chunks.remove(feature)) this.onChange();
	}

	private touch(feature: Feature): void {
		if (this.chunks.touch(feature)) this.onChange();
	}

	private reset(): void {
		for (const chunk of this.chunks.takeAll()) this.free(chunk.built.values());
		this.onChange();
	}

	private free(gpus: Iterable<Gpu>): void {
		const gl = this.gl;
		if (!gl) return;
		for (const gpu of gpus) {
			gl.deleteBuffer(gpu.segments);
			gl.deleteBuffer(gpu.circles);
			gl.deleteBuffer(gpu.fillVertices);
			gl.deleteBuffer(gpu.fillIndices);
			gl.deleteBuffer(gpu.arrows);
			for (const vao of Object.values(gpu.vaos)) gl.deleteVertexArray(vao);
		}
	}

	private upload(buffers: Buffers): Gpu {
		const gl = this.gl as WebGL2RenderingContext;
		const array = (data: ArrayBuffer) => {
			const buffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
			return buffer;
		};
		const segments = array(buffers.segments);
		const circles = array(buffers.circles);
		const fillVertices = array(buffers.fillVertices);
		const arrows = array(buffers.arrows);
		const attribute = (location: number, size: number, type: number, normalised: boolean, stride: number, offset: number, divisor: number) => {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribPointer(location, size, type, normalised, stride, offset);
			gl.vertexAttribDivisor(location, divisor);
		};
		const vao = (layout: () => void) => {
			const made = gl.createVertexArray();
			gl.bindVertexArray(made);
			layout();
			gl.bindVertexArray(null);
			return made;
		};
		const corners = () => {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
			attribute(0, 2, gl.FLOAT, false, 0, 0, 0);
		};
		const fillIndices = gl.createBuffer();
		const vaos = {
			fill: vao(() => {
				gl.bindBuffer(gl.ARRAY_BUFFER, fillVertices);
				attribute(0, 2, gl.FLOAT, false, FillStride, 0, 0);
				attribute(1, 4, gl.UNSIGNED_BYTE, true, FillStride, 8, 0);
				// The index buffer binding is part of the VAO.
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fillIndices);
				gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buffers.fillIndices, gl.STATIC_DRAW);
			}),
			circle: vao(() => {
				corners();
				gl.bindBuffer(gl.ARRAY_BUFFER, circles);
				attribute(1, 3, gl.FLOAT, false, CircleStride, 0, 1);
				attribute(2, 2, gl.FLOAT, false, CircleStride, 12, 1);
				attribute(3, 4, gl.UNSIGNED_BYTE, true, CircleStride, 20, 1);
				attribute(4, 4, gl.UNSIGNED_BYTE, true, CircleStride, 24, 1);
			}),
			segment: vao(() => {
				corners();
				gl.bindBuffer(gl.ARRAY_BUFFER, segments);
				attribute(1, 2, gl.FLOAT, false, SegmentStride, 0, 1);
				attribute(2, 2, gl.FLOAT, false, SegmentStride, 8, 1);
				attribute(3, 3, gl.FLOAT, false, SegmentStride, 16, 1);
				attribute(4, 4, gl.UNSIGNED_BYTE, true, SegmentStride, 28, 1);
			}),
			arrow: vao(() => {
				gl.bindBuffer(gl.ARRAY_BUFFER, arrows);
				attribute(1, 2, gl.FLOAT, false, ArrowStride, 0, 1);
				attribute(2, 2, gl.FLOAT, false, ArrowStride, 8, 1);
				attribute(3, 2, gl.FLOAT, false, ArrowStride, 16, 1);
				attribute(4, 4, gl.UNSIGNED_BYTE, true, ArrowStride, 24, 1);
			}),
		};
		return {
			segments,
			segmentCount: buffers.segmentCount,
			circles,
			circleCount: buffers.circleCount,
			fillVertices,
			fillIndices,
			fillIndexCount: buffers.fillIndices.length,
			arrows,
			arrowCount: buffers.arrowCount,
			vaos,
			origin: buffers.origin,
			bytes: buffers.segments.byteLength + buffers.circles.byteLength + buffers.fillVertices.byteLength + buffers.fillIndices.byteLength + buffers.arrows.byteLength,
		};
	}

	private build(chunk: Chunk, level: number): void {
		const gpu = this.upload(buildBuffers([...chunk.features], level));
		if (chunk.dirty) {
			this.free(chunk.built.values());
			chunk.built.clear();
			chunk.dirty = false;
		}
		const previous = chunk.shown;
		chunk.built.set(level, gpu);
		chunk.shown = level;
		for (const old of levelsToFree(chunk.built.keys(), level, previous)) {
			this.free([chunk.built.get(old) as Gpu]);
			chunk.built.delete(old);
		}
	}

	render(frameState: FrameState): HTMLElement {
		const gl = this.gl;
		if (!gl || !this.programs || this.lost) return this.canvas;

		// Chunks emptied by removals go, buffers and all.
		for (const chunk of this.chunks.takeEmpty()) this.free(chunk.built.values());

		const target = detailLevel(frameState.viewState.resolution);
		const settled = !frameState.viewHints[ViewHint.ANIMATING] && !frameState.viewHints[ViewHint.INTERACTING];
		const order = buildOrder(this.chunks.list, target, settled);
		const start = performance.now();
		let built = 0;
		for (const i of order) {
			if (built > 0 && performance.now() - start > BuildBudgetMs) break;
			this.build(this.chunks.list[i], target);
			built++;
		}
		if (built < order.length) this.onChange();

		const [width, height] = frameState.size;
		const ratio = frameState.pixelRatio;
		// Rounded down, as OpenLayers' own layers are, so the pixels line up.
		const pixelWidth = Math.floor(width * ratio);
		const pixelHeight = Math.floor(height * ratio);
		if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
			this.canvas.width = pixelWidth;
			this.canvas.height = pixelHeight;
		}
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

		const drawn: Gpu[] = [];
		for (const chunk of this.chunks.list) {
			const level = drawLevel(chunk, target);
			const gpu = level === null ? undefined : chunk.built.get(level);
			if (!gpu) continue;
			drawn.push(gpu);
			// What it last drew is what levelsToFree keeps alongside a new one.
			chunk.shown = level;
		}
		// The view's matrix, size and scale go to each program once a frame;
		// only the chunk's origin changes from draw to draw. Worked out here
		// rather than per draw, so a frame makes no garbage.
		const transform = frameState.coordinateToPixelTransform;
		const view = viewUniforms(transform, [0, 0]);
		const [a, b, c, d, e, f] = transform;
		const pass = (program: Program, fillPass: number, count: (gpu: Gpu) => number, draw: (gpu: Gpu) => void) => {
			gl.useProgram(program.program);
			gl.uniformMatrix2fv(program.uniforms.u_linear, false, view.linear);
			gl.uniform2f(program.uniforms.u_size, width, height);
			gl.uniform1f(program.uniforms.u_scale, view.scale);
			if (program.uniforms.u_fillPass) gl.uniform1f(program.uniforms.u_fillPass, fillPass);
			for (const gpu of drawn) {
				if (!count(gpu)) continue;
				const [ox, oy] = gpu.origin;
				gl.uniform2f(program.uniforms.u_offset, a * ox + c * oy + e, b * ox + d * oy + f);
				draw(gpu);
			}
		};
		const programs = this.programs;

		// Every fill under every outline, as OpenLayers' layer draws them.
		pass(programs.fill, 0, (g) => g.fillIndexCount, (g) => {
			gl.bindVertexArray(g.vaos.fill);
			gl.drawElements(gl.TRIANGLES, g.fillIndexCount, gl.UNSIGNED_INT, 0);
		});
		const circles = (fillPass: number) =>
			pass(programs.circle, fillPass, (g) => g.circleCount, (g) => {
				gl.bindVertexArray(g.vaos.circle);
				gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.circleCount);
			});
		circles(1);
		pass(programs.segment, 0, (g) => g.segmentCount, (g) => {
			gl.bindVertexArray(g.vaos.segment);
			gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.segmentCount);
		});
		circles(0);
		pass(programs.arrow, 0, (g) => g.arrowCount, (g) => {
			gl.bindVertexArray(g.vaos.arrow);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, g.arrowCount);
		});
		gl.bindVertexArray(null);
		return this.canvas;
	}
}

export default class AnnotationLayer extends Layer<VectorSource> {
	readonly gl: AnnotationGL;

	constructor(options: { source: VectorSource; visible?: boolean }) {
		const gl = new AnnotationGL(options.source);
		super({ source: options.source, visible: options.visible, render: (frameState) => gl.render(frameState) });
		this.gl = gl;
		gl.onChange = () => this.changed();
	}

	protected disposeInternal(): void {
		this.gl.dispose();
		super.disposeInternal();
	}
}
