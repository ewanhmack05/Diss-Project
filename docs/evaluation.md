# Evaluation

Measurements of the version control and collaboration work, for the write-up. Every
table here comes from the result files in [evaluation-data](evaluation-data), and how to
run them again is at the end.

Measured on 5 November 2026 on a Lenovo laptop (Intel Core Ultra 7 155H, 31GB, Intel
integrated graphics) with everything local: annotation-store and realtime-hub as Release
builds in Production mode, Postgres 17 in Docker, and a database made for this and
nothing else. Sign-in was real Keycloak. **There's no real network in any of this**, so
times are what the software adds, and a real connection adds to them.

## What it shows

1. **Last change wins silently loses a lot once people overlap.** Up to 73% of saves
   replaced someone else's change with nobody told. First change wins lost none across
   3,117 saves, at the cost of stopping people to choose, up to about 10 times per person
   per minute under this load. Neither is simply better - it's a trade between losing
   work and interrupting people, which is the case for picking per session.
2. **How fast people see changes matters as much as who's in the room.** Going from 0.5
   to 5 seconds' notice more than doubled collisions at 6 and 12 people, and more than
   that at 2. So keeping live updates quick reduces conflicts under either policy.
3. **Merging is what makes text safe.** With Yjs every letter survived and over 99.5% of
   words stayed in one piece, against 8-56% of words kept if each save replaced the box.
4. **Live updates are far quicker than people notice.** A median of 1-3ms to reach
   everyone, up to 50 people, with no ops lost. The hub isn't what limits collaboration
   at this size.
5. **Keeping the history is cheap, except for deletes.** An edit costs about 150 bytes,
   against 1,325 for the row, so edits can be kept for good. A delete keeps the whole row.
6. **Snapshots help modestly on time and a lot on size.** About three times quicker to
   work out a rollback at this size, at 820KB against 25MB for whole rows.
7. **WebGL is what makes the map usable at this load.** About 15 times quicker than canvas
   while moving at 25,000 annotations, though neither is smooth on integrated graphics.

## Two people changing the same thing

Simulated people recolour the same 3 annotations, each about every 4 seconds, for 60 seconds,
from a copy of its colour that only catches up with other people's changes after the notice
delay. Each combination ran 3 times with different seeds, 54 runs in all. Turned down under
first change wins, they put theirs over it half the time. From
[eval_conflicts.py](../scripts/eval_conflicts.py) and
[simulate_conflicts.py](../scripts/simulate_conflicts.py).

