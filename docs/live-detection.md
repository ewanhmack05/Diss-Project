# Live cell detection

CellViT++ takes minutes to an hour on a whole slide. Live detection shows its
outlines on the slide as each batch of patches finishes, for everyone looking
at that slide, instead of waiting for the end. It's also how the time from a
detection to a screen is measured: each batch carries when it was detected,
sent, received by the hub and drawn.

```
CellViT++ (WSL)  --append-->  live.ndjson  --tail-->  live_relay.py (Windows)
                                                          |  POST /detections/...
                                                          v
viewer AI tab  <--SignalR /hubs/detections--  realtime-hub
```

A run on part of a slide can also be started from the viewer ("Area runs"
below). That goes the other way, and `scripts/cellvit/runner.py` on the
detection PC picks it up:

```
viewer AI tab  --RequestRun-->  realtime-hub  <--POST /detections/runner--  runner.py  -->  detect.sh
```

- `scripts/cellvit/live_output.py` turns each finished batch into a line of
  `live.ndjson` (CellViT++ imports it, see `scripts/cellvit/README.md`).
- `scripts/cellvit/live_relay.py` posts each line to the hub. It runs on
  Windows because WSL's default NAT networking can't reach `localhost` there.
- The hub keeps the last few runs per slide in memory and pushes it to whoever's
  watching. Nothing is saved: the final file from the run is what you keep.

What's live is each batch as CellViT++ made it, before its last step removes
cells counted twice where patches overlap. So a cell on a patch edge can show
twice until you load the final outlines.

## Coordinates

Every point is level-0 pixels of the slide as the tiler serves it, x right and
y down, already shifted by the slide's bounds where it has them (the same
frame as `cellvit_to_app.py` writes). The viewer flips y for the map.

A cell is one flat array: `[classIndex, x0, y0, x1, y1, ...]`, at least three
points, ring not closed, simplified by up to 1 px (`live_output.simplify`). `classIndex` is a position in the run's `classes`.

## Ingest (relay to hub, HTTP)

Every request carries `X-Detection-Key`, which has to match the hub's
`Detections:IngestKey`. Without that setting the endpoints answer 404, and a
wrong key gets 401. Times are Unix milliseconds.

`POST /detections/runs` starts a run. A slide keeps its last
`Detections:MaxRunsPerSlide` runs (default 50), oldest dropped first. They're
dropped sooner if together they'd pass five runs at `Detections:MaxBacklogPoints`
each, which is about five whole slides. A `runId` the hub already has gets 409. `model` is the detector and
`classifier` the head that labelled the cells, both shown on the run.

```json
{ "runId": "0b6c…", "slideId": "003", "totalBatches": 3652,
  "model": "CellViT++ SAM-H x40", "classifier": "midog",
  "classes": [{ "name": "Mitotic", "colour": "#5C14BA" }, { "name": "Hard-Negative", "colour": "#FF0000" }],
  "startedAt": 1797600000000 }
```

An area run also has `area`, what it was limited to: `[x0, y0, x1, y1, ...]`,
one closed shape with the last point left off. Without it the run covers the
whole slide.

A run on a z-stack has `slices`, how many sections there are, and every one of
its batches has `slice`, which it's on, from 0. Both are left out on a flat slide.

`POST /detections/runs/{runId}/batches` adds one batch. `index` is the
batch's place in the run; batches can arrive in any order.

```json
{ "index": 41, "cells": [[1, 1200, 340, 1204, 338, 1209, 345]], "detectedAt": 1797600052000, "sentAt": 1797600052040 }
```

`POST /detections/runs/{runId}/finish` ends it. `cells` is the count after
CellViT++ removed the doubles, when it got that far.

```json
{ "finishedAt": 1797604800000, "failed": false, "cells": 412003 }
```

Answers: 204 done, 400 for a body that breaks the rules below, 404 for a run
the hub doesn't have, 409 for a batch or finish after the run finished.

Rules the hub checks: `slideId` 1 to 128 characters; `model` and
`classifier` 1 to 128 characters; `totalBatches` 1 to
1,000,000; 1 to 64 classes, each with a name and a `#RRGGBB` colour; `index`
0 to `totalBatches - 1`, once each; every cell has a valid `classIndex` and an
even number of coordinates, at least 6, all finite; an `area` has 3 to 500
points, all finite, and is at least 1 px each way; `slices` is 1 to 10,000, and a
batch has a `slice` below that if the run has `slices`, and none if it doesn't.

