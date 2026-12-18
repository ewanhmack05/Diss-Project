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

- `scripts/cellvit/live_output.py` turns each finished batch into a line of
  `live.ndjson` (CellViT++ imports it, see `scripts/cellvit/README.md`).
- `scripts/cellvit/live_relay.py` posts each line to the hub. It runs on
  Windows because WSL's default NAT networking can't reach `localhost` there.
- The hub keeps the latest run per slide in memory and pushes it to whoever's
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
`Detections:MaxRunsPerSlide` runs (default 5), oldest dropped first, and a
`runId` the hub already has gets 409. `model` is the detector and
`classifier` the head that labelled the cells, both shown on the run.

```json
{ "runId": "0b6c…", "slideId": "003", "totalBatches": 3652,
  "model": "CellViT++ SAM-H x40", "classifier": "midog",
  "classes": [{ "name": "Mitotic", "colour": "#5C14BA" }, { "name": "Hard-Negative", "colour": "#FF0000" }],
  "startedAt": 1797600000000 }
```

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
even number of coordinates, at least 6, all finite.

## Watching (hub to viewer, SignalR `/hubs/detections`)

Same sign-in as `/hubs/slides`, so guests in a session can watch too.

- `Watch(slideId)` joins that slide's watchers and returns the runs it has
  on that slide, newest first (an empty list if none). Each is
  `{ run, batches, finished, truncated }`: `run` is the start body, `batches`
  every batch kept so far (as in `BatchDetected`), `finished` the finish body
  or `null`, `truncated` true when the hub stopped keeping batches (see below).
- `Unwatch(slideId)` leaves.

Pushed to that slide's watchers:

- `RunStarted(run)`: the start body.
- `BatchDetected(batch)`: the batch body plus `runId`, `done` (batches
  received so far) and `receivedAt` (hub clock).
- `RunFinished(end)`: the finish body plus `runId`.

The hub keeps up to `Detections:MaxBacklogPoints` coordinates per run
(default 5,000,000, about 100,000 cells) for people who start watching late.
Past that, batches are still pushed but not kept, and `truncated` says so.

## In the viewer

The AI panel (toolbar, sparkle icon) lists every run on the slide, newest
first: its model, classifier, start time and how long it took or has left. A
live run has a progress bar, and the toolbar button has a dot while one is
running. Each run is one layer to show or hide. Finished runs you only join
later start hidden. **Open in Cell Count** and **Open in Annotations** save
the run into the collection you're in as a group (see
`scripts/cellvit/README.md`), and **Load results file** adds a run from its
`_cells_for_app.geojson`. That copy replaces the live one, with the doubled
cells gone. The code is `image-viewer/src/components/ai/` and
`context/AiRunsContext.tsx`.

A whole slide is millions of cells, and OpenLayers' WebGL layer rebuilds its
buffers for every feature it holds each time the view stops. So
`ai/aiTiles.ts` buckets a run's cells into 1024 px tiles. Zoomed in (under 2
slide pixels per screen pixel), only the tiles in and around the view are
outlined. Zoomed further out, each cell is a dot painted into one canvas the
size of the screen. On 003 (2.8M cells), with `playback/measure-ai.js` on
an RX 7800 XT:

| | Every cell on the GPU | Tiles and dots |
|---|---|---|
| Pan, until drawn | ~16 s | ~0.36 s |
| Dragging | 5 fps | 55 fps |
| JS heap, after GC | 3.0 GB | 0.45 GB |
| Chrome, in all | 5.4 GB | 1.4 GB |

Most of the 0.36 s is the slide's own tiles loading. On the processor's
built-in Radeon graphics, closer to a laptop, the tiles and dots drag at
32 fps with pans drawn in ~0.38 s.

## Latency

`detectedAt` is stamped by CellViT++ when the batch's post-processing comes
back, `sentAt` by the relay, `receivedAt` by the hub, and the viewer notes
when it drew the batch. The AI tab shows the median detect → hub and hub →
screen times for the run. Hub → screen compares two clocks, so it's only
exact on the machine running the hub. The hub logs each run's median detect →
hub time when it finishes, and records every batch in the
`detections.batch.latency` histogram (milliseconds) for OpenTelemetry.