| Policy            | People | Notice | Saves | Collided          | Silently lost | Turned down | Asked per person per minute | Median save |
| ----------------- | ------ | ------ | ----- | ----------------- | ------------- | ----------- | --------------------------- | ----------- |
| First change wins | 2      | 0.5s   | 81    | 2 (2.4% ± 2.1)    | 0             | 2           | 0.33                        | 72ms        |
| First change wins | 2      | 2s     | 85    | 12 (14.1% ± 3.3)  | 0             | 12          | 2.00                        | 71ms        |
| First change wins | 2      | 5s     | 97    | 23 (23.7% ± 1.0)  | 0             | 23          | 3.83                        | 69ms        |
| First change wins | 6      | 0.5s   | 280   | 50 (17.9% ± 1.0)  | 0             | 50          | 2.78                        | 74ms        |
| First change wins | 6      | 2s     | 314   | 112 (35.7% ± 1.4) | 0             | 112         | 6.22                        | 64ms        |
| First change wins | 6      | 5s     | 338   | 159 (47.0% ± 0.2) | 0             | 159         | 8.83                        | 28ms        |
| First change wins | 12     | 0.5s   | 580   | 154 (26.5% ± 1.2) | 0             | 154         | 4.28                        | 68ms        |
| First change wins | 12     | 2s     | 651   | 308 (47.3% ± 2.4) | 0             | 308         | 8.56                        | 45ms        |
| First change wins | 12     | 5s     | 691   | 370 (53.5% ± 0.2) | 0             | 370         | 10.28                       | 32ms        |
| Last change wins  | 2      | 0.5s   | 81    | 4 (5.2% ± 6.1)    | 4             | 0           | 0.00                        | 74ms        |
| Last change wins  | 2      | 2s     | 81    | 11 (13.4% ± 7.2)  | 11            | 0           | 0.00                        | 72ms        |
| Last change wins  | 2      | 5s     | 83    | 23 (27.8% ± 8.0)  | 23            | 0           | 0.00                        | 73ms        |
| Last change wins  | 6      | 0.5s   | 252   | 44 (17.4% ± 3.4)  | 44            | 0           | 0.00                        | 70ms        |
| Last change wins  | 6      | 2s     | 251   | 128 (51.0% ± 0.4) | 128           | 0           | 0.00                        | 70ms        |
| Last change wins  | 6      | 5s     | 251   | 166 (66.1% ± 0.8) | 166           | 0           | 0.00                        | 70ms        |
| Last change wins  | 12     | 0.5s   | 503   | 167 (33.2% ± 2.0) | 167           | 0           | 0.00                        | 79ms        |
| Last change wins  | 12     | 2s     | 500   | 337 (67.4% ± 4.3) | 337           | 0           | 0.00                        | 78ms        |
| Last change wins  | 12     | 5s     | 503   | 367 (73.0% ± 4.9) | 367           | 0           | 0.00                        | 72ms        |

The ± is the standard deviation between the 3 runs.

- **Collided** means a save would have replaced a change the person hadn't seen. Under last
  change wins, every one of those is a silent loss, so those two columns match.
- **Nothing was lost silently under first change wins.** Of 1,190 turned down, 595 kept the
  other person's and 589 put theirs over it, knowing it was there. The other 6 were turned
  down again on the way, by someone getting in first.
- **The store's history agrees.** In all 54 runs the number of changes in the history is
  exactly what the script counted: every save and the 3 annotations added, less anything
  turned down. So these counts aren't only the script's own view.
- **First change wins' save times aren't comparable.** A refused save returns quickly and
  they're counted in the median, which is why it drops as low as 28ms where most are refused.
  Accepted saves took about 70ms either way, which is the most it delays other people seeing
  a change, since first change wins sends it once it's saved.

**How far to trust this:** it's a stress test. Nobody recolours the same 3 things every 4 seconds
for a minute, so real sessions will collide far less. The notice delay is a stand-in for
attention, and a person turned down doesn't choose at random. The pattern is the finding - how
loss grows with overlap, and what each policy does about it - not the exact percentages.

## Text: Yjs against last save wins

The same simulated typing goes through two things: the real Yjs library as the viewer uses it,
moving the caret with a copy of the viewer's `transformIndex`, and a plain box where each save
replaces the last. 120 seconds of typing, 5 seeds each. From
[eval_text_merge.mjs](../scripts/eval_text_merge.mjs).

| People | Notice | Words typed | Yjs: letters kept | Yjs: words intact | Last save: letters kept | Last save: words intact |
| ------ | ------ | ----------- | ----------------- | ----------------- | ----------------------- | ----------------------- |
| 2      | 0.5s   | 47          | 100.0%            | 100.0%            | 55.8%                   | 55.9%                   |
| 2      | 2s     | 47          | 100.0%            | 99.6%             | 52.0%                   | 51.9%                   |
| 2      | 5s     | 47          | 100.0%            | 100.0%            | 51.6%                   | 51.5%                   |
| 6      | 0.5s   | 140         | 100.0%            | 99.9%             | 26.8%                   | 26.8%                   |
| 6      | 2s     | 140         | 100.0%            | 99.7%             | 19.2%                   | 19.2%                   |
| 6      | 5s     | 140         | 100.0%            | 100.0%            | 16.6%                   | 16.6%                   |
| 12     | 0.5s   | 278         | 100.0%            | 99.9%             | 15.2%                   | 15.2%                   |
| 12     | 2s     | 278         | 100.0%            | 99.9%             | 10.5%                   | 10.5%                   |
| 12     | 5s     | 278         | 100.0%            | 100.0%            | 8.5%                    | 8.4%                    |