## Watching (hub to viewer, SignalR `/hubs/detections`)

Same sign-in as `/hubs/slides`, so guests in a session can watch too.

- `Watch(slideId)` joins that slide's watchers and returns the runs it has
  on that slide, newest first (an empty list if none). Each is
  `{ run, done, finished, truncated }`: `run` is the start body, `done` how
  many batches have come in, `finished` the finish body or `null`, `truncated`
  true when the hub stopped keeping batches (see below).
- `Backlog(runId, have)` streams the batches kept (as in `BatchDetected`)
  apart from the indexes in `have`, one at a time since a whole slide is about
  400 MB. Someone joining late sends an empty list. Someone whose connection
  dropped, like a laptop that slept, sends what they've got and only gets the
  gap. The viewer asks for a run's when it's shown.
- `Clock()` is the hub's time. The viewer uses it to correct for its own clock
  in the hub to screen time. Batches that came while the tab was hidden are
  left out of that too, since browsers don't draw then (`not_live` in the
  timings CSV).
- `Unwatch(slideId)` leaves.
- `Queue()`, `RequestRun({ slideId, classifier, area })` and `CancelRun(jobId)`
  are for area runs, below.

Pushed to that slide's watchers:

- `RunStarted(run)`: the start body.
- `BatchDetected(batch)`: the batch body plus `runId`, `done` (batches
  received so far) and `receivedAt` (hub clock).
- `RunFinished(end)`: the finish body plus `runId`.

Pushed to everyone connected: `QueueChanged(state)`, as `Queue()` returns.

The hub keeps up to `Detections:MaxBacklogPoints` coordinates per run
(default 100,000,000, where a whole slide is about 60 million) for people who
join late or drop out. They're gzipped in memory, so a whole slide is about
140 MB. Past that, batches are still pushed but not kept, and `truncated` says so.

## Area runs

In the AI panel, pick Rectangle, Circle or Polygon, draw on the slide, pick a
model and press **Run detection**. The model only runs on the patches that
touch the area, and cells centred outside it are dropped before they're sent
or saved. Everyone on the slide sees the run and the outline of its area.

The area stays picked after a run, so you can choose another model and run that
on it too. **Use this area** on any earlier area run picks that one's. A model
can't be run twice on the same area unless the first was stopped or failed.

- The hub keeps the queue, in memory. One run goes at a time, in the order
  asked, whichever slide they're on. It holds 20 waiting runs, 5 a person.
  Guests can see it but not add to it.
- `Queue()` is `{ classifiers, jobs }`. `classifiers` is what the detection PC
  can run and is empty when it isn't connected, which is when nothing can be
  asked for. A job is `{ id, slideId, classifier, area, requestedBy,
  requestedAt, status, error }` with `status` one of `queued`, `running`,
  `stopping` or `failed`. Its `id` becomes the run's `runId`.
- Only whoever asked for a run can cancel it. One that failed stays listed,
  with why, until they dismiss it.

`runner.py` asks for work rather than being sent it, so the detection PC needs
no open port. Both of its endpoints want the same key as the rest:

- `POST /detections/runner` every 2 s, with
  `{ "classifiers": [{ "name", "classes" }], "running": jobId | null }`. The
  answer is `{ "start": job | null, "cancel": true | false }`. After 15 s
  without one the hub takes the PC as gone. A runner that comes back without
  the job it was on has lost it, so that job is marked as failed.
- `POST /detections/jobs/{id}/finish` with `{ "error": null | "why" }`.

The slide id and model are looked up in the runner's own lists and passed as
arguments, never through a shell, since they come from a browser.

Most of a small area's time is loading: the model, and finding the tissue on
the slide.

## Z-stacks

`scripts/cellvit/stack.sh FOLDER lizard` runs every section of a volume, one
after another, and the viewer shows them as a single run (`scripts/cellvit/README.md`).
Each section is a run of its own to CellViT++, with its own `live.ndjson`.
`live_relay.py` given the folder joins them: it adds up the batches from the
patch counts in `stack.json`, then sends each section's with its `slice`.

