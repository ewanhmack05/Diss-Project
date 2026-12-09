// Checks the custom WebGL annotations layer (AnnotationLayer.ts) draws
// what OpenLayers' WebGL layer and its canvas arrowhead layer draw. Paste into the browser's devtools
// console on the viewer's dev server, signed in with annotations on the
// slide, then:
//
//   await mapCompare()                         // at 1.5, 8 and 40 slide px a screen px, overall and by kind of shape
//   await mapCompare({ resolutions: [4] })
//   mapCompare.show(40)                        // OL, custom and where they differ
//   mapCompare.hide()
//
// Takes up to 60 saved shapes that are in view and don't touch each other -
// with thousands overlapping, the order two layers draw opaque lines in
// decides the colour, so a dense view mostly measures draw order. Both
// layers draw copies of those shapes, everything else on the map hidden,
// and each is read back in the same frame it drew.
//
// A pixel "differs" if any channel is off by more than 64 of 255, "slightly"
// if by more than 16. Counted against pixels either layer inked.
//
// Leaves every layer hidden - reload the page afterwards.

window.mapCompare = async function mapCompare({ resolutions = [1.5, 8, 40], count = 60 } = {}) {
	if (!window.viewerMap) throw new Error("Needs the dev server's window.viewerMap - open a slide on it first");
	const S = await import("/src/components/open-layers/Styles.ts");
	const { default: AnnotationLayer } = await import("/src/components/open-layers/AnnotationLayer.ts");
	const { detailLevel, simplified } = await import("/src/components/open-layers/LessDetail.ts");
	const { default: VectorSource } = await import("/node_modules/.vite/deps/ol_source_Vector.js");
	const { default: WebGLVectorLayer } = await import("/node_modules/.vite/deps/ol_layer_WebGLVector.js");
	const { default: VectorLayer } = await import("/node_modules/.vite/deps/ol_layer_Vector.js");
	const { map } = window.viewerMap;
	const saved = window.viewerMap.annotationsSource;
	if (!saved.getFeatures().length) throw new Error("No saved annotations on this slide");
	const touches = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

	const centre = (image) => {
		let sx = 0;
		let sy = 0;
		let sum = 0;
		for (let y = 0; y < image.height; y++) {
			for (let x = 0; x < image.width; x++) {
				const w = image.data[(y * image.width + x) * 4 + 3];
				sx += w * x;
				sy += w * y;
				sum += w;
			}
		}
		return [sx / sum, sy / sum];
	};
	const offset = (image, reference) => {
		const [x, y] = centre(image);
		const [rx, ry] = centre(reference);
		return `${(x - rx).toFixed(2)}, ${(y - ry).toFixed(2)}`;
	};

	for (const layer of map.getLayers().getArray()) layer.setVisible(false);
	const view = map.getView();
	const all = saved.getExtent();
	const middle = [(all[0] + all[2]) / 2, (all[1] + all[3]) / 2];
	const results = [];
	const byKind = {};
	mapCompare.shots = {};

	for (const resolution of resolutions) {
		view.setRotation(0);
		view.setCenter(middle);
		view.setResolution(resolution);
		map.renderSync();
		const extent = view.calculateExtent(map.getSize());
		const picked = [];
		for (const feature of saved.getFeaturesInExtent(extent)) {
			const e = feature.getGeometry().getExtent();
			if (!(e[0] > extent[0] && e[2] < extent[2] && e[1] > extent[1] && e[3] < extent[3])) continue;
			const pad = 10 * resolution;
			const padded = [e[0] - pad, e[1] - pad, e[2] + pad, e[3] + pad];
			if (picked.some((p) => touches(padded, p.getGeometry().getExtent()))) continue;
			picked.push(feature);
			if (picked.length >= count) break;
		}
		const source = new VectorSource({ features: picked.map((f) => f.clone()) });
		source.getFeatures().forEach(S.setAnnotationRenderProperties);
		// OL's WebGL layer gets the LessDetail copy for this zoom, as in the
		// viewer. The custom layer works out its own from the saved shapes.
		const lessDetail = new VectorSource({
			features: source.getFeatures().map((f) => {
				const copy = f.clone();
				copy.setGeometry(simplified(f.getGeometry(), detailLevel(resolution)));
				return copy;
			}),
		});
		const ol = new WebGLVectorLayer({ source: lessDetail, style: S.annotationFlatStyle, disableHitDetection: true });
		const custom = new AnnotationLayer({ source });
		// OpenLayers' WebGL can't put a triangle at a line's end, so its
		// arrowheads come from a canvas layer, as in the viewer.
		const olArrows = new VectorLayer({ source, style: S.annotationArrowHeadStyle });
		// OpenLayers' canvas layer as a third opinion on where things go.
		const canvas2d = new VectorLayer({ source, style: S.annotationStyle });
		map.addLayer(ol);
		map.addLayer(olArrows);
		map.addLayer(custom);
		map.addLayer(canvas2d);

		const grab = async (which) => {
			ol.setVisible(which === "ol");
			olArrows.setVisible(which === "ol");
			custom.setVisible(which === "custom");
			canvas2d.setVisible(which === "canvas");
			for (let i = 0; i < 10; i++) {
				map.renderSync();
				await wait(30);
			}
			return new Promise((resolve) => {
				map.once("postcompose", () => {
					const canvases = {
						ol: () => [ol.getRenderer().helper.getCanvas(), olArrows.getRenderer().context.canvas],
						custom: () => [custom.gl.canvas],
						canvas: () => [canvas2d.getRenderer().context.canvas],
					}[which]();
					const copy = document.createElement("canvas");
					copy.width = canvases[0].width;
					copy.height = canvases[0].height;
					const ctx = copy.getContext("2d");
					for (const canvas of canvases) ctx.drawImage(canvas, 0, 0);
					resolve(ctx.getImageData(0, 0, copy.width, copy.height));
				});
				map.renderSync();
			});
		};
		const a = await grab("ol");
		const b = await grab("custom");
		const reference = await grab("canvas");
		for (const layer of [ol, olArrows, custom, canvas2d]) {
			map.removeLayer(layer);
			layer.dispose();
		}
		mapCompare.shots[resolution] = [a, b, reference];
		if (a.width !== b.width || a.height !== b.height) throw new Error(`Canvas sizes differ: OL ${a.width}x${a.height}, custom ${b.width}x${b.height}`);

		let inked = 0;
		let differ = 0;
		let slight = 0;
		for (let i = 0; i < a.data.length; i += 4) {
			if (a.data[i + 3] < 8 && b.data[i + 3] < 8) continue;
			inked++;
			let most = 0;
			for (let c = 0; c < 4; c++) most = Math.max(most, Math.abs(a.data[i + c] - b.data[i + c]));
			if (most > 64) differ++;
			else if (most > 16) slight++;
		}
		const shapes = {};
		for (const f of picked) shapes[f.get("shape")] = (shapes[f.get("shape")] ?? 0) + 1;

		// The same count inside each shape's box, by kind - says which kind is off.
		const ratio = a.width / map.getSize()[0];
		for (const f of picked) {
			const kind = `${f.get("shape")}${f.get("lineStyle") === "dashed" ? " dashed" : ""}`;
			const [x0, y0, x1, y1] = f.getGeometry().getExtent();
			const corners = [map.getPixelFromCoordinate([x0, y1]), map.getPixelFromCoordinate([x1, y0])];
			const left = Math.max(0, Math.floor(corners[0][0] * ratio) - 6);
			const top = Math.max(0, Math.floor(corners[0][1] * ratio) - 6);
			const right = Math.min(a.width, Math.ceil(corners[1][0] * ratio) + 6);
			const bottom = Math.min(a.height, Math.ceil(corners[1][1] * ratio) + 6);
			const row = (byKind[`${resolution} ${kind}`] ??= { "slide px per screen px": resolution, kind, shapes: 0, "inked px": 0, differ: 0 });
			row.shapes++;
			for (let y = top; y < bottom; y++) {
				for (let x = left; x < right; x++) {
					const i = (y * a.width + x) * 4;
					if (a.data[i + 3] < 8 && b.data[i + 3] < 8) continue;
					row["inked px"]++;
					let most = 0;
					for (let c = 0; c < 4; c++) most = Math.max(most, Math.abs(a.data[i + c] - b.data[i + c]));
					if (most > 64) row.differ++;
				}
			}
		}
		results.push({
			"slide px per screen px": resolution,
			shapes: Object.entries(shapes)
				.map(([k, v]) => `${v} ${k}`)
				.join(", "),
			"inked px": inked,
			"differ %": +((100 * differ) / Math.max(1, inked)).toFixed(2),
			"slightly %": +((100 * slight) / Math.max(1, inked)).toFixed(2),
			// Where each layer's ink sits against the canvas layer's, in device pixels.
			"OL off by": offset(a, reference),
			"custom off by": offset(b, reference),
		});
	}
	const kinds = Object.values(byKind).map(({ differ, ...row }) => ({ ...row, "differ %": +((100 * differ) / Math.max(1, row["inked px"])).toFixed(2) }));
	console.table(results);
	console.table(kinds);
	mapCompare.last = { results, kinds };
	return mapCompare.last;
};

