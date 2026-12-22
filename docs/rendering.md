# Rendering and performance

WebGPU for OpenLayers?

- Taking into account we could have 2 or more users drawing for an unknown
  amount of time, the load on OpenLayers could expand, so delegating to the
  device's GPU for rendering would save browser power and deal with the load

## Where it's at

OpenLayers has no WebGPU renderer, but it does have WebGL layers, and those
are now in use:

| Layer                             | Renderer                                                               |
| --------------------------------- | ---------------------------------------------------------------------- |
| Slide tiles                       | WebGL (`WebGLTileLayer`) - brightness/contrast/gamma run in its shader |
| Saved annotations                 | WebGL, our own layer - `AnnotationLayer.ts`, see below                 |
| Cell-count dots, live and viewed  | WebGL                                                                  |
| ROI boxes, live and viewed        | WebGL                                                                  |
| Arrowheads                        | WebGL, in our own layer                                                |
| Shape being drawn / awaiting save | canvas - 1-2 features, needs style functions                           |
| Ruler                             | canvas - needs a text label                                            |

- Test with lots of data: `python scripts/seed_stress.py` (see [scripts/README.md](../scripts/README.md))
- Measure with `scripts/map_bench.js` - results below
- Compared against canvas with `?renderer=canvas` - see
  [evaluation.md](evaluation.md#canvas-against-webgl). Open the Annotations tool first,
  or the layer isn't drawing
- Saved annotations and their arrowheads have been drawn by our own WebGL
  layer since 9 December 2026 - see [below](#our-own-webgl-layer---2026-12-09).
  `?renderer=webgl` puts OpenLayers' `WebGLVectorLayer` and a canvas
  arrowhead layer back, which is what the measurements before that were of

## Where the map breaks - measured 2026-10-13

Load raised step by step with `seed_stress.py`, then `map_bench.js` run on
each step: circle-drag pans and wheel zooms driven by synthetic mouse events,
timing every frame. Dev server, slide 003, 1600x900 at device pixel ratio 1,
Chromium 152, AMD Radeon RX 7800 XT (D3D11). That's a high-end desktop GPU,
so treat these as a ceiling - a laptop will hit each limit sooner.

"Freeze" is main-thread long tasks (over 50 ms each) after the data arrives,
so the API's own time isn't counted. "Settle" is the redraw when the view
stops moving, which is when the WebGL layers rebuild their buffers - it's
the hitch at the end of every pan and every zoom step.

### Annotations

The seeded mix averages 36 points a shape (freehand traces are 120,
circles 51), so 25k annotations is about 0.9M points.

| Annotations | Pan at fitted view               | Worst frame | Freeze on opening | Settle |
| ----------- | -------------------------------- | ----------- | ----------------- | ------ |
| 2,000       | 60 fps                           | 17 ms       | none              | -      |
| 10,000      | 55 fps                           | 83 ms       | 103 ms            | -      |
| 25,000      | 20 fps first run, 35 fps after   | 233 ms      | 237 ms            | 64 ms  |
| 50,000      | 8 fps first run, 11-14 fps after | 617 ms      | 766 ms            | 174 ms |

- **Smooth up to ~10k, visibly laggy at 25k, unusable at 50k.** At 50k the
  map can't hold 60 fps sitting still.
- **It's the WebGL annotations layer.** At 25k, with layers switched off one
  at a time (warmed up): tiles only 60 fps, arrowheads only 60 fps, WebGL
  annotations only 35 fps, both 35 fps. The canvas arrowhead layer costs
  nothing worth measuring.
- **The cost while dragging is on the GPU, not in JavaScript.** OpenLayers'
  render takes under 0.5 ms of main-thread time per frame during a drag at
  25k, yet frames take ~30 ms. Once the view settles, the buffer rebuild is
  main-thread work and grows with the count - that's the stutter at the end
  of each gesture.
- The first run after the data loads is slower than later ones - compare
  warm runs.

### Cell-count dots

One saved count viewed at a time, as the viewer does.

| Dots    | Pan                                                                                                                 | Worst frame | Freeze on View | Settle |
| ------- | ------------------------------------------------------------------------------------------------------------------- | ----------- | -------------- | ------ |
| 10,000  | 60 fps                                                                                                              | 17 ms       | 479 ms         | 2 ms   |
| 100,000 | 60 fps                                                                                                              | 18 ms       | 728 ms         | 16 ms  |
| 250,000 | 57-60 fps                                                                                                           | 50 ms       | 1.3 s          | 40 ms  |
| 450,000 | 55-59 fps                                                                                                           | 67 ms       | 2.0 s          | 70 ms  |
| 500,000 | couldn't be saved at the time - over annotation-store's 30 MB request limit. Since raised to 80 MiB, a million dots |             |                |        |

- **Points are cheap to draw.** Panning holds ~60 fps all the way to the
  largest count the API will take. What breaks is the freeze when View is
  clicked: the dots JSON is parsed and every dot made into a Feature on the
  main thread in one go, and nothing responds until it's done.
- **About 225 ms of each freeze has nothing to do with the count being
  viewed.** `SavedCountList.tsx` parses every saved count's dots on every
  render, and clicking View re-renders the list. With the four counts above
  saved (810k dots in all), every click paid for all of them - which is why
  the 10k row's freeze is so high.

### What would move the limits

- Annotations: simplify shapes at low zoom so the GPU has fewer points
  when the whole slide is in view - done since, see
  [Less detail zoomed out](#less-detail-zoomed-out---2026-10-25). Loading by
  extent is still open: the map loads every annotation, though the Saved
  list pages (50 at a time from annotation-store).
- Dots: stop View freezing the page - done since, see
  [Big counts without the freeze](#big-counts-without-the-freeze---2026-12-22).
  Also done: the Saved list pages, and gets each count's colour
  and placed-by summary rather than its dots - those load only for the
  count viewed on the map.
- One count can now hold a million dots (POST /cellcounts takes 80 MiB).
  Not yet checked: the realtime hub takes messages up to 1 MB (about 17k
  dots), and a new count goes out to the session with all its dots. What
  happens past that - the message dropped, or the sender's connection
  closed - needs trying with a live session.

## Big counts without the freeze - 2026-12-22

Most of the freeze on View was making an OpenLayers feature for every dot and
putting each in the source, not reading the JSON. Hide paid for it again,
taking them all out. Now dots share features: up to 2,000 dots get one each,
and past that they're split into 2,000 runs in the order they were placed,
with one `MultiPoint` per colour in each (`dotFeatures` in
[CellCountDots.ts](../image-viewer/src/components/cell-count/CellCountDots.ts)).

Longest single block on the main thread, three goes each, in headless Chrome
on the dev server, with a made-up count of three colours:

| Dots    | View before          | View after         | Hide before          | Hide after      |
| ------- | -------------------- | ------------------ | -------------------- | --------------- |
| 10,000  | 62 / 73 / 197 ms     | 92 / 95 / <50 ms   | 53 / <50 / 103 ms    | 81 / 57 / <50 ms |
| 100,000 | 1010 / 589 / 850 ms  | 147 / 126 / 78 ms  | 748 / 574 / 684 ms   | 76 / <50 / 53 ms |
| 450,000 | 4155 / 4480 / 4817 ms | 249 / 276 / 247 ms | 4106 / 3972 / 5015 ms | <50 ms          |

- **10,000 is much the same** - it was never the problem.
- **One feature per colour for the whole count is quicker still, but wrong.**
  The last colour drawn covers the others wherever dots overlap, so a count
  that's a third each colour looked mostly blue. Runs keep the order dots were
  placed in: 85 of 1.27 million pixels differ from before at 10,000 dots, and
  1,430 at 100,000.
- **It's drawn once.** Any change to any count used to draw the viewed one
  again and move the map back to it.
- Counts shown by group and counts sent in messages use the same features.
- What's left is mostly reading the JSON. A worker could take that off the
  main thread, if counts this big turn up for real.

## Less detail zoomed out - 2026-10-25

Zoomed out, a shape's points sit far closer together than the screen's
pixels, and the GPU still drew every one. The WebGL annotations layer now
draws a copy of each annotation with the points it can't show dropped
([LessDetail.ts](../image-viewer/src/components/open-layers/LessDetail.ts)):

- Full detail below 2 slide pixels a screen pixel. Past that, a level per
  4x zoom out, each simplified (Douglas-Peucker) to half a screen pixel at
  the sharpest zoom it's used at - so a line never moves by more than that.
- A shape under a pixel across is drawn as its bounding box rather than
  vanishing.
- Everything still loads, and `annotationsSource` keeps the shapes as
  saved - picking, the arrowheads, View on map and the Saved lists read
  those. Only the GPU layer draws the copy, and it follows edits (a colour
  picked before saving shows straight away).
- A new level goes in when the view stops moving, which is when the WebGL
  layer rebuilds its buffers anyway. Each level is worked out once per shape
  and kept, so zooming back to one costs nothing.

What the GPU gets, from `LessDetail.eval.test.ts` - 2,000 shapes in
`seed_stress.py`'s mix, worst error measured against the saved points:

| Slide px per screen px             | Level | Points  | Of saved | Worst error |
| ---------------------------------- | ----- | ------- | -------- | ----------- |
| 1                                  | 0     | 102,234 | 100%     | 0 px        |
| 4                                  | 1     | 91,984  | 90%      | 0.25 px     |
| 16                                 | 2     | 69,636  | 68%      | 0.25 px     |
| 64                                 | 3     | 37,766  | 37%      | 0.25 px     |
| 244 (slide 003 fitted to 1600x900) | 4     | 19,152  | 19%      | 0.26 px     |

In the viewer, alice's 5,000 annotations on slide 003 at the fitted view
(1024x768, level 4): 186,229 points as saved, 48,780 drawn (26%). A
screenshot at level 4 and one at full detail differ in 29 of 157,904
pixels (0.02%, anti-aliasing at edges); the same check one level too
coarse, 33,304 (21%), so it would show if it were wrong. The main-thread
part of a settle went from ~37-40 ms to ~26-31 ms.

**Not measured yet:** frame rate while panning at 25k and 50k - the
benchmark needs the browser visible. Re-run `map_bench.js` on those steps
and add a column to the table above.

## Panning delay - what it turned out to be

Not rendering. Measured causes, in order of impact:

1. **OpenTelemetry console exporter** - ~40 lines per tile request drawn to
   the terminal made each 16-tile pan ~30-60 ms slower. Now off unless
   `Telemetry__Console=true`.
2. **Per-slide lock in the tiler** - every tile for a slide read one at a
   time. Replaced with a pool of 8 OpenSlide handles per slide. (Removing
   the lock outright crashed - the bundled OpenSlide can't open handles on
   several threads at once, so opens are still serialised.)
3. **White gaps while tiles load** - `preload: Infinity` on the tile layer,
   so lower-res tiles fill in as a blurry preview.

Stats for all of this are on the Grafana dashboard (see
[dashboard/README.md](../dashboard/README.md)).

## Ideas from xOpat

xOpat (Horák et al. 2023, see [background.md](background.md#read-and-noted))
is a WebGL slide viewer built for AI output layered over tissue. Not built
here, but close to what's here, since the slide tiles already go through
`WebGLTileLayer` with brightness, contrast and gamma in its shader.

- **Combine tiles before drawing.** When a slide has several layers (tissue,
  a model's heat map, an explainability map), xOpat fetches the tile for all
  of them in one request and caches the combined tile. Then WebGL is set up
  once and reused for every tile, without switching between layers. Their
  reasons: less memory, fewer HTTP requests, faster drawing, and custom
  blending and clipping between layers become possible. Here, the slide is
  one layer today, so it only matters once there's a second image layer -
  a model output, or a neighbouring slice in a [volume](zstack.md).
- **Data layers as shaders.** Each overlay is drawn by a small GLSL shader:
  identity, heat map (a value becomes the opacity of one colour), bi-polar
  heat map, colour map, edges. A layer can also be a clipping mask for the
  ones under it, so only areas above a threshold show. Here the same would be
  a `WebGLTileLayer` style per overlay.
- **A live GLSL editor.** GLSL is the language WebGL's shaders are written
  in. xOpat lets a user write one in the viewer and see it straight away.
  Powerful for researchers, too much for this project's users.
- **Two windows that move together.** Overlapping layers hide each other, so
  xOpat can split into two synchronised views, each showing different
  layers. Here it's two OpenLayers maps sharing one `View` - or, live, it's
  what Follow already does between two people
  ([thought-process.md](thought-process.md#navigation-as-a-mode-not-a-rule)),
  done between two panes on one screen.

Their requirements list also has the line for this page: with data this size,
"emphasis should therefore be put on rendering performance and low latency of
the interactions" - what the measurements above are for.

## Our own WebGL layer - 2026-12-09

OpenLayers' WebGL layer was what made 25k annotations slow (above), and it
can't draw an arrowhead, so those came from a canvas layer on top. Both are
replaced by one layer of our own,
[AnnotationLayer.ts](../image-viewer/src/components/open-layers/AnnotationLayer.ts),
with the buffers built by
[AnnotationBuffers.ts](../image-viewer/src/components/open-layers/AnnotationBuffers.ts).
It's the default. `?renderer=webgl` gives OpenLayers' layer back and
`?renderer=canvas` the canvas one, for comparing; a browser without WebGL2
gets OpenLayers' layer, which manages on WebGL1
([renderer.ts](../image-viewer/src/components/open-layers/renderer.ts)).

### What it does differently

- **The view is a uniform.** OpenLayers rebuilds a WebGL vector layer's
  buffers every time the view stops moving, relative to the new centre -
  that's the settle hitch measured above. Ours stores each shape once, in
  slide coordinates relative to a nearby origin (so they fit a float32 at
  full zoom), and passes the view to the shader as a 2x2 matrix and an
  offset. Moving the view never rebuilds anything.
- **An outline is one instance per segment**, drawn as a capsule (a line
  with round ends) in the fragment shader. Joins and caps come free, so
  nothing on the CPU works out miters or triangulates a stroke. Dashes are
  measured along the line and each dash is a capsule too, matching
  OpenLayers' round-capped dashes, with the same period as `dashPeriod` in
  Styles.ts.
- **A circle is one instance**, drawn from its centre and radius, not 50
  segments. A saved circle is a 50-sided polygon; anything with every
  corner within 0.5% of the same distance from the middle counts, so a
  reshaped circle is drawn as the polygon it now is. It's exact at every
  zoom, where the polygon was 50 straight edges.
- **An arrowhead is one instance**, a triangle at the arrow's last point,
  sized in the shader the way `arrowHeadRadius` sizes it - the smaller of
  its largest size and 9/40 of the last segment on screen. The canvas
  arrowhead layer comes off the map.
- **Fills** are triangles from earcut, drawn first, so every fill is under
  every outline, as in OpenLayers' layer.
- **Chunks of 512 shapes.** An edit rebuilds only its chunk. Building is
  spread across frames, 6ms at a time, so loading 50k shapes or zooming to
  a new level never freezes the page - shapes come in over a few frames
  instead. A chunk being rebuilt keeps drawing its old buffers until the
  new ones are ready.
- **A group's shapes share chunks**, and only shapes that changed are touched
  (`showAnnotations` in annotationFeatures.ts). Hiding a group frees its
  chunks and builds nothing; showing it builds only its own. Before this
  every toggle emptied the map, read all the GeoJSON again and rebuilt every
  chunk. Measured 2026-12-16 with 20,000 annotations in 12 groups, dev
  server, times in ms from one or two runs each:

  | Toggle               | Shapes rebuilt   | Page blocked  |
  | -------------------- | ---------------- | ------------- |
  | Hide 594             | 19,406, now 0    | 948, now 160  |
  | Show 594             | 20,000, now 594  | 945, now 105  |
  | Hide 6,006           | 13,994, now 0    | 637, now 180-250 |
  | Show 6,006           | 20,000, now 6,006 | 843, now 150-292 |

  Past 64 groups they share, so thousands of tiny ones don't each cost a
  chunk. That's 47 chunks here rather than 40. Groups now stack in a fixed
  order where shapes overlap.
- **Two LessDetail levels kept per chunk** - the one it's drawing and the
  one before, built from the saved shapes. Zooming back a step costs
  nothing; going further back builds that level again, a few frames at a
  time once the view stops. A new level is built once the view stops, as
  LessDetail does; while moving, a chunk draws the last level it had.

### Does it draw the same thing

[map_compare.js](../scripts/map_compare.js) draws up to 60 shapes that
don't touch each other three ways - OpenLayers' WebGL layer plus its canvas
arrowheads, ours, and OpenLayers' canvas layer - and compares the pixels.
Shapes that don't touch, because with thousands overlapping the order two
layers draw opaque lines in decides the colour, and that's all a dense view
measures. OpenLayers' layer gets the same LessDetail copy it gets in the
viewer. Headless Chrome, 1582x804 at device pixel ratio 1, Intel graphics.
A pixel differs if any channel is off by more than 64 of 255.

| Slide px per screen px | Shapes | Inked px | Differ | Slightly (16-64) |
| ---------------------- | ------ | -------- | ------ | ---------------- |
| 8                      | 12     | 205,918  | 0.23%  | 2.55%            |
| 40                     | 60     | 46,773   | 1.19%  | 11.96%           |
| 200                    | 60     | 5,780    | 7.11%  | 21.38%           |

By kind, as a share of that kind's inked pixels (the kinds with a few
thousand pixels or more):

| Kind             | At 8               | At 40            | At 200          |
| ---------------- | ------------------ | ---------------- | --------------- |
| Rectangle dashed | 0.01% of 115,017   | 0.44% of 12,510  | 8.6% of 372     |
| Polygon          | 0.03% of 32,788    | 0.31% of 7,194   | 2.97% of 1,382  |
| Polygon dashed   | 0.18% of 30,721    | -                | 13.3% of 150    |
| Rectangle        | -                  | 0.20% of 16,486  | 5.84% of 908    |
| Circle           | 1.43% of 24,059    | 1.37% of 2,990   | 6.87% of 1,077  |
| Line dashed      | 0.14% of 1,479     | 0.49% of 1,016   | 0.37% of 267    |
| Freehand         | 1.64% of 794       | 1.84% of 1,632   | 4.95% of 303    |
| Arrow            | 3.79% of 449       | 6.02% of 1,960   | 14.7% of 109    |

All of it is in [evaluation-data/rendering-compare.json](evaluation-data/rendering-compare.json).
To see it, `--compare compare.png` saves OpenLayers, ours and the
differences in red side by side.

- **Fills, rectangles, polygons, lines and dashes match** to within half a
  percent. Dashes start and end on the same pixels as OpenLayers' and
  canvas's: a 3px dashed line gave 15px dashes at the same 6 positions all
  three ways.
- **Arrowheads match in size.** Ink in a 60px box round the tip, arrow and
  head together, against the canvas layer at device pixel ratio 1.25: 316
  against 314, 200 against 199 for a short arrow whose head shrinks, 311
  against 311 pointing straight up. The differences are on the triangle's
  edges, because OpenLayers' canvas renderer rounds where it puts a
  symbol to a whole pixel once the view stops (`snapToPixel` in
  `ol/renderer/canvas/VectorLayer.js`). Ours sits on the arrow's end.
- **Circles differ on purpose.** OpenLayers draws the 50-sided polygon,
  simplified zoomed out; ours is round.
- **Small shapes zoomed out** (200 slide pixels a screen pixel) differ more
  in percent because there are only a few hundred inked pixels, so a
  handful of edge pixels is a lot.
- **Where lines land.** A 3px horizontal and vertical line, off any pixel
  boundary, against where OpenLayers' own transform puts them. At device
  pixel ratio 1 all three are within 0.05px. At 1.25 (a laptop's 125%
  scaling) ours was 0.13px off and OpenLayers' WebGL layer 0.48px up - so
  on a scaled screen part of any difference on thin lines is OpenLayers'
  half pixel, not ours.

### How fast

Headless Chrome on the GPU, timed with
[map_bench.js](../scripts/map_bench.js) through
[map_bench_headless.mjs](../scripts/map_bench_headless.mjs). Full table in
[evaluation.md](evaluation.md#our-own-webgl-against-openlayers). Panning at
the fitted view and the redraw once the view stops:

| Annotations | OpenLayers WebGL pan | Ours pan | OpenLayers settle | Ours settle |
| ----------- | -------------------- | -------- | ----------------- | ----------- |
| 10,000      | 20 fps               | 60 fps   | 87 ms             | 2.5 ms      |
| 25,000      | 5.8 fps              | 55 fps   | 250 ms            | 2.0 ms      |
| 50,000      | 3.0 fps              | 44 fps   | 381 ms            | 5.9 ms      |

- **The settle hitch is gone.** It was OpenLayers rebuilding buffers, and
  ours has none to rebuild. What's left is drawing.
- **Nothing on the main thread over 50ms** at any count, against 0.7 to
  2.5 seconds of long tasks per step for OpenLayers' layer.
- **The canvas arrowhead layer was costing more than it looked.** With our
  layer drawing everything else, switching the arrowheads layer off took
  20k annotations from 11 fps to 59 fps panning and the settle from 134 ms
  to 2.2 ms (one run each) - its style function runs on every annotation
  each time the view stops. The earlier "costs nothing worth measuring" above was true
  only while OpenLayers' WebGL layer was the slower of the two. Drawing
  the heads ourselves is what took it off the map.
- **On other hardware** - a 4x slower CPU and no GPU at all - see
  [evaluation.md](evaluation.md#other-hardware). On a slow CPU it stays
  usable to 25k where OpenLayers' layer doesn't; with no GPU nothing is.
- **At 50k it's the GPU.** 44 fps panning, 33 at worst zooming in, with
  98 chunks and 46MB on the GPU. It holds up; it just isn't 60 on
  integrated graphics.

### Limits

- **GPU memory is two levels' worth.** alice's 20k shapes, zoomed from the
  fitted view right in and back out, measured with the layer's `stats()`:

  | Slide px per screen px | On the GPU |
  | ---------------------- | ---------- |
  | 300 (fitted)           | 12.8MB     |
  | 80                     | 20MB       |
  | 20                     | 28.7MB     |
  | 5                      | 34.3MB     |
  | 1 (full detail)        | 34.3MB     |

  Full detail and the level next to it is the most it holds - about 18MB
  and 16MB. Keeping every level, as the first version did, came to about
  60MB.
- **No culling.** Every chunk draws every frame, on screen or not. Chunks
  are filled in load order, not by place, so a chunk's extent is most of
  the slide and culling by chunk wouldn't skip much.
- **Overlapping joins.** Each segment is its own capsule, so where two meet
  the soft edges overlap and the outside of a sharp bend is a touch
  darker than one stroke would be. A see-through stroke colour would show
  the overlap; the colour picker only gives solid colours.
- **WebGL2 only.** Without it the viewer uses OpenLayers' layer instead.
  Every desktop browser of the last few years has it.
- **No hit detection**, same as OpenLayers' layer here - picking reads the
  saved shapes.

