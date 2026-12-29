# Evaluation

Measurements of the version control and collaboration work, for the write-up. Every
table here comes from the result files in [evaluation-data](evaluation-data), except the
[history sizes](#what-keeping-the-history-costs), which were read from Postgres and have no
file. How to run them again is at the end.

Measured on 5 November 2026 on a Lenovo laptop (Intel Core Ultra 7 155H, 31GB, Intel
integrated graphics) with everything local: annotation-store and realtime-hub as Release
builds in Production mode (which now need a guest key and client secrets set, or
`AllowDevSecrets=true`), Postgres 17 in Docker, and a database made for this and
nothing else. Sign-in was real Keycloak. **There's no real network in any of this**, so
times are what the software adds, and a real connection adds to them. What a real
connection adds is in [Hosted on Azure](#hosted-on-azure): the same scripts against the
deployed site, from the same laptop over home broadband.

## What it shows

1. **Last change wins silently loses a lot once people overlap.** Up to 73% of saves
   replaced someone else's change with nobody told. First change wins lost none across
   2,525 changes, at the cost of stopping people to choose, up to about 10 times per person
   per minute under this load. Changes collide about as often either way, so what a policy
   decides is what happens then. Neither is simply better - it's a trade between losing
   work and interrupting people, which is the case for picking per session.
2. **How fast people see changes matters as much as who's in the room.** Going from 0.5
   to 5 seconds' notice more than doubled collisions at 6 and 12 people, and more than
   that at 2. So keeping live updates quick reduces conflicts under either policy.
3. **Merging is what makes text safe.** With Yjs every letter survived and over 99.5% of
   words stayed in one piece, against 8-56% of words kept if each save replaced the box.
   The merge isn't all of it, though. [In the viewer](#in-the-viewer) two people typing at
   once got the right text only 28 times in 80, because of how the box was updated round
   the merge. With that fixed it's 80 in 80.
4. **Live updates are far quicker than people notice.** A median of 1-3ms to reach
   everyone, up to 50 people, with no ops lost. The hub isn't what limits collaboration
   at this size.
5. **Keeping the history is cheap, except for deletes.** An edit costs about 150 bytes,
   against 1,325 for the row, so edits can be kept for good. A delete keeps the whole row.
6. **Snapshots help modestly on time and a lot on size.** About three times quicker to
   work out a rollback at this size, at 820KB against 25MB for whole rows.
7. **WebGL is what makes the map usable at this load.** About 15 times quicker than canvas
   while moving at 25,000 annotations, though neither is smooth on integrated graphics.
8. **Hosted, the network is most of the wait, and the findings above hold.** On Azure a
   change reaches everyone in about 27ms, of which 24ms is the network, and a save takes
   about 130ms against 70ms locally. Collision rates came out the same as locally, to
   within how much runs vary. Two things are new. The first visit after a quiet spell
   waits tens of seconds, since the store and tiler scale to zero. And the small database
   is the limit for big rollbacks: undoing a delete of 20,000 rows takes 78 seconds, where
   locally it took 7. At first 10,000 failed on the store's 30-second database timeout;
   with a longer limit both sizes go through, and with the store at 1Gi rather than
   512MiB it stays up afterwards.
9. **History can stand in for a copy.** Sending someone a whole collection as a point in its
   history takes 75ms and 1KB at 27,000 annotations, against 1.5 seconds and 68MB for a
   copy. 84 were sent while up to 25 people were editing, and every one was a single
   moment that never changed afterwards.

## Two people changing the same thing

Simulated people recolour the same 3 annotations, each about every 4 seconds, for 60 seconds,
from a copy of its colour that only catches up with other people's changes after the notice
delay. Each combination ran 3 times with different seeds, 54 runs in all. Turned down under
first change wins, they put theirs over it half the time. From
[eval_conflicts.py](../scripts/eval_conflicts.py) and
[simulate_conflicts.py](../scripts/simulate_conflicts.py).

| Policy            | People | Notice | Changes | Collided          | Silently lost | Turned down | Asked per person per minute | Median save |
| ----------------- | ------ | ------ | ------- | ----------------- | ------------- | ----------- | --------------------------- | ----------- |
| First change wins | 2      | 0.5s   | 80      | 2 (2.4% ± 2.1)    | 0             | 2           | 0.33                        | 72ms        |
| First change wins | 2      | 2s     | 82      | 12 (14.6% ± 3.4)  | 0             | 12          | 2.00                        | 71ms        |
| First change wins | 2      | 5s     | 84      | 23 (27.4% ± 2.0)  | 0             | 23          | 3.83                        | 69ms        |
| First change wins | 6      | 0.5s   | 256     | 50 (19.5% ± 0.9)  | 0             | 50          | 2.78                        | 74ms        |
| First change wins | 6      | 2s     | 256     | 112 (43.8% ± 2.2) | 0             | 112         | 6.22                        | 64ms        |
| First change wins | 6      | 5s     | 253     | 159 (62.9% ± 3.0) | 0             | 159         | 8.83                        | 28ms        |
| First change wins | 12     | 0.5s   | 506     | 154 (30.4% ± 1.5) | 0             | 154         | 4.28                        | 68ms        |
| First change wins | 12     | 2s     | 507     | 306 (60.3% ± 3.8) | 0             | 308         | 8.56                        | 45ms        |
| First change wins | 12     | 5s     | 501     | 369 (73.6% ± 1.5) | 0             | 370         | 10.28                       | 32ms        |
| Last change wins  | 2      | 0.5s   | 81      | 4 (5.2% ± 6.1)    | 4             | 0           | 0.00                        | 74ms        |
| Last change wins  | 2      | 2s     | 81      | 11 (13.4% ± 7.2)  | 11            | 0           | 0.00                        | 72ms        |
| Last change wins  | 2      | 5s     | 83      | 23 (27.8% ± 8.0)  | 23            | 0           | 0.00                        | 73ms        |
| Last change wins  | 6      | 0.5s   | 252     | 44 (17.4% ± 3.4)  | 44            | 0           | 0.00                        | 70ms        |
| Last change wins  | 6      | 2s     | 251     | 128 (51.0% ± 0.4) | 128           | 0           | 0.00                        | 70ms        |
| Last change wins  | 6      | 5s     | 251     | 166 (66.1% ± 0.8) | 166           | 0           | 0.00                        | 70ms        |
| Last change wins  | 12     | 0.5s   | 503     | 167 (33.2% ± 2.0) | 167           | 0           | 0.00                        | 79ms        |
| Last change wins  | 12     | 2s     | 500     | 337 (67.4% ± 4.3) | 337           | 0           | 0.00                        | 78ms        |
| Last change wins  | 12     | 5s     | 503     | 367 (73.0% ± 4.9) | 367           | 0           | 0.00                        | 72ms        |

The ± is the standard deviation between the 3 runs.

- **Collided** means a change would have replaced one the person hadn't seen. Under last
  change wins, every one of those is a silent loss, so those two columns match.
- **It's out of first tries**, so the two policies can be compared. Someone turned down who puts
  theirs over it saves a second time, which almost never collides. Until 28 December 2026 those
  counted as changes too, which made first change wins look like it collided less: 53.5% rather
  than 73.6% at the most. The runs are the same ones, added up again (`--again`).
- **The policy doesn't change how often people collide.** The two are within a few points of each
  other at 5 seconds' notice, and about as far apart as runs vary elsewhere.
- **Nothing was lost silently under first change wins.** Of 1,190 turned down, 595 kept the
  other person's and 589 put theirs over it, knowing it was there. The other 6 are 3 changes
  turned down twice, by someone else getting in first while they put theirs over it.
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

### In the viewer

The same thing for real: two people signed in on two browsers, in one session, typing a
sentence each into the same annotation's notes. A try is right when both sentences and what
was there already are whole, and both screens say the same. 20 tries of each, on 27 December
2026, from [eval_typing.mjs](../scripts/eval_typing.mjs).

| Typing | Right before | Right now |
| ------ | ------------ | --------- |
| One at a time | 20 of 20 | 20 of 20 |
| At once, 30ms a key | 19 of 20 | 20 of 20 |
| At once, 60 and 90ms a key | 4 of 20 | 20 of 20 |
| At once, 150 and 200ms a key | 5 of 20 | 20 of 20 |
| At once, in the same place | 0 of 20 | 20 of 20 |

- **The merge was right and the text was still wrong.** Someone else's letter went into the
  shared text as it arrived, but into the box on the next render. A key pressed in between was
  compared with text the box didn't have yet, so their letters were taken out as if they'd
  been deleted, and the cursor jumped.
- **Every wrong try lost letters**, from 1 to 5 of the 62, and some had one sentence in the
  middle of the other. Both screens always agreed, so nobody could tell from theirs.
- **Now a letter goes in the box as it arrives**, so there's no in between - `showInBox` in
  [sharedFields.ts](../image-viewer/src/components/realtime/sharedFields.ts).

**How far to trust this:** both browsers and every service were on one desktop (AMD Ryzen,
not the laptop above), on the viewer's dev server, so there's no real network. Keys are
evenly spaced, and it's two people rather than a full session. 80 out of 80 means it's rare
if it still happens, not that it can't.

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

## Sending a whole collection

Someone can be sent a whole collection in a message. It was a copy of every row, and it's now
[a point in the collection's history](breakdown/version-control.md#sending-a-version). Both
were run on the same services on 29 December 2026, with
[eval_send_collection.py](../scripts/eval_send_collection.py). Median of 5, with 40-point lines
and 3 counts of 2,000 dots:

| Annotations | Sent as    | Send    | Open  | Add to theirs | Sending moves | All three move |
| ----------- | ---------- | ------- | ----- | ------------- | ------------- | -------------- |
| 1,000       | A copy     | 86ms    | 24ms  | 341ms         | 2.9MB         | 8.6MB          |
| 1,000       | A point    | 25ms    | 44ms  | 275ms         | 1KB           | 1.4MB          |
| 10,000      | A copy     | 553ms   | 168ms | 1,337ms       | 24.4MB        | 73.4MB         |
| 10,000      | A point    | 37ms    | 215ms | 1,024ms       | 1KB           | 12.2MB         |
| 27,000      | A copy     | 1,525ms | 528ms | 3,722ms       | 67.9MB        | 203.8MB        |
| 27,000      | A point    | 75ms    | 575ms | 2,750ms       | 1KB           | 33.9MB         |

And sending it over and over while people edit it, each about twice a second for 30 seconds.
Every edit changes two annotations at once, so a version with only one of them changed would be
two moments mixed together:

| People editing | Sent as | Edits | Median edit | 95%  | Sent | Two moments in one | Changed afterwards |
| -------------- | ------- | ----- | ----------- | ---- | ---- | ------------------ | ------------------ |
| 6              | Nothing | 330   | 20ms        | 55ms | 0    | -                  | -                  |
| 6              | A copy  | 342   | 15ms        | 25ms | 15   | 0                  | 0                  |
| 6              | A point | 342   | 15ms        | 28ms | 41   | 0                  | 0                  |
| 25             | Nothing | 1,475 | 15ms        | 18ms | 0    | -                  | -                  |
| 25             | A copy  | 1,450 | 21ms        | 37ms | 15   | 0                  | 0                  |
| 25             | A point | 1,427 | 23ms        | 46ms | 43   | 0                  | 0                  |

- **Sending hardly depends on the size any more**, as nothing's read out of the store. 20 times
  quicker at 27,000, and 1KB rather than 68MB.
- **Opening is a little slower**, 575ms against 528ms, since it's worked out from the history
  rather than read back. Nothing is saved there: whoever opens it needs the rows.
- **Adding is about a quarter quicker**, as the rows never leave the store.
- **messaging hardly notices.** Its memory peaked at 144MB over three sends of 27,000, against
  523MB for copies. annotation-store's peaked at 583MB against 773MB, nearly all of it adding.
- **People editing don't notice either.** With 25 of them the median went from 15ms to 23ms while
  it was being sent and opened non-stop, about the same as with copies.
- **It can have to wait if nobody ever stops.** Sending needs a moment with no save part way
  through. With 25 people saving with no pause at all, about 600 saves a second, only 2 got
  through in 20 seconds, and the longest wait was 10. People don't work like that, but it's
  where this gives out.
- **An earlier result was wrong.** The first runs had edits slowing to 136ms while it was sent.
  It was the script: the simulated people shared a process with the part reading whole
  collections back. They've one of their own now.

**How far to trust this:** one laptop with no network, so the data it doesn't send isn't in the
times. The sizes are before the store's gzip, which would shrink what's opened. The versions
were opened soon after they were sent. An older one has more to undo, up to the next snapshot,
which is what [rolling back](#rolling-back) measures. The memory and non-stop runs were separate
ones and aren't in the data file.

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
warm-up: each cell is the lower of the other 2. Data in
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
  25k up. At 50k ours is 33-53fps with no long tasks in its better run, so what's left is the GPU drawing,
  not the main thread.
- **The redraw once the view stops drops from hundreds of milliseconds to a few.** That
  was OpenLayers rebuilding its buffers; ours never rebuilds them for a change of view.
- **No long tasks with ours in at least one of the two runs**, at every size, so the page can answer input
  the whole time. The other run's weren't kept.
- **Most of what was left at 20k was the canvas arrowheads.** A first version of ours
  still had OpenLayers' canvas arrowhead layer on top. Switching that layer off
  (`--hide arrowheads`) took panning at 20k from 11fps to 59fps and the redraw once it
  stops from 134ms to 2.2ms, one run each. Ours now draws the heads itself, so there's no
  such layer.

**How far to trust this:** one machine, integrated graphics, 2 counted runs each, and the cells are the
lower of the two rather than their middle, which was a mistake in the script (fixed 28 December 2026, not
run again). So frame rates here are if anything a little low, and worst frames and long tasks are each
renderer's better run. It was the same for both. Headless
Chrome draws on the real GPU (it reports the same Intel adapter) but isn't composited to a
screen, so absolute numbers will differ from a visible window - the gap between the two
layers is the finding. Idle at 10k came out at 30fps for OpenLayers' layer, which is still
taking the copied shapes in when timing starts; the other steps are after that. Copies
shifted a few hundred pixels overlap the originals more than real annotations would, which
if anything costs ours more (fill area) than OpenLayers'.

## Other hardware

The numbers above are one laptop. Two tiers bracket other machines without having them,
both from [map_bench_headless.mjs](../scripts/map_bench_headless.mjs) on the same laptop,
same map size and data, same 2 counted runs after a warm-up. The tables here with 4 runs
took the lower of the middle two as well, as above:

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

## Hosted on Azure

The same scripts against the deployed site ([infra](../infra/README.md)), run on 17 December
2026 from the same laptop over home broadband to UK South. Everything at the sizes Terraform
gives it: annotation-store and realtime-hub with a quarter of a CPU and 0.5GB each, one copy
of each, Postgres on a B1ms (one burstable core, 2GB) with 5 connections per service, Keycloak
on half a CPU. annotation-store, messaging and the tiler scale to zero when nobody's using them. The
simulated people were Keycloak users made for this and removed after, and nobody else was
using the site. Data in [evaluation-data](evaluation-data), the `hosted-*.json` files.

### The network on its own

50 requests to the hub's `/health` over one kept-alive connection, so it's the round trip and
almost nothing else, in `hosted-network.json`:

| | Median | Fastest | 95% |
| --- | --- | --- | --- |
| A request and its answer | 24.0ms | 22.7ms | 27.1ms |

A new connection costs more before the first request: 136ms to finish TLS. Browsers keep
connections open, so that's paid once per service.

### How long a change takes to reach everyone

| People | Viewports moving | Median to each person | 95% | 99% | Median to whole room | 95% whole room | Ops missing |
| ------ | ---------------- | --------------------- | ------ | ------- | -------------------- | -------------- | ----------- |
| 2 | None | 25.8ms | 35.6ms | 49.9ms | 25.8ms | 35.6ms | 0 |
| 6 | None | 27.5ms | 46.2ms | 70.9ms | 28.5ms | 47.1ms | 0 |
| 12 | None | 26.8ms | 35.5ms | 41.0ms | 27.6ms | 36.6ms | 0 |
| 25 | None | 27.0ms | 37.9ms | 75.1ms | 28.3ms | 40.9ms | 0 |
| 50 | None | 28.6ms | 36.2ms | 41.9ms | 30.5ms | 37.6ms | 0 |
| 2 | 2/s each | 26.7ms | 36.8ms | 56.8ms | 26.7ms | 36.8ms | 0 |
| 6 | 2/s each | 25.7ms | 35.3ms | 67.9ms | 26.2ms | 37.9ms | 0 |
| 12 | 2/s each | 25.4ms | 32.0ms | 42.3ms | 26.0ms | 33.0ms | 0 |
| 25 | 2/s each | 26.4ms | 39.4ms | 66.8ms | 27.5ms | 42.3ms | 0 |
| 50 | 2/s each | 33.6ms | 99.5ms | 123.0ms | 46.1ms | 227.2ms | 0 |

- **The hub adds what it did locally, 2-4ms on top of the network.** The sender and everyone
  receiving are on this laptop, so an op goes to UK South and back - one round trip, 24ms -
  and the rest is the hub. Two people in different places would each have their own half.
- **No op was lost**, 54,000 deliveries again.
- **50 people with viewports moving is where the small hub shows.** The slowest 5% went from
  under 40ms to 100ms. 2,362 of 377,300 viewport updates (0.6%) weren't counted as arriving,
  where locally every one was. **That's probably the script, not the hub:** everyone sent at the
  same moment, 2,450 deliveries a burst, and it disconnected straight after the last one. It
  now spreads people out and waits before disconnecting, but hasn't been run hosted since. Azure's figures put the hub at 68 of its 250 millicores at most in
  any minute, so it wasn't flat out on average; a minute's average hides bursts, and this
  laptop's one Node process holding 50 TLS connections could be as much to blame. Ops,
  which are what change annotations, all arrived.

### Two people changing the same thing

The same grid as [above](#two-people-changing-the-same-thing), 54 runs, side by side with the
local numbers:

| Policy | People | Notice | Collided, local | Collided, hosted | Median save, local | Median save, hosted |
| --- | --- | --- | --- | --- | --- | --- |
| Last change wins | 2 | 0.5s | 5.2% | 2.5% | 74ms | 137ms |
| Last change wins | 2 | 2s | 13.4% | 13.7% | 72ms | 132ms |
| Last change wins | 2 | 5s | 27.8% | 20.6% | 73ms | 134ms |
| Last change wins | 6 | 0.5s | 17.4% | 19.2% | 70ms | 136ms |
| Last change wins | 6 | 2s | 51.0% | 48.8% | 70ms | 131ms |
| Last change wins | 6 | 5s | 66.1% | 65.6% | 70ms | 133ms |
| Last change wins | 12 | 0.5s | 33.2% | 36.7% | 79ms | 131ms |
| Last change wins | 12 | 2s | 67.4% | 72.1% | 78ms | 137ms |
| Last change wins | 12 | 5s | 73.0% | 77.1% | 72ms | 136ms |
| First change wins | 2 | 0.5s | 2.4% | 8.3% | 72ms | 135ms |
| First change wins | 2 | 2s | 14.6% | 18.5% | 71ms | 134ms |
| First change wins | 2 | 5s | 27.4% | 32.1% | 69ms | 127ms |
| First change wins | 6 | 0.5s | 19.5% | 18.1% | 74ms | 130ms |
| First change wins | 6 | 2s | 43.8% | 40.3% | 64ms | 122ms |
| First change wins | 6 | 5s | 62.9% | 64.6% | 28ms | 115ms |
| First change wins | 12 | 0.5s | 30.4% | 37.0% | 68ms | 124ms |
| First change wins | 12 | 2s | 60.3% | 61.2% | 45ms | 119ms |
| First change wins | 12 | 5s | 73.6% | 74.1% | 32ms | 123ms |

- **The finding is the same.** Last change wins silently lost up to 77% of saves; first
  change wins lost none across 2,548 changes, turning down 1,261 saves (597 put theirs over
  it, 638 kept the other person's, and the other 26 are 13 changes turned down twice).
- **Collisions are within noise of local**, with the ± between runs as wide as 12 points at
  2 people. The one consistent gap is 12 people at 0.5s, 4-7 points higher under both
  policies. That's where a save taking 60ms longer is the largest share of the notice
  delay, so it's the cell you'd expect to move.
- **A save takes about 130ms**, 24ms of it the network. The rest is the store and Postgres
  on a quarter of a CPU and a burstable core, about 35ms more than the laptop. Turned-down
  saves don't drop to 28ms here, since the round trip is a floor under every answer.
- **The history agrees again**, run by run, once it's counted the way it now works. Since
  these were first measured, making an invite and each person joining are kept in the
  history too, so every run has the saves, the 3 annotations, the invite and one entry per
  person, less anything turned down - in all 54.

### Loading a slide

What the viewer reads from annotation-store when it opens a slide, from
[time_api.py](../scripts/time_api.py), against the same kind of collection as
[timing.md](timing.md): 5,000 stress-test annotations and a 50,000-dot cell count, from
`seed_stress.py`. 2 warm-up calls, then 10 timed, in `hosted-reads.json`:

| Endpoint | Local ([timing.md](timing.md)) | Hosted | Hosted 95% | Answer, hosted |
| --- | --- | --- | --- | --- |
| Export, own collection | 232ms | 1,467ms | 1,937ms | 9.4MB |
| All annotations - the map's load | 220ms | 825ms | 1,408ms | 5.9MB |
| Biggest cell count, with its dots | 49ms | 466ms | 846ms | 2.9MB |
| Everything else, 33 calls | 4-18ms | 30-71ms, median 37ms | | under 100KB |

- **Small reads are the round trip plus a little.** About 37ms each, so the History tab and
  the Saved lists, which make several, are a few hundred milliseconds hosted.
- **Big answers are limited by the download.** The map's 5.9MB takes 0.8 seconds.
- **A browser gets these gzipped, and time_api.py doesn't ask for it.** Azure's ingress
  compresses when asked. The map's load, 10 timed each way: 1,007ms for 5.9MB plain against
  654ms for 2.3MB gzipped. So a person's viewer loads it in about two thirds of a second.
- Answers are smaller than in timing.md (5.9MB against 9.8MB for the map) because the store
  has rounded coordinates since, not because of anything hosted.

Tiles, from [time_tiles.py](../scripts/time_tiles.py): a screenful at full zoom - 40 tiles,
8 by 5, for a 1600x900 screen - six at a time over kept-alive connections, as a browser
fetches them. Each screen is on tissue nobody had loaded, found from the biggest tiles at
1/64 zoom, then loaded again. 5 screens on slide 003, in `hosted-tiles.json`:

| | Whole screen, median | Slowest screen | Tile median | Tile 95% |
| --- | --- | --- | --- | --- |
| First time | 567ms | 729ms | 32ms | 263ms |
| Again | 224ms | 236ms | 29ms | 40ms |

- **About half a second for a new screen, a quarter for one seen before**, at 766KB a screen.
- **Most tiles are quick either way**; the first time, a few take a quarter of a second,
  reading the slide off the Azure file share, and the screen waits for the slowest.
- **Blank glass is far cheaper.** A first attempt put the screens down the middle of the
  slide, which is empty: 26KB a screen. Hence finding the tissue first.

### Rolling back

[time_rollback.py](../scripts/time_rollback.py) at 20,000 rows, as locally, didn't finish on
the B1ms - see below - so these are a 5,000-row collection, 5 runs of each, in
`hosted-rollback.json`:

| Rows changed | Change undone | Median | Fastest | Slowest |
| --- | --- | --- | --- | --- |
| 1 | Recolour undone | 767ms | 578ms | 1,160ms |
| 1 | Delete undone | 612ms | 420ms | 649ms |
| 1,000 | Recolour undone | 802ms | 539ms | 918ms |
| 1,000 | Delete undone | 5,017ms | 3,409ms | 6,393ms |
| 5,000 | Recolour undone | 1,352ms | 1,164ms | 1,539ms |
| 5,000 | Delete undone | 16,527ms | 15,998ms | 17,168ms |

Working it out took 1,191ms from what's there now (35,000 entries) and 666ms from a snapshot
(5,000).

- **Undoing a delete is what doesn't scale here.** Putting 5,000 whole rows back took 16.5
  seconds, against 7.2 for 20,000 locally - about 3.3ms a row.
- **Past about 9,000 deleted rows, undoing it failed at first.** The restore is one
  statement under the store's 30-second database timeout, so at 3.3ms a row it ran out at
  about 9,000. Undoing deletes of 10,000 and 20,000 rows both came back as a 500 - the
  second about 40 seconds after the request. Nothing's half done, since the transaction
  rolls back, but the rows stay deleted and the person only sees an error. The viewer
  sends up to 20,000 rows in one go (`MAX_BULK_IDS`), so this can be reached from the app.
- **With a longer limit, both sizes go through.** Rollbacks now get 200 seconds a database
  command (`Rollback:CommandTimeoutSeconds`), under the ingress's 240. The first build
  only gave that to EF's commands; putting the rows back is a raw Npgsql insert, so 10,000
  still stopped at 32 seconds, now as a 503 saying nothing changed. With the raw insert
  and its history's `COPY` given the limit too, one run of each, in
  `hosted-rollback-big.json`:

  | Rows changed | Change undone | Time |
  | --- | --- | --- |
  | 10,000 | Recolour undone | 3,750ms |
  | 10,000 | Delete undone | 37,690ms |
  | 20,000 | Recolour undone | 6,587ms |
  | 20,000 | Delete undone | 78,056ms |

  About 3.8ms a row, in line with the 5,000-row run. Working out the rollback took 3.0
  seconds from what's there now (60,000 entries) and 2.5 from a snapshot.
- **20,000 rows back runs the store out of memory.** Its memory went from 204MiB to
  491MiB of its 512MiB over the 20,000-row restore and stayed there, and on the next
  rollback the container was killed (exit code 137) and started again - the script saw a
  503 after 569ms. Working one out holds what's there now and what it was, 20,000 rows
  each, and the restore's 20,000 rows go to Postgres as one parameter. So on this sizing
  the limit for undoing a delete is memory, somewhere between 10,000 and 20,000 rows,
  rather than time.
- **At 1Gi it holds.** With the store at 0.5 CPU and 1Gi in `infra/apps.tf` - about 3p
  more an hour while it's running, since it scales to zero - the same run did all 12, 3
  of each, with no restarts. Its memory peaked at 525MiB of 1,024MiB:

  | Rows changed | Change undone | Median | Fastest | Slowest |
  | --- | --- | --- | --- | --- |
  | 10,000 | Recolour undone | 2,573ms | 2,518ms | 2,861ms |
  | 10,000 | Delete undone | 42,712ms | 41,223ms | 49,324ms |
  | 20,000 | Recolour undone | 5,188ms | 4,747ms | 5,753ms |
  | 20,000 | Delete undone | 84,036ms | 71,418ms | 84,057ms |

  The extra CPU makes working it out and undoing recolours a fifth to a third quicker (1.9
  seconds from what's there now, 1.7 from a snapshot), but not putting deleted rows back,
  which is Postgres's work - 84 seconds for 20,000 is a little over a third of the
  ingress's 240.
- **The same restore was 5 times quicker earlier in the day.** In a run at 13:01 the
  history has 5,000 deleted rows put back in about 3 seconds; by the run above Postgres was
  using all its disk reads. These runs had added about 1.2GB of history to a server with
  2GB of memory, and Azure's figures put it at 100% of its disk IOPS from 13:00. Working
  out a rollback over 140,000 entries, 953ms locally, timed out at 30 seconds then. So on
  this tier a rollback's time depends on what else has filled the database, and the
  numbers above are from a server under that load.

Data on the first failures, with the times from the store's history and log, is in
`hosted-rollback-limits.json`.

### Starting from cold

annotation-store, messaging and the tiler scale to zero when nobody's used them for a few
minutes, and start again on the next request. The first request after that, twice each,
with `curl`, in `hosted-cold-starts.json`:

| Service | First request | Next |
| --- | --- | --- |
| annotation-store | 23.2s and 19.2s | 0.24s |
| tiler | 53.0s and 39.8s | 0.17s |
| messaging | 15.0s and 24.9s | 0.23s |

- **The first person in after a quiet spell waits for all of them.** The viewer asks the
  store and tiler at once, so it's the slowest, the tiler - most of a minute of an empty
  map and no slide list.
- Keycloak and realtime-hub keep one copy running (`min = 1` in `infra/apps.tf`), so
  signing in and live updates don't have this.
- Setting `min = 1` on the store and tiler would remove it, for what one copy of each costs
  running all the time.

## Running these again

Point them at a throwaway database, since they leave sessions and collections behind. They need Keycloak, the tiler,
annotation-store and realtime-hub running.

```bash
python scripts/eval_conflicts.py --store http://localhost:5253 --hub http://localhost:5181/hubs/slides --out conflicts.json
```

`--again conflicts.json` adds up runs that are already saved, without running anything.

```bash
node scripts/eval_text_merge.mjs --json text.json
```

Typing in the viewer needs everything from `python scripts/run_all.py` and `npm ci` in `playback/`. It uses playback's
two people, and clears what they've got on slide 003:

```bash
node scripts/eval_typing.mjs --json typing.json
```

```bash
python scripts/eval_latency.py --store http://localhost:5253 --hub http://localhost:5181/hubs/slides --out latency.json
```

```bash
python scripts/time_rollback.py --store http://localhost:5253 --rows 20000 --sizes 1 1000 20000 --repeats 5 --json rollback.json
```

This one needs messaging too:

```bash
python scripts/eval_send_collection.py --store http://localhost:5253 --messaging http://localhost:5261 --json send-collection.json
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

### Against the hosted site

The addresses come from `terraform -chdir=infra output service_urls` and `viewer_url`.
Hosted Keycloak only sends sign-in back to the viewer, so the scripts need `VIEWER_URL` set
to sign in. There's no alice, so make `sim0` with the password `password` in the admin
console first (`<keycloak>/auth/admin`, realm `diss`, Users) - with an email, first and last
name, or Keycloak stops sign-in to ask for them. The scripts make `sim1` and up with the admin password from `terraform -chdir=infra output -raw keycloak_admin_password`.
In PowerShell, with `$kc`, `$store`, `$hub` and `$tiler` set from those. The admin password goes in the
environment rather than on each command, where anything listing processes would show it:

```powershell
$env:KEYCLOAK_ADMIN_PASSWORD = terraform -chdir=infra output -raw keycloak_admin_password
$env:VIEWER_URL = terraform -chdir=infra output -raw viewer_url
python scripts/eval_latency.py --store $store --hub "$hub/hubs/slides" --keycloak "$kc/auth" --username sim0 --out hosted-latency.json
python scripts/eval_conflicts.py --store $store --hub "$hub/hubs/slides" --tiler $tiler --keycloak "$kc/auth" --username sim0 --out hosted-conflicts.json
python scripts/seed_stress.py --store $store --tiler $tiler --keycloak "$kc/auth" --username sim0 --annotations 5000
python scripts/time_api.py --store $store --keycloak "$kc/auth" --username sim0 --json hosted-reads.json
python scripts/time_tiles.py --tiler $tiler --skip 5 --json hosted-tiles.json
python scripts/time_rollback.py --store $store --keycloak "$kc/auth" --username sim0 --rows 5000 --sizes 1 1000 5000 --repeats 5 --wait 300 --json hosted-rollback.json
python scripts/time_rollback.py --store $store --keycloak "$kc/auth" --username sim0 --rows 20000 --rounds 2 --sizes 10000 20000 --repeats 3 --wait 300 --json hosted-rollback-big.json
```

Each run of `time_tiles.py` should `--skip` the screens earlier runs loaded, or the first
load isn't one. Deleting a collection keeps its history, so every rollback run leaves its
history in the database for good - these added about 1.2GB. Afterwards `teardown_users.py --sim-only --delete --delete-owned --yes`
with the same addresses takes the users and their sessions away. It only finds collections
on real slides, so the rollback collections, on made-up ones, are deleted by hand.

Still not measured: real people. Everything here is simulated, so a session with real users, if [ethics](ethics.md) allow it, is what
would say how often this happens in practice.