// OL, custom and where they differ (red), side by side, cropped to the
// shapes and scaled to fit the window.
mapCompare.show = function show(resolution) {
	mapCompare.hide();
	const [a, b] = mapCompare.shots[resolution];
	const diff = new ImageData(a.width, a.height);
	let [left, top, right, bottom] = [a.width, a.height, 0, 0];
	for (let i = 0; i < a.data.length; i += 4) {
		let most = 0;
		for (let c = 0; c < 4; c++) most = Math.max(most, Math.abs(a.data[i + c] - b.data[i + c]));
		const inked = Math.max(a.data[i + 3], b.data[i + 3]) > 8;
		if (most > 64) diff.data.set([255, 0, 0, 255], i);
		else if (inked) diff.data.set([180, 180, 180, 255], i);
		if (inked) {
			const x = (i / 4) % a.width;
			const y = Math.floor(i / 4 / a.width);
			[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
		}
	}
	const [w, h] = [right - left, bottom - top];
	const gap = 8;
	const scale = Math.min(1, (window.innerWidth - 2 * gap) / (3 * w), window.innerHeight / h);
	const out = document.createElement("canvas");
	out.width = Math.round((3 * w + 2 * gap) * scale);
	out.height = Math.round(h * scale);
	const ctx = out.getContext("2d");
	ctx.fillStyle = "#fff";
	ctx.fillRect(0, 0, out.width, out.height);
	[a, b, diff].forEach((image, i) => {
		const one = document.createElement("canvas");
		one.width = image.width;
		one.height = image.height;
		one.getContext("2d").putImageData(image, 0, 0);
		ctx.drawImage(one, left, top, w, h, i * (w + gap) * scale, 0, w * scale, h * scale);
		ctx.strokeStyle = "#999";
		ctx.strokeRect(i * (w + gap) * scale + 0.5, 0.5, w * scale - 1, h * scale - 1);
	});
	const box = document.createElement("div");
	box.id = "map-compare";
	Object.assign(box.style, { position: "fixed", inset: "0", zIndex: 99999, background: "#fff" });
	box.appendChild(out);
	box.addEventListener("click", mapCompare.hide);
	document.body.appendChild(box);
};

mapCompare.hide = function hide() {
	document.getElementById("map-compare")?.remove();
};

// Where one 3px horizontal and one vertical line land, for each layer,
// against where OpenLayers' own transform says they should - the centre of
// the ink across each line, in device pixels. Settles which layer is off
// when the pixel counts above disagree on thin lines.
//
//   await mapCompare.placement()
mapCompare.placement = async function placement() {
	const S = await import("/src/components/open-layers/Styles.ts");
	const { default: AnnotationLayer } = await import("/src/components/open-layers/AnnotationLayer.ts");
	const { default: VectorSource } = await import("/node_modules/.vite/deps/ol_source_Vector.js");
	const { default: WebGLVectorLayer } = await import("/node_modules/.vite/deps/ol_layer_WebGLVector.js");
	const { default: VectorLayer } = await import("/node_modules/.vite/deps/ol_layer_Vector.js");
	const { default: Feature } = await import("/node_modules/.vite/deps/ol_Feature.js");
	const { default: LineString } = await import("/node_modules/.vite/deps/ol_geom_LineString.js");
	const { map } = window.viewerMap;
	for (const layer of map.getLayers().getArray()) layer.setVisible(false);
	const view = map.getView();
	view.setRotation(0);
	view.setResolution(10);
	map.renderSync();
	const [cx, cy] = view.getCenter();
	// Off any pixel boundary on purpose.
	const y = cy + 1234.5;
	const x = cx - 1345.25;
	const lines = [
		[
			[cx - 3000, y],
			[cx + 3000, y],
		],
		[
			[x, cy - 3000],
			[x, cy + 3000],
		],
	].map((points) => new Feature({ geometry: new LineString(points), colour: "#000000", lineThickness: 3 }));
	lines.forEach(S.setAnnotationRenderProperties);
	const source = new VectorSource({ features: lines });
	const layers = {
		ol: new WebGLVectorLayer({ source, style: S.annotationFlatStyle }),
		custom: new AnnotationLayer({ source }),
		canvas: new VectorLayer({ source, style: S.annotationStyle }),
	};
	const canvasOf = { ol: () => layers.ol.getRenderer().helper.getCanvas(), custom: () => layers.custom.gl.canvas, canvas: () => layers.canvas.getRenderer().context.canvas };
	Object.values(layers).forEach((layer) => map.addLayer(layer));
	map.renderSync();
	const ratio = window.devicePixelRatio;
	const [ex, ey] = map.getPixelFromCoordinate([x, y]).map((n) => n * ratio);
	const rows = [{ layer: "where it should be", x: +ex.toFixed(2), y: +ey.toFixed(2) }];
	for (const name of Object.keys(layers)) {
		for (const [other, layer] of Object.entries(layers)) layer.setVisible(other === name);
		for (let i = 0; i < 15; i++) {
			map.renderSync();
			await new Promise((resolve) => setTimeout(resolve, 40));
		}
		const image = await new Promise((resolve) => {
			map.once("postcompose", () => {
				const canvas = canvasOf[name]();
				const copy = document.createElement("canvas");
				copy.width = canvas.width;
				copy.height = canvas.height;
				const ctx = copy.getContext("2d");
				ctx.drawImage(canvas, 0, 0);
				resolve(ctx.getImageData(0, 0, copy.width, copy.height));
			});
			map.renderSync();
		});
		const alpha = (px, py) => image.data[(py * image.width + px) * 4 + 3];
		let sx = 0;
		let wx = 0;
		let sy = 0;
		let wy = 0;
		for (let i = -8; i < 8; i++) {
			const px = Math.round(ex) + i;
			const py = Math.round(ey) + i;
			sx += alpha(px, Math.round(ey) + 60) * (px + 0.5);
			wx += alpha(px, Math.round(ey) + 60);
			sy += alpha(Math.round(ex) + 60, py) * (py + 0.5);
			wy += alpha(Math.round(ex) + 60, py);
		}
		rows.push({ layer: name, x: +(sx / wx).toFixed(2), y: +(sy / wy).toFixed(2), "canvas size": `${image.width}x${image.height}` });
	}
	Object.values(layers).forEach((layer) => {
		map.removeLayer(layer);
		layer.dispose();
	});
	console.table(rows);
	return rows;
};
