# More than one tiler

Idea: run several tilers behind a tiler controller, all feeding the one
viewer, so tiles come back faster.

```mermaid
flowchart TB
  V["Viewer"] --> C["Tiler controller"]
  C --> T1["Tiler"]
  C --> T2["Tiler"]
  C --> T3["Tiler"]
  C --> T4["Tiler"]
  C --> T5["Tiler"]
```

Short answer: it doesn't make one person's screen noticeably faster, because
the tiler's own work is a small part of each tile's time. It does help once
lots of people are panning at once, and Azure Container Apps already gives
that without writing a controller. The bigger wins are elsewhere - see
[what would make it faster](#what-would-make-it-faster).

Not built. Measured on 20 December 2026 against the hosted tiler on slide 003.

## Contents

1. [Where a screen's time goes](#where-a-screens-time-goes)
2. [What more tilers would and wouldn't change](#what-more-tilers-would-and-wouldnt-change)
3. [What would make it faster](#what-would-make-it-faster)
4. [If we do want more than one](#if-we-do-want-more-than-one)
5. [Not checked yet](#not-checked-yet)
6. [Running these again](#running-these-again)

## Where a screen's time goes

A screen at full zoom is 40 tiles (8 by 5 on a 1600x900 screen). From
`hosted-tiles.json` ([evaluation.md](evaluation.md), 5 screens, 6 tiles in
flight at a time):

| Run | Whole screen | Sum of tile times / 6 | Slowest tile | Tile median |
| --- | --- | --- | --- | --- |
| First time | 337-729ms | 320-674ms | 131-565ms | 27-49ms |
| Again | 190-236ms | 179-221ms | 34-93ms | 27-33ms |

Every screen comes in within about 10% of `sum / 6`. So a screen is 40 tiles
queued through 6 slots, and the screen time is just how long each tile takes,
times about 7.

Then what's in one tile's ~30ms. Timed with `curl` on one kept-alive
connection from the office to UK South:

| Request | Time to first byte |
| --- | --- |
| A tile outside the ladder (404 - no read, no encode) | 26-38ms |
| A real tile, warm | 28-40ms |
| A real tile, first read of that area | 114ms |

- **The round trip is ~27ms of it.** The 404 does nothing on the server and
  takes almost as long as a real tile.
- **The tiler's own work is about 2-10ms a tile** - the read from OpenSlide
  plus the JPEG encode. Locally it's 6-46ms depending on the tile
  ([tiler/README.md](../tiler/README.md)), and Azure's warm reads land at the
  low end.
- **First reads are the file share.** The slides are on an Azure Files mount.
  New tissue takes 114-263ms (the 95th percentile in the eval), and the screen
  waits for its slowest tile.
- **Cold start dwarfs all of it.** The tiler scales to zero, and the first
  request after that took 53.0s and 39.8s (`hosted-cold-starts.json`).

## What more tilers would and wouldn't change

Splitting one screen across five tilers can only shrink the part the tiler
spends working:

| Part of a tile | Share of a warm tile | Changed by more tilers? |
| --- | --- | --- |
| Round trip, browser to Azure | ~27ms, most of it | No - every tile still makes the trip |
| Read and encode | ~2-10ms | Yes, if they were queueing |
| First read off the file share | +80-230ms | No - every tiler reads the same share. Worse at first, since each new copy opens its handles from scratch |
| Cold start | 40-53s | Worse with more copies, each one starts cold |

So for one viewer the best case is a few milliseconds a tile. The controller
in the diagram also adds a hop of its own, which could eat that.

Where it does pay off is throughput. One tiler has 1 vCPU
(`cpu = 1` in [infra/apps.tf](../infra/apps.tf)). At roughly 5ms of CPU a
tile that's around 200 tiles a second, or about 5 fresh screens a second
across everyone. A class of people panning the same slide would hit that,
and then tiles queue behind each other. More copies fix that.

## What would make it faster

Biggest first:

1. **Keep one tiler running.** `min = 1` for the tiler in
   [infra/apps.tf](../infra/apps.tf) removes the 40-53s first load, for what
   one copy costs running all the time. Already noted in
   [evaluation.md](evaluation.md#starting-from-cold).
2. **Cache tiles.** Every tile is read and encoded every time today
   ([tiler breakdown, known gaps](breakdown/tiler.md#9-known-gaps)). A
   response cache on the tiler stops two people paying for the same tile. A
   CDN in front (Azure Front Door) does that and cuts the round trip too,
   since tiles come from somewhere nearer.
3. **Faster slide storage.** Premium Azure Files, or the slide on the
   container's own disk, for the 114-263ms first reads.
4. **More tiles in flight.** The hosted tiler serves HTTP/2 (its TLS
   handshake picks `h2`), so the browser isn't stuck at 6 connections.
   OpenLayers then caps it at `maxTilesLoading`, 16 by default, so a 40-tile
   screen goes in three rounds of round trips. Raising it to ~40 would make
   it one, but the tiler only reads 8 at once per slide (`SlideHandlePool`,
   see [tiler breakdown section 6](breakdown/tiler.md#6-reading-in-parallel)),
   so that would need raising as well. Needs measuring before changing.

## If we do want more than one

For lots of users at once, there's no need to build the controller:

- **Container Apps already load balances.** Raise `max_replicas` for the
  tiler in [infra/apps.tf](../infra/apps.tf) and add an HTTP scale rule.
  Its ingress then spreads requests across the copies. That's the diagram,
  with Azure as the controller.
- **The tiler is safe to copy.** The "one copy of each at most" comment
  there is about the realtime hub (who's connected is in memory) and the two
  services that migrate a database. The tiler keeps no state beyond open
  file handles, so any copy can answer any tile.
- **Each copy holds its own handles.** Memory is per copy, so 2Gi each, not
  shared.

A tiler controller of our own is worth building when the tilers aren't the
same:

- **One tiler per file type.** Formats OpenSlide can't read get their own
  tiler, and the controller knows which slide lives where. See
  [tiler breakdown section 11](breakdown/tiler.md#11-more-formats-and-more-than-one-tiler).
- **Heavy work per tile.** AI overlays, stain normalisation or anything else
  that makes the tiler's own time the biggest part of a tile. Then splitting
  the work does pay.

## Not checked yet

- **16 tiles in flight in a real browser.** `time_tiles.py` fetches 6 at a
  time over HTTP/1.1. A real Chrome over HTTP/2 should be quicker than the
  table above, but that isn't measured.
- **Azure Files under several copies.** A standard share has its own
  throughput limits, and more tilers reading at once might reach them.
- **Many users at once.** Nothing has load-tested the tiler. Settling the
  throughput claim needs several runs of `time_tiles.py` side by side, with
  1 copy and then 3.
- **The ~5ms CPU figure** is the gap between a 404 and a warm tile, not a
  profile of the tiler.

## Running these again

The screen timings, from the root, with `$tiler` set to the tiler's URL (see
[evaluation.md](evaluation.md#running-these-again)):

```bash
python scripts/time_tiles.py --tiler $tiler --skip 5 --json hosted-tiles.json
```

A 404 against warm tiles, to split round trip from tiler work. One `curl`
with several URLs reuses the one connection, and each URL needs its own
`-o`. The first request of each kind includes the connection or the first
read, so look at the ones after:

```bash
T=$tiler/slides/003/TileGroup0
args=()
for tile in 99-0-0 99-0-0 99-0-0 10-40-100 10-41-100 10-40-100 10-41-100; do
  args+=(-o /dev/null "$T/$tile.jpg")
done
curl -s -w '%{url_effective} %{http_code} %{time_pretransfer} %{time_starttransfer}\n' "${args[@]}" |
  awk '{n = split($1, u, "/"); printf "%s %s %.1fms\n", u[n], $2, ($4 - $3) * 1000}'
```

Which protocol the tiler serves:

```bash
python -c "import ssl,socket; h='<tiler host>'; c=ssl.create_default_context(); c.set_alpn_protocols(['h2','http/1.1']); print(c.wrap_socket(socket.create_connection((h,443)),server_hostname=h).selected_alpn_protocol())"
```