- **Yjs never lost a letter, and everyone ended with the same text**, in every run.
- **A plain box loses most of it** past two people, since someone with unsaved typing saves over
  whatever's happened since. It's nearly half even with two.
- **Relayed text costs about 12 bytes a letter**, which is what the hub holds per letter while a
  box is open. Saved in Yjs' own form it's about 1.4 bytes.

**How far to trust this:** typing is simulated and constant, so everyone typing in one box for
two minutes is far heavier than real use. This doesn't go through the viewer or the hub, and
last save wins here is a model, since the app has always merged these fields. It says what the
merge is worth, not how often people do this.

## How long a change takes to reach everyone

One person sends an annotation op 5 times a second, 300 in all, through the real hub over WebSockets,
and everyone else in the room times it arriving. From
[eval_latency.py](../scripts/eval_latency.py) and [eval_latency.mjs](../scripts/eval_latency.mjs).

| People | Viewports moving | Median to each person | 95%   | 99%   | Median to whole room | 95% whole room | Ops missing |
| ------ | ---------------- | --------------------- | ----- | ----- | -------------------- | -------------- | ----------- |
| 2      | None             | 1.3ms                 | 2.8ms | 4.6ms | 1.3ms                | 2.8ms          | 0           |
| 6      | None             | 1.4ms                 | 2.9ms | 5.7ms | 1.5ms                | 3.3ms          | 0           |
| 12     | None             | 1.5ms                 | 3.1ms | 7.8ms | 1.8ms                | 3.5ms          | 0           |
| 25     | None             | 1.8ms                 | 3.7ms | 7.9ms | 2.4ms                | 4.4ms          | 0           |
| 50     | None             | 2.5ms                 | 6.7ms | 9.4ms | 3.5ms                | 9.0ms          | 0           |
| 2      | 2/s each         | 1.2ms                 | 2.8ms | 4.7ms | 1.2ms                | 2.8ms          | 0           |
| 6      | 2/s each         | 1.3ms                 | 2.8ms | 5.4ms | 1.4ms                | 3.3ms          | 0           |
| 12     | 2/s each         | 1.3ms                 | 3.0ms | 9.5ms | 1.6ms                | 3.6ms          | 0           |
| 25     | 2/s each         | 1.8ms                 | 5.7ms | 9.5ms | 2.3ms                | 7.4ms          | 0           |
| 50     | 2/s each         | 2.0ms                 | 5.7ms | 8.8ms | 2.7ms                | 8.6ms          | 0           |

- **It barely grows with the room.** Going from 2 to 50 people adds about a millisecond to the median.
- **No op was lost** in any run: all 54,000 deliveries expected arrived.
- **Viewports moving made no real difference.** That looked wrong at first, so it was checked by counting:
  at 50 people, 4,450 viewport updates went in and
  218,050 came out, exactly 49 each, with no errors, and the median was
  still 1.9ms.
- **Live updates and saves are different speeds.** About 2ms to relay against about 70ms to save, so the
  order the viewer does things in hardly shows.

**How far to trust this:** one machine, so a shared clock but no network, and a real connection adds its own
delay. Everyone's in one Node process, so at 50 people some of the time is that process keeping up, which
makes these worse rather than better than the hub alone.

## What keeping the history costs

Average sizes from Postgres, across about 600,000 entries:

| Thing                            | Size                        |                                              |
| -------------------------------- | --------------------------- | -------------------------------------------- |
| An annotation, live              | 1,325 bytes                 | A 120-point freehand line                    |
| An entry for an edit             | 150 bytes                   | Only the columns that changed                |
| An entry for a create            | 98 bytes                    | Nothing but which row                        |
| An entry for a delete            | 1,630 bytes                 | The whole row, so it can come back           |
| A snapshot of 20,000 annotations | 820KB stored, 2.2MB of JSON | What can change, against 25MB for whole rows |

So a thousand edits cost about 150KB, and a thousand deletes about the same as the rows did. Nothing's purged
yet, so it only grows, and indexes add about 10% on top.

### Rolling back

A collection of 20,000 annotations, working out a rollback to a point 140,000 entries ago, with a snapshot 20,000 entries after that point. Median of 5:

| Worked out from  | Entries undone | Median |
| ---------------- | -------------- | ------ |
| What's there now | 140,000        | 953ms  |
| A snapshot       | 20,000         | 331ms  |

Actually doing one, 5 runs of each, from [time_rollback.py](../scripts/time_rollback.py):

| Rows changed | Change undone   | Median  | Fastest | Slowest |
| ------------ | --------------- | ------- | ------- | ------- |
| 1            | Recolour undone | 301ms   | 275ms   | 486ms   |
| 1            | Delete undone   | 329ms   | 241ms   | 453ms   |
| 1,000        | Recolour undone | 575ms   | 436ms   | 772ms   |
| 1,000        | Delete undone   | 564ms   | 528ms   | 820ms   |
| 20,000       | Recolour undone | 1,591ms | 1,460ms | 3,032ms |
| 20,000       | Delete undone   | 7,215ms | 6,788ms | 7,865ms |

- **Most of a small rollback is working it out**, which reads the whole collection however little changed. It's
  about 300ms for one row in 20,000.
- **Bringing back 20,000 deleted rows is the slow one**, about 7 seconds, since the whole rows go back in.
- **An earlier result was noise.** A single run had undoing 1,000 recolours slower than 20,000. Over 5 runs it's
  575ms, as expected. It's why these are repeated.

**How far to trust this:** one collection, and Postgres wasn't tuned or vacuumed between runs. The rollbacks leave
dead rows behind, so times could drift over a much longer run.

## Canvas against WebGL

Saved annotations drawn by OpenLayers' WebGL layer against its canvas layer, with `?renderer=canvas` and
[map_bench.js](../scripts/map_bench.js), which drives pans and zooms and times every frame. 25,000 annotations, on this
laptop's integrated graphics, in a 762x726 window. Each ran 3 times, the first as a warm-up,
so each cell is the 2 runs after that (fps) or their mean (frame times).

| Step                   | WebGL fps     | Canvas fps  | WebGL median frame | Canvas median frame |
| ---------------------- | ------------- | ----------- | ------------------ | ------------------- |
| Idle                   | 60 and 60     | 0.8 and 0.6 | 17ms               | 2,983ms             |
| Pan                    | 6.8 and 10    | 0.7 and 0.5 | 83ms               | 1,975ms             |
| Zoom in                | 12.9 and 7.1  | 0.3 and 0.9 | 50ms               | 2,183ms             |
| Pan zoomed in          | 15.1 and 15.1 | 0.7 and 0.9 | 58ms               | 1,833ms             |
| Zoom out               | 6.7 and 10.9  | 0.7 and 0.8 | 108ms              | 1,991ms             |
| Pan back out           | 14.3 and 0.7  | 0.5 and 0.6 | 1,016ms            | 2,474ms             |
| A redraw once it stops | -             | -           | 529ms              | 874ms               |

- **WebGL is about 15 times quicker while moving**, averaging 10fps to canvas's 0.7fps. Neither is smooth here, but WebGL
  can be used and canvas can't.
- **Sitting still is the clearest difference.** WebGL holds 60fps doing nothing, and canvas stays around 1fps.
- **The redraw once the view stops is much closer**, since WebGL rebuilds its buffers then. That's the hitch at the end of every gesture.