In 2D the map only draws the cells on the slice you're on, and the panel says
how many that is. Types picked, **Open in Cell Count** and **Open in
Annotations** work as on a flat slide, with the counts and outlines saved on the
slice they're from. Hub to screen time only covers batches on the slice you were on.

In 3D the cells are part of the block (`ai/aiVolume.ts`, drawn in
`depth/volumeShader.ts`), so the cut, slices drawn and gaps apply to them:

- From far off, the same map of the most common type as in 2D, over the tissue.
- Close up, a dot per cell. A voxel is 11 µm on `liver`, about a nucleus, so
  neighbours can share one; the rarer type wins.
- A few cells, like one rare type picked, are bigger dots at any distance.

Turn **Tissue opacity** down to see the cells inside the block. At 0 there's
only the cells. Runs loaded from a file aren't tied to a slice, so they show on
every one in 2D and not at all in 3D.

Building it takes 0.6 s for 735,000 cells on 15 slices and 1.8 s for 1.8M on 47,
then 0.1 and 0.2 s for each update while a run is live, as only the slice that
grew is done again. The block turns at the same speed with cells as without.

Area runs can't be started on a z-stack: the detection PC only looks for single
slide files.

## In the viewer

The AI panel (toolbar, sparkle icon) lists every run on the slide under the
model that made it (lizard, panoptils and so on), newest first: its detector,
start time and how long it took or has left. Click a model to fold its runs. A
live run has a progress bar, and the toolbar button has a dot while one is
running. Each run is one layer to show or hide. Finished runs you only join
later start hidden. **Open in Cell Count** and **Open in Annotations** save
the run into the collection you're in as a group, only the types picked if
any are (see `scripts/cellvit/README.md`). A whole slide is too many cells for
either, so pick Mitotic to save just those. **Load results file** adds a run from its
`_cells_for_app.geojson`. That copy replaces the live one, with the doubled
cells gone. The code is `image-viewer/src/components/ai/` and
`context/AiRunsContext.tsx`.

A whole slide is millions of cells, and OpenLayers' WebGL layer rebuilds its
buffers for every feature it holds each time the view stops. So
`ai/aiTiles.ts` buckets a run's cells into 1024 px tiles, and draws it one of
two ways.

A run of up to 50,000 cells, like most area runs, has every outline drawn at
every zoom. With `playback/measure-ai.js` on an RX 7800 XT, outlines only:

| Cells | Pan, until drawn | Dragging |
|---|---|---|
| 25,000 | 0.33 s | 55 fps |
| 50,000 | 0.33 s | 55 fps |
| 100,000 | 0.43 s | 55 fps |
| 200,000 | 0.81 s | 50 fps |

Bigger ones, like a whole slide, depend on the zoom (slide pixels per screen
pixel). A live run starts as all outlines and swaps when it gets past 50,000.

- Under 2: real outlines, only for the tiles in and around the view.
- 2 to 14: a solid disc on each nucleus, a bit bigger than the run's nuclei
  usually are.
- Over 14: a map of the most common type in each 4 px square, smoothed, and
  fainter where there are fewer cells. Single cells are too small to see here,
  and would cover each other.

The last two are painted into one canvas the size of the screen. A rare type
is never the most common, so clicking types in the panel shows only those, at
any zoom. When the cells showing are few, like neutrophils on 003, they keep a
disc each instead of the map for as long as there's room.

On 003 (2.8M cells), measured the same way:

| | Every outline | By zoom |
|---|---|---|
| Pan, until drawn | ~16 s | ~0.36 s |
| Dragging | 5 fps | 55 fps |
| JS heap, after GC | 3.0 GB | 0.45 GB |
| Chrome, in all | 5.4 GB | 1.4 GB |

Most of the 0.36 s is the slide's own tiles loading. On the processor's
built-in Radeon graphics, closer to a laptop, it drags at 32 fps
with pans drawn in ~0.38 s.

## Latency

`detectedAt` is stamped by CellViT++ when the batch's post-processing comes
back, `sentAt` by the relay, `receivedAt` by the hub, and the viewer notes
when it drew the batch. The AI tab shows the median detect → hub and hub →
screen times for the run. Hub → screen compares two clocks, so it's only
exact on the machine running the hub. The hub logs each run's median detect →
hub time when it finishes, and records every batch in the
`detections.batch.latency` histogram (milliseconds) for OpenTelemetry.
