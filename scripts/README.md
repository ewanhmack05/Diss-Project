# scripts

[![scripts](https://github.com/ewanhmack05/Diss-Project/actions/workflows/scripts.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/scripts.yml)

One-off and dev scripts that sit outside the services - starting everything,
test data, database maintenance and the like. Python scripts use the standard library only, so
there's nothing to install. Run them from the repo root.

## Running everything

`run_all.py` starts the whole project from one terminal - Keycloak (`auth/`),
tiler, annotation-store, realtime-hub, messaging and the viewer - and shows all their
output together, each line starting with which one it came from. Once
they're up it prints where each one is:

```text
run_all |   auth       already running  http://localhost:8080/auth/admin
run_all |   tiler      ready            http://localhost:5095
run_all |   store      ready            http://localhost:5252
run_all |   hub        ready            http://localhost:5180
run_all |   messaging  ready            http://localhost:5260
run_all |   viewer     ready            https://localhost:5173
run_all | Other machines: https://192.168.8.167:5173
run_all | Ctrl+C to stop
```

The last line is the address to give anyone on the LAN or VPN - this
machine's address on the network with the default route. The viewer passes
everything else through to the services (see the root README), so that's
the only port they need. If the viewer was already running before, it
can't tell whether that one was started with `--host`, and says so. With
`--http` it says other machines can't reach it.

Ctrl+C stops tiler, annotation-store, realtime-hub, messaging and the viewer. Keycloak
and the dashboard are Docker and keep running, like when they're started by
hand - `--stop-docker` stops them too.

```bash
python scripts/run_all.py                          # everything but the dashboard
python scripts/run_all.py --dashboard              # and Grafana on :3000
python scripts/run_all.py --only store viewer      # just these
python scripts/run_all.py --skip hub               # everything but these
python scripts/run_all.py --http                   # viewer on http://localhost:5174 instead
python scripts/run_all.py --share                  # built viewer, quicker to open from other machines
python scripts/run_all.py --network                # live table of ports, data in and out, and hits
python scripts/run_all.py --docker                 # backend from the root docker-compose.yml, viewer with npm
python scripts/run_all.py --quiet --logs logs      # just when they're up, output to logs/<name>.log
python scripts/run_all.py --list                   # the names it takes
```

Names are `auth`, `dashboard`, `tiler`, `store`, `hub`, `messaging` and `viewer`; the
folder names (`annotation-store`, `realtime-hub`, `image-viewer`) and
`keycloak` work too.

- **`--share` is for other machines, mostly on wifi.** The dev server sends
  the viewer as about 440 separate files, 17 MB, uncompressed. `--share`
  runs `npm start` instead, which builds it and serves 4 files, 0.5 MB
  gzipped, on the same address. There's no hot reload, so start it again to
  pick up a change. If the viewer is already running it says so and leaves
  it - stop that one first.
- **Something already on a port is left alone** and shown as already
  running - a `dotnet run` in another terminal, or the Docker stack. So it's
  safe to run with half of it up already.
- **Each service runs from its own folder**, so annotation-store picks up
  its `.env` the same as `cd annotation-store && dotnet run`.
- **Keycloak counts as up once its realm answers**, not just its port,
  which it opens a while before sign-in works. The rest are up once their
  port is.
- **Keycloak is started from whichever stack made it** - `auth/` or the
  root `docker-compose.yml`. Both name the container `diss-keycloak`, so
  starting it from the other one fails.
- If one falls over (a build error, say), it says so with its last line
  and the rest keep running.
- It warns if nothing's on 5432, since annotation-store and messaging need Postgres.
  With `--docker` it warns if Keycloak is from the `auth/` stack - the
  containers can't reach that one. `docker compose -f auth/docker-compose.yml down`
  first.
- It waits 5 minutes for everything to come up (15 with `--docker`, for the
  first build), `--timeout` to change it.
- realtime-hub takes about 7 seconds to stop after Ctrl+C. Anything still
  going after 20 seconds is killed.

### What's going over the network

`--network` swaps the services' output for a table that updates every second:

```text
   service    port  state    in/s   out/s  hits/s       in      out  hits  open
   auth       8080  up        0 B     0 B       0  37.4 KB   4.1 MB    36     0
*  tiler      5095  up     7.6 KB  176 KB      11   155 KB   2.8 MB   261     3
   store      5252  up        0 B     0 B       0   122 KB  27.8 KB    59     0
*  hub        5180  up     2.6 KB  3.1 KB       0  56.4 KB  48.0 KB    10     4
   messaging  5260  up        0 B     0 B       0  12.2 KB   1.5 KB     6     0
*  viewer     5173  up     3.3 KB  177 KB      11   237 KB  41.1 MB  1950     8
   postgres   5432  up          -       -       -        -        -     -     -
```

- **in** and **out** are from the service's side, per second then in total.
  `*` is whatever's being hit right now.
- **open** is connections open now. A live session holds one to the hub the
  whole time, so panning shows up there as data rather than hits.
- **viewer** is everything that goes through 5173, the other rows included -
  so it's what crosses the wifi. Its in can be less than the others added up,
  since browsers shrink their request headers on the way here.
- It's counted in the viewer ([traffic.ts](../image-viewer/traffic.ts)),
  since every browser goes through it. One service calling another, anything
  sent straight to a port, and Postgres aren't in the numbers - Postgres only
  says whether it's up. Grafana (`--dashboard`) has timings and errors.
- It has to start the viewer itself, and warns if one's already running.
- It goes with `--share`. Add `--logs DIR` to keep the output it hides.

## Stress-test data

For testing how the viewer copes with a heavy load - mainly the WebGL
layers for annotations and cell-count dots.

| Script                    | Does                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seed_stress.py`          | Adds lots of annotations and cell counts to a slide's collection                                                                                                                  |
| `clean_stress.py`         | Removes exactly what `seed_stress.py` added, and nothing else                                                                                                                     |
| `map_bench.js`            | Measures the viewer's frame rate while panning and zooming                                                                                                                        |
| `map_bench_headless.mjs`  | Runs `map_bench.js` in a headless Chrome, for several annotation counts and renderers in one go                                                                                   |
| `map_compare.js`          | Checks the custom WebGL annotation layer draws what OpenLayers' layers draw                                                                                                       |
| `simulate_session.py`     | Fills a session with simulated people who move round live - see [below](#simulated-people-in-a-session)                                                                           |
| `drive_host_3d.py`        | Plays a session's host in 3D on a volume - Follow or Present, camera moves on a timer, a cut, a look here, a marker placed live, going to 2D - for following in a browser and timing it ([volume-live.md](../docs/volume-live.md#54-phase-4-built)) |
| `simulate_annotations.py` | Same, and the editors draw shapes live in what they're looking at - see [below](#drawing-and-counting)                                                                            |
| `simulate_cell_counts.py` | Same, and the editors count cells live in what they're looking at - see [below](#drawing-and-counting)                                                                            |
| `simulate_conflicts.py`   | Same, and the editors keep recolouring the same few annotations, for measuring a session's edit policy - see [below](#people-changing-the-same-thing)                             |
| `time_api.py`             | Times every read the viewer makes of annotation-store, slowest first - see [below](#timing-the-api)                                                                               |
| `db_docs.py`              | Writes annotation-store's database diagram and columns into its README, from the migrations and `schema-notes.json`. Run it after changing the schema - a test fails until you do |
| `eval_conflicts.py`       | Runs `simulate_conflicts.py` under both policies at several sizes and notice delays, and adds it up - see [docs/evaluation.md](../docs/evaluation.md)                             |
| `eval_text_merge.mjs`     | Simulated typing through real Yjs and a plain last-save-wins box                                                                                                                  |
| `eval_typing.mjs`         | Two people typing in one box at once in the real viewer, and how often it all comes out right. Uses playback's two people                                                         |
| `eval_latency.py`         | How long an op takes to reach everyone, at several room sizes, using `eval_latency.mjs`                                                                                           |
| `eval_send_collection.py` | Sending a whole collection as a copy against as a point in its history, and sending it while people are editing - see [below](#sending-a-collection) |
| `time_rollback.py`        | Times putting a whole collection back, with a snapshot and without - see [below](#timing-rollback)                                                                                |
| `seed_history.py`         | A session with a few days of made-up changes, for the History tab - see [below](#history-test-data)                                                                               |
| `teardown_users.py`       | Disables test users in Keycloak, or removes them for good - see [below](#removing-test-users)                                                                                     |
| `study_accounts.py`       | Makes the feedback study's test accounts, or removes them - see [below](#accounts-for-the-study)                                                                                  |
| `keycloak_login.py`       | Signs the Python scripts in - not run on its own                                                                                                                                  |
| `keycloak_admin.py`       | Keycloak's admin API for `simulate_session.py`, `study_accounts.py` and `teardown_users.py` - not run on its own                                                                  |

`seed_stress.py` and `clean_stress.py` need `annotation-store` and Keycloak (`auth/`) running.
`seed_stress.py` also needs `tiler`, to look up the slide's size so shapes
land on the slide.

They sign in as a test user from the realm - `alice` by default - and work
on that user's own collection for the slide, the one the viewer shows when
signed in as them. The image-viewer client doesn't allow a plain password
grant, so `keycloak_login.py` goes through the same sign-in page a browser
does.

```bash
python scripts/seed_stress.py      # 2000 annotations + counts of 1k, 10k and 50k dots
python scripts/seed_stress.py --annotations 20000 --groups 12 --dots   # no counts, in 12 groups
python scripts/clean_stress.py     # remove them again
```

Everything added has its notes set to `stress-test` - that's how
`clean_stress.py` tells it apart from real annotations. Labels start with
"Stress".

`--groups` makes that many annotation groups, some big and some small, and
leaves about 1 in 20 annotations out of them. `clean_stress.py` removes them
too, unless something else has been put in one.

`clean_stress.py` deletes through the API, and annotation-store keeps a
whole copy of every deleted row in its history, so they stay in Postgres. To
really remove them, run `sql/delete_stress_test.sql`, which clears the
copies too.

### Options

Both default to slide `003`, signed in as `alice` / `password`.

```bash
# bigger load
python scripts/seed_stress.py --annotations 5000 --dots 1000 10000 100000

# annotations only, no cell counts
python scripts/seed_stress.py --dots

# another slide
python scripts/seed_stress.py --slide 002
python scripts/clean_stress.py --slide 002

# as another test user (sign in to the viewer as them to see it)
python scripts/seed_stress.py --username bob

# all options
python scripts/seed_stress.py --help
```

`seed_stress.py` uses a fixed random seed, so the same options give the same
shapes every run - handy for comparing before/after numbers. Change it with
`--seed`.

What gets added:

- **Annotations** - a mix of polygons, rectangles, circles (50-sided, like
  the circle tool), lines, arrows and freehand traces (120 points), in the
  viewer's colours. About a third are dashed.
- **Cell counts** - one per `--dots` value, with the dots clustered in
  blobs like cells. Every second one also gets an ROI box. View one from
  Cell Count > Saved > View on map - only one saved count is shown at a
  time. One count can have at most 1,000,000 dots, because annotation-store
  takes a new count of up to 80 MiB. `seed_stress.py` refuses anything
  bigger before it adds anything. For more dots, use several counts:
  `--dots 1000000 1000000`.

Annotations only show while the Annotations panel is open.

### Measuring the map

`map_bench.js` is pasted into the browser's devtools console on the viewer,
then run with `await mapBench()`. It pans and zooms the map with synthetic
mouse events and prints frame rate, worst frames and long tasks for each
step, plus the redraw cost when the view settles (dev server only). The
browser tab has to be visible - hidden tabs don't draw frames. Details and
options are at the top of the file.

Results so far, and what breaks first, are in
[docs/rendering.md](../docs/rendering.md#where-the-map-breaks---measured-2026-10-13).

`map_bench_headless.mjs` does the same without a visible window, in a
headless Chrome that still uses the GPU, and compares the annotation
renderers (`?renderer=webgl`, `custom`, `canvas`) at several counts. It
signs in as `alice`, opens the Annotations tool, and sets the count in the
page by copying or dropping saved shapes, so nothing is written to the
database. Needs the dev server on port 5174 (`npm run dev:http`), Keycloak,
the tiler and annotation-store. Node 20 needs the flag; 22 doesn't.

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --counts 10000 25000 50000 --renderers webgl custom --out bench.json
node --experimental-websocket scripts/map_bench_headless.mjs --hide arrowheads   # what's left costs what
node --experimental-websocket scripts/map_bench_headless.mjs --compare compare.png
```

For other hardware without having it, two tiers that bracket it:
`--cpu 4` slows the main thread with Chrome's own throttling (the GPU runs
at full speed), and `--gpu software` draws with SwiftShader, Chrome's
software WebGL - what a machine with no usable GPU gets. Chrome can't slow
a GPU down, so anything between the two is a projection. Results in
[docs/evaluation.md](../docs/evaluation.md#other-hardware).

```bash
node --experimental-websocket scripts/map_bench_headless.mjs --cpu 4 --renderers webgl default
node --experimental-websocket scripts/map_bench_headless.mjs --gpu software --counts 10000 --renderers default
```

`default` as a renderer leaves `?renderer` off, so the viewer picks.

`--profile <name>` records a CPU profile of the last counted run, saves it as
`<name>-<count>-<renderer>.cpuprofile` (open it in devtools' Performance panel) and prints
the functions that took the most time themselves. Run it once with `--hide annotations`
too, so you can see what's the annotations and what's the rest of the map.

`--compare` runs `map_compare.js`: up to 60 shapes that don't touch, drawn
by OpenLayers' WebGL layer (with its canvas arrowheads), by our own layer
and by OpenLayers' canvas layer, and counts the pixels where they differ,
overall and by kind of shape. It also checks where a line lands against
where OpenLayers' own transform says it should, and saves the two side by
side with the differences in red. `map_compare.js` can also be pasted into
devtools on the dev server: `await mapCompare()`, `mapCompare.show(40)`,
`await mapCompare.placement()`. Results are in
[docs/rendering.md](../docs/rendering.md#our-own-webgl-layer---2026-12-09).

### Tests

```bash
python -m unittest discover -s scripts
```

Covers which services `run_all.py` picks and the commands it starts
them with, the parts of `keycloak_login.py` that don't need Keycloak (reading
the sign-in form and the redirect), `seed_stress.py`'s dot limit,
including that the largest count it allows really fits under 80 MiB, and
`seed_history.py`'s story order and the SQL that moves its changes back,
`simulate_session.py`'s link parsing, made up people, viewport maths and
SignalR message framing, the shapes and dots the drawing and counting
scripts make (all inside the view, valid part way through), and who
`teardown_users.py` removes and protects.
CI runs them, and lints with ruff 0.17.5 on its default rules (no config
file), which include sorted imports and `itertools.pairwise` over
`zip(xs, xs[1:])`. Run the same lint before pushing:

```bash
python -m pip install --user ruff==0.17.5
python -m ruff check scripts
```

`python -m ruff check --fix scripts` sorts imports itself.

## Simulated people in a session

`simulate_session.py` fills a session with made up people, for trying out
large sessions, who joins as an editor and viewport boxes without a room full of
laptops. It needs Keycloak, annotation-store, realtime-hub and tiler
running.

1. In the viewer, start a session and make a link (Realtime > Session >
   Make a link). An edit link shows the first few joining as editors; a view only one lets
   everyone in view only.
2. Give the script the link, or just its code:

```bash
python scripts/simulate_session.py "https://localhost:5173/?invite=juyhsUFHC4gB"
python scripts/simulate_session.py juyhsUFHC4gB --people 12 --seconds 60
python scripts/simulate_session.py juyhsUFHC4gB --no-hub     # join, but don't show up live
python scripts/simulate_session.py juyhsUFHC4gB --leave      # take them out of the session again
python scripts/simulate_session.py juyhsUFHC4gB --three-d    # on a volume: each in 3D on a slice, circling the block
```

Each one opens the link like a real person would, so annotation-store
decides their role - once the link has let its editors in, the rest come in view only.
It prints who got what:

```
Joining through the link (editor)
  Dana Price           editor
  ...
  Ivo Novak            viewer
9 people in it, 6 editing, 3 view only - a large session (an edit link lets in 6 editors)
```

Then they connect to realtime-hub and look round the slide until Ctrl+C
(or `--seconds`), so they show up as chips in the viewer with viewport
boxes that move. In a large session the boxes start off - click a chip to
see one. Stopping leaves them in the session; `--leave` takes them out.

On a volume, `--three-d` has each one say they're in 3D, on a slice of their
own, with a camera going round the block - for seeing many people's cameras
in the 3D view, and timing it (see
[docs/volume-live.md](../docs/volume-live.md#53-phase-3-built)).

The people are Keycloak users `sim1`, `sim2`, ... (password `password`),
up to 40. The script makes any that don't exist yet through Keycloak's
admin API, signed in as the dev admin from `auth/docker-compose.yml`
(`--admin-user` / `--admin-password` to change it). Their names are made
up. They talk to realtime-hub over SignalR long polling, since the
standard library has no WebSocket client and the hub takes either.

### Drawing and counting

Two more do the same as `simulate_session.py`, and also have the people who
can edit do something every so often - in what they're looking at, holding
their view still while they do, like a real person. View-only people just
watch.

| Script                    | Editors...                                                                               | Everyone sees                                      |
| ------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `simulate_annotations.py` | draw a shape (polygon, rectangle, circle, line, arrow or freehand) and save it           | it grow as it's drawn, then saved                  |
| `simulate_cell_counts.py` | click dots a few a second, sometimes inside a region of interest box, and save the count | the dots and tally go up as they click, then saved |

Both send what the viewer sends - sketches while drawing or counting, then
an op to everyone and the save to annotation-store - so the viewer can't
tell them from real people.

```bash
python scripts/simulate_annotations.py juyhsUFHC4gB                    # a shape each every 8s or so
python scripts/simulate_annotations.py juyhsUFHC4gB --draw-every 3 --seconds 120
python scripts/simulate_cell_counts.py juyhsUFHC4gB                    # a count each every 20s or so
python scripts/simulate_cell_counts.py juyhsUFHC4gB --dots 50 150 --clicks-per-second 5 --roi 1

python scripts/simulate_annotations.py juyhsUFHC4gB --clean            # remove what they drew
python scripts/simulate_cell_counts.py juyhsUFHC4gB --clean            # remove their counts
```

Everything they make has its notes set to `sim-session`. `--clean` finds
those in the session, deletes them as one of the sim editors, and tells
anyone watching so it goes from their map too. It needs a sim person who
can still edit the session, so run it before `--leave`. Saved annotations
only show in the viewer with the Annotations panel open, like any others.

### People changing the same thing

`simulate_conflicts.py` is for measuring a session's edit policy (see
[version-control.md](../docs/breakdown/version-control.md#8-two-people-changing-the-same-thing)).
The first editor makes a few shared annotations in the middle of the slide,
then every editor keeps recolouring them, each from their own copy of the
colour. Someone else's change only reaches their copy `--notice` seconds
after it's saved - the gap between something changing and a person noticing -
which is what decides how often two changes collide.

Under first change wins, a save from an old copy is turned down, and they
then put theirs over it (`--use-mine` of the time) or keep the other one.
Under last change wins it goes through, and annotation-store says it
overwrote someone. When it stops it prints the tally:

```text
Policy: lastWriteWins
Saves sent: 117
Changes that collided with someone else's: 88 of 117 (75.2%)
  overwrote it without anyone knowing: 88
Save time: median 47 ms, 95% under 57 ms
```

To compare, start two sessions - one each way, with the same editor cap -
and run it against each with the same settings.

```bash
python scripts/simulate_conflicts.py juyhsUFHC4gB --seconds 120
python scripts/simulate_conflicts.py juyhsUFHC4gB --targets 1 --change-every 2 --notice 3 --use-mine 0.3
python scripts/simulate_conflicts.py juyhsUFHC4gB --clean     # remove the shared annotations
```

## Timing the API

`time_api.py` signs in (alice by default) and times every read the viewer
makes of annotation-store, for their own collection on the slide and the
first session they're in: loading a slide, the map's annotations, both
Saved lists and their totals and facets, groups, the biggest cell count's
dots, export, and History's list, facets and a change of each kind. Each one
is called twice to warm up, then timed over one kept-alive connection, and
it prints the median, slowest 5%, slowest and the size of the answer,
slowest first. Read only - the one POST is `/collections/ensure`, which the
viewer calls on every load anyway.

```bash
python scripts/time_api.py                                   # straight to the store
python scripts/time_api.py --via https://localhost:5173/store  # through the viewer's dev proxy
python scripts/time_api.py --runs 20 --json before.json        # keep the numbers to compare
```

Timing both ways shows what's the store and what's the way there - see
[docs/timing.md](../docs/timing.md) for what it found.

## Timing rollback

`time_rollback.py` makes a collection of its own on a made-up slide, fills it,
waits for the store's background check to take a snapshot, and changes every row
several more times. Then it times working out a rollback from that snapshot
against from what's there now, on the same data, and times rollbacks of each size
with `--sizes`, for a recolour and for a delete, `--repeats` times each.

It leaves the collection there, so point it at a throwaway database:

```bash
python scripts/time_rollback.py --store http://localhost:5253 --rows 20000 --sizes 1 1000 20000 --repeats 5
```

Results for the write-up are in [docs/evaluation.md](../docs/evaluation.md#rolling-back).

## Sending a collection

`eval_send_collection.py` makes collections of a few sizes as alice, and sends, opens and
adds each one to bob both ways: as a copy of its rows, and as a point in its history. Then it
has six people edit one while it's sent over and over. They always change two annotations
in one save, so it can tell if a version is ever two moments at once, and it opens every
version again at the end to check none have changed. It fails if any have.

It needs annotation-store, messaging and Keycloak, and leaves everything there, so point it
at throwaway databases:

```bash
python scripts/eval_send_collection.py --store http://localhost:5253 --messaging http://localhost:5261 --json send-collection.json
```

Results for the write-up are in
[docs/evaluation.md](../docs/evaluation.md#sending-a-whole-collection).

## History test data

`seed_history.py` makes a session called "History test" on the slide and
fills it with about 20 changes from alice, bob and carol over the last
four and a half days, for working on the viewer's History tab (Collections >
Shared > History test > History). It covers:

- an import with a group
- single adds, recolours and edits
- a second group merged into the first, and a group made then deleted
- cell counts added, changed and deleted
- one bulk delete that's put back, and one that's left

Five changes still have something deleted, so there's something to put back.

```bash
python scripts/seed_history.py                # alice hosts
python scripts/seed_history.py --host carol   # someone else hosts
python scripts/seed_history.py --clean        # end and delete it again
```

Every change goes through annotation-store's API like the viewer's would,
so the change sets are real. annotation-store stamps them all as now, so
afterwards the script moves the change sets, the rows they made and the
history's copies of the ones deleted since back to when the story says -
straight in Postgres with `psql`, using the connection string in `annotation-store/.env` (`--env` for
another). Only the new session's rows are touched. It then reads the
oldest change back through the API, and stops if it still reads as now -
that means psql wrote to a different database from the store's.

One person can only host one live session per slide. If the host already
has one, it stops and says so rather than touching it - end that one or
pick another `--host`. Needs annotation-store, tiler, Keycloak and `psql`
(on PATH, or `C:/Program Files/PostgreSQL/*/bin`, or `--psql`).

## Removing test users

`teardown_users.py` turns test users off in Keycloak - the sim users, or
anyone else added while testing. A disabled account can't sign in, and any
session it had is ended, but nothing it made is touched: annotations, counts,
history, messages and its place in sessions all stay as they were. `--enable`
turns them back on.

**alice, bob and carol are never touched**, and nor are Keycloak's service
accounts (realtime-hub signs in with one). `--keep` protects more - keep your
own account, or it goes with the rest.

```bash
python scripts/teardown_users.py                       # who would be disabled - changes nothing
python scripts/teardown_users.py --yes                 # disable everyone but the protected ones
python scripts/teardown_users.py --enable --yes        # turn them back on
python scripts/teardown_users.py --sim-only --yes      # just sim1, sim2, ...
python scripts/teardown_users.py --keep dave --yes     # everyone but the protected ones and dave
python scripts/teardown_users.py --delete --yes        # remove them for good
```

Without `--yes` it only lists who it would change. Disabling skips anyone
already off, and enabling only picks those who are off.

`--delete` removes the accounts instead, which can't be undone. Before
removing each one it signs in as them (turning them back on first if they were off) and takes them out of every session
they joined, on every slide, so they don't stay behind in People lists. What
they made still stays, under the last name they used. Signing in as them uses
`--password` (the test users' `password` by default) - anyone it can't sign
in as is still removed, and the output says they're still listed in their
sessions. Collections and sessions they own are left alone and listed, since
other people's work can be in them; `--delete-owned` deletes those too.
`--keycloak-only` skips the sessions and just removes the accounts. Deleting
needs annotation-store and tiler as well as Keycloak.

## Accounts for the study

`study_accounts.py` makes one account for each of the 200 names the viewer's
start page can give out, all with the same password. It asks for the password, or
reads `STUDY_PASSWORD`. What it's for is in [docs/study.md](../docs/study.md).

```bash
python scripts/study_accounts.py                  # what it would make - changes nothing
python scripts/study_accounts.py --yes            # make them
python scripts/study_accounts.py --remove --yes   # remove them for good
```

An account that's already there is left as it is, password included. `--remove`
only takes out those 200, and what they made stays. `teardown_users.py` turns
them off too, as it covers everyone but the protected ones.

## SQL

For the annotation-store database (`annotationtest` by default - see
`annotation-store/.env`). Plain Postgres SQL, so they run from `psql`,
pgAdmin's query tool, or VS Code's database extension.

| Script                             | Does                                                                 |
| ---------------------------------- | -------------------------------------------------------------------- |
| `counts.sql`                       | Row counts per table, then per slide. Read-only                      |
| `delete_all_annotations.sql`       | Deletes every annotation                                             |
| `delete_all_cell_counts.sql`       | Deletes every cell count, and their ROI boxes                        |
| `delete_all_image_adjustments.sql` | Deletes every saved adjustment preset                                |
| `delete_slide_data.sql`            | Deletes annotations, counts and presets for one slide - edit the id  |
| `delete_stress_test.sql`           | Deletes what `seed_stress.py` added. No need for annotation-store    |
| `reset_all.sql`                    | Empties everything, collections included. Tables and migrations stay |

The deletes cover every slide and every user unless the script says
otherwise. Each runs in a single transaction, so it either fully happens or
doesn't happen at all. Run `counts.sql` first to see what's there.

Collections are only removed by `reset_all.sql`. annotation-store recreates
a collection the next time its slide is opened, so the viewer copes with
any of these while it's running - reload the page to see the change.

### Running with psql

`psql` isn't on the PATH by default on Windows - use the full path, and
it'll ask for the postgres password (the one in `annotation-store/.env`):

```bash
"/c/Program Files/PostgreSQL/18/bin/psql.exe" -h localhost -U postgres -d annotationtest -f scripts/sql/counts.sql
```