**How far to trust this:** one size, 2 counted runs each, and they vary a lot, with single WebGL runs anywhere from 1 to 15fps on the same
step, so the gap is the finding rather than the exact numbers. The canvas layer redraws while moving so it does the same work as WebGL.
By default it waits until the view stops, which would look far quicker without drawing anything new. Arrowheads are on canvas both ways.
This is a laptop's integrated graphics, and [rendering.md](rendering.md)'s numbers are from a desktop graphics card, so don't compare the two.

**A mistake worth keeping.** The first runs came back identical at 60fps, because the annotation layer is off unless the Annotations tool
is open, so they only timed the slide. A redraw of 0.4ms against an earlier 64ms gave it away, and those runs were thrown out. `map_bench.js`
now says which layers are drawing, and warns if the annotations aren't.

## Our own WebGL against OpenLayers

Saved annotations drawn by OpenLayers' WebGL layer (with its canvas arrowhead layer, as
the viewer had it, now `?renderer=webgl`) against our own WebGL layer, now the default - see
[rendering.md](rendering.md#our-own-webgl-layer---2026-12-09) for how it works and the
check that it draws the same thing. Measured 9 December 2026 on the same laptop as above
(Intel integrated graphics, Direct3D 11), with
[map_bench_headless.mjs](../scripts/map_bench_headless.mjs): headless Chrome 158 on the
GPU, a 1582x804 map at device pixel ratio 1, slide 003. The counts are set in the page
from alice's 20,000 saved annotations - copied and shifted for 25k and 50k - so every
renderer draws the same shapes. A fresh page per count and renderer, 3 runs, the first a
warm-up: each cell is the median of the other 2. Data in
[evaluation-data/rendering-custom.json](evaluation-data/rendering-custom.json).

| Annotations | Step                   | OpenLayers fps | Ours fps | OpenLayers worst frame | Ours worst frame | OpenLayers long tasks | Ours long tasks |
| ----------- | ---------------------- | -------------- | -------- | ---------------------- | ---------------- | --------------------- | --------------- |
| 10,000      | Pan                    | 20.4           | 60       | 67ms                   | 17ms             | 63ms                  | 0               |
| 10,000      | Zoom in                | 14.7           | 59.5     | 383ms                  | 17ms             | 852ms                 | 0               |
| 10,000      | Pan zoomed in          | 24.8           | 60       | 84ms                   | 17ms             | 156ms                 | 0               |
| 10,000      | Zoom out               | 14             | 60       | 500ms                  | 18ms             | 1,118ms               | 0               |
| 10,000      | Pan back out           | 20.9           | 60       | 100ms                  | 18ms             | 155ms                 | 0               |
| 10,000      | A redraw once it stops | 87ms           | 2.5ms    | 122ms                  | 5.6ms            | -                     | -               |
| 25,000      | Pan                    | 5.8            | 55.3     | 500ms                  | 18ms             | 670ms                 | 0               |
| 25,000      | Zoom in                | 5.5            | 53.9     | 666ms                  | 18ms             | 1,540ms               | 0               |
| 25,000      | Pan zoomed in          | 7.7            | 60       | 200ms                  | 18ms             | 666ms                 | 0               |
| 25,000      | Zoom out               | 3.3            | 60       | 1,433ms                | 17ms             | 1,850ms               | 0               |
| 25,000      | Pan back out           | 5.1            | 60       | 467ms                  | 17ms             | 1,031ms               | 0               |
| 25,000      | A redraw once it stops | 250ms          | 2.0ms    | 435ms                  | 4.9ms            | -                     | -               |
| 50,000      | Pan                    | 3.0            | 43.7     | 583ms                  | 50ms             | 1,823ms               | 0               |
| 50,000      | Zoom in                | 4.1            | 32.8     | 583ms                  | 34ms             | 659ms                 | 0               |
| 50,000      | Pan zoomed in          | 3.7            | 44.9     | 917ms                  | 50ms             | 1,183ms               | 0               |
| 50,000      | Zoom out               | 2.8            | 41.9     | 750ms                  | 34ms             | 2,483ms               | 0               |
| 50,000      | Pan back out           | 3.1            | 52.5     | 600ms                  | 18ms             | 1,969ms               | 0               |
| 50,000      | A redraw once it stops | 381ms          | 5.9ms    | 648ms                  | 11ms             | -                     | -               |

- **Ours is 60fps to 25k and still usable at 50k**, where OpenLayers' layer is 3-8fps from
  25k up. At 50k ours is 33-53fps with no long tasks, so what's left is the GPU drawing,
  not the main thread.
- **The redraw once the view stops drops from hundreds of milliseconds to a few.** That
  was OpenLayers rebuilding its buffers; ours never rebuilds them for a change of view.
- **No long tasks at all with ours**, so the page answers input the whole time.
- **Most of what was left at 20k was the canvas arrowheads.** A first version of ours
  still had OpenLayers' canvas arrowhead layer on top. Switching that layer off
  (`--hide arrowheads`) took panning at 20k from 11fps to 59fps and the redraw once it
  stops from 134ms to 2.2ms, one run each. Ours now draws the heads itself, so there's no
  such layer.

**How far to trust this:** one machine, integrated graphics, 2 counted runs each. Headless
Chrome draws on the real GPU (it reports the same Intel adapter) but isn't composited to a
screen, so absolute numbers will differ from a visible window - the gap between the two
layers is the finding. Idle at 10k came out at 30fps for OpenLayers' layer, which is still
taking the copied shapes in when timing starts; the other steps are after that. Copies
shifted a few hundred pixels overlap the originals more than real annotations would, which
if anything costs ours more (fill area) than OpenLayers'.

## Other hardware

The numbers above are one laptop. Two tiers bracket other machines without having them,
both from [map_bench_headless.mjs](../scripts/map_bench_headless.mjs) on the same laptop,
same map size and data, same 2 counted runs after a warm-up:

- **Slow CPU** (`--cpu 4`) - Chrome's own CPU throttling, 4x slower, the setting
  Lighthouse uses for a mid-range phone. It slows the main thread only; the GPU runs at
  full speed. Stands in for an older or low-power laptop.
- **No usable GPU** (`--gpu software`) - SwiftShader, Chrome's software WebGL, which is
  what a machine gets when the GPU is missing or blocked: a VM, remote desktop, a
  blocklisted driver. The floor.

Chrome can't slow a GPU down, so a weaker graphics card than this laptop's sits somewhere
between the full-speed numbers above and the software floor, and isn't measured.

Each tier also ran with the annotations layer hidden (`--hide annotations`), so what the
rest of the map costs on its own is known. Data in
[evaluation-data](evaluation-data): `rendering-cpu4.json`, `rendering-software.json` and
the two `-no-annotations` files.

### Slow CPU

| Annotations | OpenLayers pan | Ours pan | OpenLayers zoom out | Ours zoom out | OpenLayers settle | Ours settle | OpenLayers long tasks (pan) | Ours long tasks (pan) |
| ----------- | -------------- | -------- | ------------------- | ------------- | ----------------- | ----------- | --------------------------- | --------------------- |
| None        | -              | 44.3     | -                   | 46.4          | -                 | 2.1ms       | -                           | 52ms                  |
| 10,000      | 6.8            | 21.3     | 4.0                 | 26.4          | 448ms             | 15ms        | 2,376ms                     | 520ms                 |
| 25,000      | 8.8            | 27.8     | 2.3                 | 27.6          | 1,210ms           | 11ms        | 3,378ms                     | 629ms                 |
| 50,000      | 0.7            | 16.1     | 0.8                 | 9.7           | 1,476ms           | 12ms        | 8,577ms                     | 941ms                 |

- **Ours stays usable at 25k on a slow CPU, OpenLayers' doesn't.** Ours pans at 21-28fps
  to 25k and 16fps at 50k; OpenLayers' layer is under 10fps from 10k and under 1fps at 50k,
  with up to 8.6 seconds of long tasks - the page not answering - in one 3-second pan.
- **The settle stays small.** Ours rises from 2ms to 11-15ms with the CPU 4x slower;
  OpenLayers' rises from 87-381ms to 0.4-1.5 seconds.
- **Ours cost main-thread time on a slow CPU; vertex array objects cut some of it.** The map
  with no annotations panned at 44fps in this run; with ours drawing 10k it was 21fps. A CPU
  profile (`--profile`) put about 14% of the main thread in WebGL setup calls - every
  chunk's attributes and uniforms set again on every draw, about 35 calls a draw. Each chunk
  now keeps its layout in a vertex array object and the view's uniforms go once per pass, so
  a draw is about 3 calls. The pixel compare is unchanged.

  Measured before and after in one sitting per block, 4 counted runs each. 10k had its own
  sitting, with a run with the annotations hidden alongside:

| Annotations | Step          | None (fps) | Before (fps) | After (fps) | Long tasks before | Long tasks after |
| ----------- | ------------- | ---------- | ------------ | ----------- | ----------------- | ---------------- |
| 10,000      | Pan           | 57.8       | 52.6         | 56.9        | 199ms             | 0ms              |
| 10,000      | Pan zoomed in | 57.0       | 49.8         | 55.6        | 143ms             | 53ms             |
| 10,000      | Zoom in       | 37.5       | 37.4         | 39.4        | 286ms             | 116ms            |
| 10,000      | Settle        | 1.9ms      | 6.2ms        | 3.2ms       | -                 | -                |

  At 10k, ours now pans within 2% of the map with no annotations at all, and the long
  tasks while panning are gone.

| Annotations | Step         | Before (fps) | After (fps) | Long tasks before | Long tasks after |
| ----------- | ------------ | ------------ | ----------- | ----------------- | ---------------- |
| 25,000      | Pan          | 53.4         | 55.8        | 96ms              | 52ms             |
| 25,000      | Zoom in      | 26.1         | 27.4        | 605ms             | 394ms            |
| 25,000      | Zoom out     | 38.0         | 32.7        | 502ms             | 429ms            |
| 50,000      | Pan          | 42.3         | 50.8        | 187ms             | 0ms              |
| 50,000      | Zoom out     | 23.8         | 32.9        | 701ms             | 549ms            |
| 50,000      | Pan back out | 38.4         | 51.4        | 240ms             | 0ms              |

  A modest gain, biggest at 50k, and long tasks down nearly everywhere. Zoom out at 25k is
  the one step that came out lower, by less than runs vary.

- **Compare runs from one sitting only.** A first after-run, against the table above, seemed
  to show panning at 10k going from 21 to 53fps and zooming at 25k getting slower. Both were
  the laptop: the same old code panned at 53fps at 25k later the same day. `--cpu 4` slows
  the CPU relative to how fast it is right then - power, heat and whatever else is running
  all move it. The tables in this section are each from one sitting; numbers from different
  ones aren't comparable. Data: `rendering-cpu4-vao-before.json` and
  `rendering-cpu4-vao-after.json` for 25k and 50k, `rendering-cpu4-vao-10k-*.json` for 10k.
- OpenLayers' layer did better at 25k (8.8fps) than at 10k (6.8fps) panning. With 2 runs
  each that's within how much runs vary; the zoom and settle columns go the expected way.

### No usable GPU

| Annotations | OpenLayers pan | Ours pan | OpenLayers settle | Ours settle |
| ----------- | -------------- | -------- | ----------------- | ----------- |
| None        | -              | 9.4      | -                 | 2.1ms       |
| 10,000      | 0.4            | 1.0      | 809ms             | 5.4ms       |

- **Without a GPU the viewer isn't usable, whatever draws the annotations.** The map with
  none at all manages 3-9fps across the steps - the slide's tiles go through WebGL too.
  Annotations take it to about 1fps with ours and under half that with OpenLayers'.
- **25,000 wasn't run to the end.** An earlier attempt crashed the tab with OpenLayers'
  layer at 25k, and the 10k result already shows the floor. The runner now notes a crash
  as a result and carries on.
- The viewer could say so: a browser reporting SwiftShader as its WebGL renderer could be
  told the slide will be slow. Not built.

## Hand tracking

Drawing on a projected slide with a pinch, seen by a webcam, against a mouse. How it
works and how to run it are in [hand-tracking.md](hand-tracking.md#measuring-it).

**Not run yet.** It needs a person at a projected wall, so this is the next session's
job, and nothing below is a result. Each run is one file in
[evaluation-data](evaluation-data) (`hand-accuracy-hand-*.json`, `hand-accuracy-mouse-*.json`),
and `node scripts/eval_hand.mjs` prints the table and the verdict to paste here.

The bar for carrying on, from the brief:

| Measure                                      | Bar                  | Result  |
| -------------------------------------------- | -------------------- | ------- |
| Median error on the wall, 20 targets         | Under 15mm           | Not run |
| Pinches firing on their own in a minute      | None                 | Not run |
| Rectangle time, hand against mouse           | No more than 2x      | Not run |

Conditions to record with each run: room light, projector (make and brightness), camera
(make, where it sits), camera to wall and person to wall distances, and the measured
width of the projected window, which turns pixels into millimetres.

What's been checked without a person is in
[hand-tracking.md](hand-tracking.md#what-the-numbers-showed): the harness's arithmetic
against a scripted run, 22ms a detection on this laptop's GPU, and the smoothing
defaults from a sweep on synthetic data.

## Running these again

Point them at a throwaway database, since they leave sessions and collections behind. They need Keycloak, the tiler,
annotation-store and realtime-hub running.

```bash
python scripts/eval_conflicts.py --store http://localhost:5253 --hub http://localhost:5181/hubs/slides --out conflicts.json
```

```bash
node scripts/eval_text_merge.mjs --json text.json
```

```bash
python scripts/eval_latency.py --store http://localhost:5253 --hub http://localhost:5181/hubs/slides --out latency.json
```

```bash
python scripts/time_rollback.py --store http://localhost:5253 --rows 20000 --sizes 1 1000 20000 --repeats 5 --json rollback.json
```

The two renderer comparisons need the viewer's dev server (`npm run dev:http`) with alice's annotations on slide 003.
They write nothing to the database:

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --counts 10000 25000 50000 --renderers webgl custom --out rendering-custom.json
```

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --compare compare.png --out rendering-compare.json
```

For the hardware tiers, the same with `--cpu 4` or `--gpu software`, and `--hide annotations` for the map on its
own:

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --cpu 4 --counts 10000 25000 50000 --renderers webgl default --out rendering-cpu4.json
```

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --gpu software --counts 10000 --renderers webgl default --runs 2 --out rendering-software.json
```

The conflict grid takes over an hour, the renderer benchmark about 25 minutes a tier (longer on software), and the rest
a few minutes each. The simulated people are the Keycloak test users
`sim1` and up, made the first time they're needed, and `scripts/teardown_users.py` removes them.

The hand tracking harness runs in the viewer (Measure accuracy on the hand tracking card), once with the hand and once
with the mouse. Save both files into `docs/evaluation-data/`, then:

```bash
node scripts/eval_hand.mjs
```

Still not measured: real people. Everything here is simulated, so a session with real users, if [ethics](ethics.md) allow it, is what
would say how often this happens in practice.
