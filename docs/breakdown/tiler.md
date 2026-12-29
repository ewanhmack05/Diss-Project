# tiler breakdown

The tiler turns whole-slide images into small square pictures (tiles) the
viewer can load a few at a time. A slide is far too big to send whole - the
smallest sample is 7436x15494 pixels and real ones run to 100,000+ - so the
viewer asks only for the tiles on screen, at the zoom it's at.

.NET 10 · ASP.NET Core minimal API · OpenSlide (via OpenSlideSharp) ·
SkiaSharp · stateless · port 5095

The setup and API list are in [tiler/README.md](../../tiler/README.md). This
page explains how it all fits together.

## Contents

1. [Where it sits](#1-where-it-sits)
2. [Files](#2-files)
3. [What a slide is](#3-what-a-slide-is)
4. [Tiers - the zoom ladder](#4-tiers---the-zoom-ladder)
5. [Serving one tile](#5-serving-one-tile)
6. [Reading in parallel](#6-reading-in-parallel)
7. [Windows and Linux](#7-windows-and-linux)
8. [Viewer side](#8-viewer-side)
9. [Known gaps](#9-known-gaps)
10. [Glossary](#10-glossary)
11. [More formats, and more than one tiler](#11-more-formats-and-more-than-one-tiler)

## 1. Where it sits

```mermaid
flowchart LR
  V["Viewer<br/>OpenLayers Zoomify source"]
  T["tiler<br/>OpenSlide + SkiaSharp"]
  F[("data/<br/>.mrxs slides")]
  S[("annotation-store")]
  H["realtime-hub"]
  V -- "GET /slides/{id}" --> T
  V -- "GET /slides/{id}/thumbnail.jpg" --> T
  V -- "GET /slides/{id}/TileGroup0/{z}-{x}-{y}.jpg" --> T
  T -- "reads" --> F
  V -. "annotations" .- S
  V -. "live changes" .- H
```

The tiler is the one service that knows nothing about users, sessions or
annotations. It doesn't need a token, doesn't talk to any other service and
keeps no state between requests beyond open file handles. That means it can
be cached, copied or moved without touching the rest.

Annotations are stored in the slide's own pixel coordinates (level 0), so
they line up with the tiles no matter what zoom either is at.

## 2. Files

| File                                                               | What it does                                                                                                                                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Program.cs](../../tiler/Program.cs)                               | Startup and the four endpoints. The tile endpoint borrows a slide handle, reads a region, resizes it if needed, draws the scan's rim behind it if asked and encodes it as JPEG (quality 85). Also wires up CORS and OpenTelemetry. |
| [Slides/SlideCatalog.cs](../../tiler/Slides/SlideCatalog.cs)       | Finds every `.mrxs` under `data/` at startup, using the file name as the slide id. Reads each slide's size, magnification, microns per pixel and gallery metadata once, then caches it.    |
| [Slides/SlideMetadata.cs](../../tiler/Slides/SlideMetadata.cs)     | Tidies what the scanner wrote - name, kind, channels, objective, camera, background colour (see [section 3](#3-what-a-slide-is)).                                                          |
| [Slides/SlideBackground.cs](../../tiler/Slides/SlideBackground.cs) | Parses the slide's background colour, white if it has none.                                                                                                                                |
| [Slides/ScanEdge.cs](../../tiler/Slides/ScanEdge.cs)               | The soft, rounded rim round a slide's scanned area, worked out once per slide and drawn behind its tiles.                                                                                  |
| [Slides/Thumbnail.cs](../../tiler/Slides/Thumbnail.cs)             | The gallery's whole-slide picture: picks a small pyramid level, reads it, lays it on the background colour and shrinks it.                                                                 |
| [Slides/SlideHandlePool.cs](../../tiler/Slides/SlideHandlePool.cs) | Up to 8 open OpenSlide handles per slide, each used by one thread at a time (see [section 6](#6-reading-in-parallel)).                                                                     |
| [Slides/ZoomifyTiling.cs](../../tiler/Slides/ZoomifyTiling.cs)     | The maths. Works out the tier ladder the same way OpenLayers does, and turns a `(z, x, y)` tile into "read this box from this OpenSlide level, resize to this".                            |
| [Slides/OpenSlideNative.cs](../../tiler/Slides/OpenSlideNative.cs) | Points OpenSlideSharp at the right native library on Linux (see [section 7](#7-windows-and-linux)).                                                                                        |
| [Dockerfile](../../tiler/Dockerfile)                               | Linux image, what's deployed. The slides are mounted, not in it (see [azure.md](../azure.md)).                                                                                             |
| [Tests/](../../tiler/Tests)                                        | xUnit. The pure functions on their own, then the real API against the four sample slides.                                                                                                  |

`dotnet test tiler/Tests -c Release`. The metadata tidying, thumbnail sizes
and encoding, and the tier ladder are tested without a slide. The rest runs
the real app in memory against `data/`, and skips when the slides are
missing or are LFS pointer files, as they are in CI. The tier maths is also
checked from the other side, by the viewer's
[OpenLayers.test.ts](../../image-viewer/src/components/open-layers/OpenLayers.test.ts).

## 3. What a slide is

A whole-slide image is a scan of a glass slide, stored as a **pyramid**: the
full-resolution image plus a few smaller copies (each usually half or a
quarter the size of the one below), so zoomed-out views don't have to shrink
billions of pixels on the fly.

The samples here are MIRAX (`.mrxs`), which stores a slide as a small
`.mrxs` file plus a folder of the same name holding the actual image data.
Both have to be there. Dropping another pair into `data/` is enough to make
it available - no config.

| id    | Source                 | Notes                                                                                                                                   |
| ----- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `000` | CMU-1, 1/16 downsample | H&E brightfield, 7436x15494, 6 levels                                                                                                   |
| `001` | Mirax2-Fluorescence-1  | 3-channel fluorescence                                                                                                                  |
| `002` | Mirax2-Fluorescence-2  | 3-channel fluorescence                                                                                                                  |
| `003` | HPS stain              | Brightfield, 101832x219976, ~2.9GB on disk. The viewer's default. Kept in Git LFS |

`GET /slides/{id}` returns the size, tile size (256) and, where the scanner
recorded them, objective power and microns per pixel (`mppX`, `mppY`). The
viewer needs microns per pixel for the ruler and for sizing a region of
interest in real units. Slides without it fall back to pixels.

The gallery gets more. A MIRAX slide's `Slidedat.ini` is a list of
`KEY = value` lines under `[SECTION]` headers, and OpenSlide hands every one
back as a property called `mirax.SECTION.KEY`, so nothing parses the file
itself. `SlideMetadata` tidies them:

| Field              | From                                    | 000                | 001                       | 003                |
| ------------------ | --------------------------------------- | ------------------ | ------------------------- | ------------------ |
| `name`             | `GENERAL.SLIDE_NAME`                    | `CMU-1`            | `25058_Epiderm_AcH3_3`    | `003` (file: None) |
| `kind`             | `GENERAL.SLIDE_TYPE`                    | `brightfield`      | `fluorescence`            | `brightfield`      |
| `channels`         | every `FILTER_NAME`, `Default` left out | `[]`               | `Rhodamine`, `FITC`, `UV` | `[]`               |
| `levels`           | `ComputeTiers` (see section 4)          | 7                  | 11                        | 11                 |
| `objectiveName`    | `GENERAL.OBJECTIVE_NAME`                | null (Default)     | `Plan-Apochromat`         | `Plan-Apochromat`  |
| `camera`           | `GENERAL.CAMERA_TYPE`                   | `Hitachi_HV_F22CL` | `AxioCam Mrm Rev.3`       | `Hitachi_HV_F22CL` |
| `backgroundColour` | `openslide.background-color`            | `#ffffff`          | `#808080`                 | `#ffffff`          |
| `fileBytes`        | `.mrxs` plus its folder                 | 5.7 MB             | 66 MB                     | 3.1 GB             |

OpenSlide lists property names alphabetically, so `LEVEL_10` would come
before `LEVEL_2`. `FilterNameProperties` sorts the numbers as numbers to
keep the channels in file order.

The scan date, `SLIDE_ID`, `PROJECT_NAME` and the label and macro images are
in the file too, and are never sent - they can identify a real slide. See
[ethics.md](../ethics.md).

`GET /slides/{id}/thumbnail.jpg?width=N` is the gallery card's picture:
`N` wide (256 by default, held to 32-1024), height to match. It reads the
smallest pyramid level that's still at least `N` wide
(`GetBestLevelForDownsample`), through the same handle pool as tiles, then
draws it onto the slide's background colour with Skia and encodes it. For
slide 003 that's a 397x859 level rather than 22 gigapixels, about
100-250 ms. Browsers can keep it for a day.

`&square=true` gives an `N` x `N` card instead: the square in the very
middle of the slide, with a side as long as the slide's shorter side.

```
slide 003: 101832 x 219976 (level 0)

CentreSquare  side 101832, x 0, y (219976 - 101832) / 2 = 59072
width=200     downsample 101832 / 200 = 509, best level 8 (256)
SizeAtLevel   ceil(101832 / 256) = 398, so read 398 x 398 at level 8
draw          the first 397.78 of those onto 200 x 200
```

`ReadRegion` takes `x`/`y` in level 0 pixels and the size in the level's
own, so only the square is read, not the whole level. The size rounds up
so the last part pixel is read, and only the part that's in the square is
drawn, or the edge would get a pale line. An odd leftover puts the spare
pixel after the square.

The middle isn't always where the tissue is. Slide 001's tissue is a small
patch off to the right, so its square is mostly grey, and slide 003's
square cuts off the top of the tissue. OpenSlide knows the scanned area
(`openslide.bounds-*`), which would make a better crop.

## 4. Tiers - the zoom ladder

The viewer uses OpenLayers' Zoomify source, which has its own idea of the
zoom levels (tiers) a slide has. The tiler has to agree exactly, or the
viewer asks for tiles that don't exist or land in the wrong place.

`ComputeTiers` copies OpenLayers' calculation: start at full size, halve
the width and height until both fit in one 256px tile, then reverse the
list so tier 0 is the smallest.

```
slide 000: 7436 x 15494

tier 0   1 x 1   tiles   (whole slide in one tile)
tier 1   1 x 2
tier 2   2 x 4
...
tier 6   30 x 61 tiles   (full resolution)
```

Every tier is exactly twice the one before. The slide's own pyramid levels
usually aren't - MIRAX might have 1x, 2x, 4x, 8x and then jump. So the
tiler doesn't serve pyramid levels directly. It serves Zoomify tiers, built
from whichever pyramid level is closest.

## 5. Serving one tile

```mermaid
sequenceDiagram
  participant V as Viewer
  participant P as Program.cs
  participant Z as ZoomifyTiling
  participant O as OpenSlide (one pooled handle)
  participant K as SkiaSharp
  V->>P: GET /slides/000/TileGroup0/4-3-7.jpg
  P->>Z: Resolve(z=4, x=3, y=7)
  Note over Z: tier 4 is 2 below full size, so downsample 4<br/>tile covers 1024x1024 slide pixels<br/>best OpenSlide level for 4x
  Z-->>P: read box at level L, target 256x256
  P->>O: ReadRegion(level, x0, y0, w, h)
  O-->>P: BGRA bytes
  P->>K: resize if read size ≠ target, draw the rim behind if smooth, encode JPEG 85
  K-->>V: image/jpeg
```

1. **Check the tile exists.** A tier or column/row outside the ladder is a 404.
2. **Work out the box.** The tier's downsample is `2^(tiers below full
size)`. The tile covers `256 x downsample` slide pixels, clipped at the
   right and bottom edges (so edge tiles are smaller than 256).
3. **Pick a pyramid level.** `GetBestLevelForDownsample` gives the nearest
   level that's at least as detailed. Reading from there is much cheaper
   than reading full resolution and shrinking.
4. **Read.** OpenSlide gives back premultiplied BGRA, which matches Skia's
   `Bgra8888 / Premul` exactly, so the bytes are copied straight in.
5. **Resize if needed.** Only when the level's scale doesn't match the
   tier's. Linear filtering.
6. **Round off the scan's edge, if asked** (`?smooth=true`). OpenSlide leaves
   whatever the scanner skipped transparent, and JPEG turns that black, which
   shows where the scan ends. The scanner works in blocks though, so the edge
   comes out in steps. `ScanEdge` draws a rim in the slide's background colour
   behind the scan, just wide enough to cover them, fading to black. It's off
   unless someone turns on **Smooth edges** in the user panel's Preferences.
   - It's worked out once per slide, on its first smooth tile: a copy of the slide
     860 px along its longer side, how much of it was scanned, blurred, and
     cut off just outside the scan.
   - It only goes behind, so no scanned pixel is changed or hidden. A fully
     scanned tile skips it and comes out byte for byte the same.
   - Only slides whose file gives a light background colour get one. 001 and
     002 say mid grey, which would frame a dark scan in grey, and their scans
     are plain rectangles anyway. Volumes have no colour and no gaps.
   - A tile with a gap in it takes about 7 ms longer.
   - The rim isn't scanned glass. It covers up to about 1.5% of the slide's
     longer side past the scan, and small unscanned holes inside it.
7. **Encode** as JPEG at quality 85 and send. Browsers keep a tile for a day.
   Smooth ones have their own address, so changing the setting shows
   straight away.

`TileGroup{n}` in the URL is Zoomify's way of splitting static tiles into
folders of 256. The tiler makes tiles on the fly, so it accepts any `n` and
ignores it.

## 6. Reading in parallel

When you pan, the browser fires off about six tile requests at once. An
OpenSlide handle can't be read from two threads at the same time - it
crashes the whole process with an access violation, not a .NET exception.

Two fixes were possible:

- **One handle, locked.** Safe, but every tile in a pan waits for the one
  before it.
- **A pool of handles.** What's used. Each slide gets up to 8 handles
  (6 for one viewer, with room for a second). A request takes an idle one,
  opens a new one if none are idle and the pool isn't full, or waits.

```
SlideHandlePool (per slide)
 ├─ slots    semaphore, 8   - how many reads at once
 ├─ idle     handles nobody is using
 └─ all      every handle opened, for disposing
```

Opening a handle isn't thread safe either, so opening is behind a single
lock. Reading isn't. Handles are opened lazily, so a slide nobody looks at
costs nothing.

Slide info (size, mpp) is read once through the pool and cached, since every
tile request needs it.

## 7. Windows and Linux

OpenSlide is a native C library, so it comes from a different place on each:

- **Windows** - the `OpenSlideSharp.runtime.win` NuGet package bundles the
  DLLs. `Tiler.csproj` only references it when building on Windows.
- **Linux** - the distro's `libopenslide0` (OpenSlide 3.4 on Ubuntu 24.04).
  OpenSlideSharp asks for `libopenslide-0`, the Windows DLL's name, which
  Linux doesn't have. `OpenSlideNative.Register()` runs before anything
  opens a slide and points that name at `libopenslide.so.1` or `.so.0`.

SkiaSharp needs its own Linux native package too. Tiles come out byte for
byte the same on both.

The Docker image copies the ~3GB slide in before the app, so a code change
only rebuilds the small app layer on top.

## 8. Viewer side

[OpenLayers.ts](../../image-viewer/src/components/open-layers/OpenLayers.ts)
builds the map from `GET /slides/{id}`:

- A **Zoomify source** pointed at `/slides/{id}/TileGroup0/...`, with the
  slide's width and height so it computes the same tiers. With **Smooth
  edges** on, `?smooth=true` goes on the end.
- A **pixel projection** - no geography, the map's units are slide pixels
  with y flipped, so annotations saved as GeoJSON are in level-0 pixels.
- **Capped zoom.** `computeResolutionLadder` limits zoom to the same
  ladder, so you can't zoom past full resolution or out past one tile.
  `capResolutionsAtNativeScale` also drops in-between tiers that would show
  the slide below x1 magnification, but always keeps the whole-slide tier so
  you can still see all of a big slide.

The viewer's Vite server proxies `/tiler/*` to the tiler (and `/store`,
`/hub`, `/auth` to the others), so other machines on the network only need
to reach the viewer. See
[rendering.md](../rendering.md) for what panning costs and where the delay
came from.

## 9. Known gaps

- **No caching on the server.** Every tile and thumbnail is read and encoded every time. The browser
  keeps what it's seen for a day (not over the self-signed https, where Chrome
  caches nothing), but two people looking at the same place both pay
  for it. A response cache or CDN in front would fix it.
- **CORS allows any origin unless `Cors:Origins` lists some.** Azure's does.
- **No sign-in.** Anyone who can reach the tiler can load any slide in
  `data/`. Fine while the slides are public test data.
- **Square thumbnails crop the middle, not the tissue.** See
  [section 3](#3-what-a-slide-is).
- **Slides found at startup only.** Adding a slide needs a restart. One that
  can't be read (cut short by a failed copy, say) is left out of the list with a
  warning in the log, and the rest still show. A volume named in
  `Slides:Volumes` that can't be read still stops it starting, since it was asked
  for by name.
- **Names with spaces and the like open but can't be linked to.** The log warns
  about them at start: letters, numbers, `_`, `.` and `-` are fine.
- **Only `.mrxs`.** OpenSlide reads SVS, NDPI, TIFF and others too, but the
  catalog only looks for `*.mrxs`. Ideas for more in
  [section 11](#11-more-formats-and-more-than-one-tiler).

## 10. Glossary

| Term                    | Meaning                                                                        |
| ----------------------- | ------------------------------------------------------------------------------ |
| Whole-slide image       | A scan of a whole glass slide at microscope resolution, often gigapixels       |
| Pyramid                 | The full image plus smaller copies, so zoomed-out views are cheap              |
| Level                   | One layer of the pyramid. Level 0 is full resolution                           |
| Downsample              | How many times smaller than level 0 a level or tier is                         |
| MIRAX / `.mrxs`         | 3DHISTECH's slide format - a small index file plus a folder of image data      |
| OpenSlide               | A C library that reads most whole-slide formats                                |
| Zoomify                 | A tile URL scheme (`TileGroup{n}/{z}-{x}-{y}.jpg`) that OpenLayers understands |
| Tier                    | One Zoomify zoom level. Each is twice the size of the one before               |
| Tile                    | A 256x256 (or smaller, at the edges) JPEG for one tier, column and row         |
| Microns per pixel (mpp) | Real size of one level-0 pixel. Lets the viewer measure in µm                  |
| Premultiplied           | Colour values already multiplied by alpha - how OpenSlide hands them back      |

## 11. More formats, and more than one tiler

Ideas from reading xOpat, CytoBrowser and PIMIP (see
[background.md](../background.md#read-and-noted)), not built.

The note from reading xOpat was "multiple tilers": one tiler per file type
(`.mrxs`, `.tiff`, `.svs`, DICOM and so on) all feeding the one viewer. That
raises three questions:

- **How does each tiler know what to send?** It doesn't need to - the viewer
  asks for a slide id and a `(z, x, y)` tile, and whichever tiler holds that
  slide answers. The tile URL is the contract, so it stays the same.
- **Who knows which tiler has which slide?** A tiler controller - a small
  catalog in front that lists every slide from every tiler and routes each
  request. The gallery and the viewer then only ever talk to it.
- **A custom tiler per file type?** Only where OpenSlide can't read it.

The three papers each answer it differently:

| Approach | Who | How | Cost |
| --- | --- | --- | --- |
| Read every format natively | This tiler, PIMIP | OpenSlide reads the file as it is and tiles on request | Only what OpenSlide reads |
| Convert first | CytoBrowser | Scripts turn each format (Zeiss `.zvi`, Hamamatsu `.ndpi`) into Deep Zoom Image files once, with libvips, Bio-Formats or NDPITools, and only DZI is served | A copy of every slide, and a step before it can be opened |
| Pluggable data providers | xOpat | The viewer speaks each image server's own protocol through a handler, and any server can sit behind it | The viewer carries a handler per protocol |

For this project the first is the cheapest step, since it's what's here:

1. **More OpenSlide formats in the one tiler.** The catalog globs `*.mrxs`
   ([SlideCatalog.cs](../../tiler/Slides/SlideCatalog.cs)). OpenSlide also
   reads Aperio `.svs`, Hamamatsu `.ndpi`/`.vms`, Leica `.scn`, generic tiled
   `.tif` and others. The gallery metadata comes from `mirax.*` properties, so
   each format would need its own mapping for name, kind and channels, falling
   back to the id as it does now.
2. **DICOM and Zeiss `.czi`.** Newer than what's here: OpenSlide added DICOM
   in 4.0.0 (October 2023) and Zeiss `.czi` in 4.0.1 (June 2026), per its
   [changelog](https://github.com/openslide/openslide/blob/main/CHANGELOG.md).
   Linux here is on 3.4 (see [section 7](#7-windows-and-linux)), so either
   needs the library upgraded on both platforms or a separate reader. Which
   OpenSlide the Windows OpenSlideSharp package bundles isn't checked.
3. **A second tiler only if something can't be read in-process** - then a
   controller in front, as above.

More tilers to make tiles faster is a separate question, measured in
[multiple-tilers.md](../multiple-tilers.md): the tiler's own work is a few
ms of each ~30ms tile, so it only pays once lots of people are panning at
once, and Container Apps replicas already cover that.

xOpat goes further for AI overlays: its extended DeepZoom protocol can fetch
the same tile from several sources in one request (concatenated into one
image, or a zip), so a slide and its model outputs arrive together and are
drawn in one pass - see [rendering.md](../rendering.md#ideas-from-xopat).

PIMIP's line on why any of this works is worth keeping for the write-up: a
slide is stored as a pyramid, which gives "efficient and random access" to
any part at any resolution. The tiler reads one box from one level per tile
and never the whole slide.
