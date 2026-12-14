# Against QuPath and HALO

What QuPath and HALO have that this project doesn't, and what this project
has that they don't. For the write-up, and for picking what to build next.

## Contents

1. [What each one is](#1-what-each-one-is)
2. [What they have that we don't](#2-what-they-have-that-we-dont)
3. [What we have that they don't](#3-what-we-have-that-they-dont)
4. [Side by side](#4-side-by-side)
5. [For the write-up](#5-for-the-write-up)
6. [Verification log](#6-verification-log)

## 1. What each one is

- **QuPath** - free, open source, desktop (Java). Built for image analysis:
  finding cells, classifying tissue, measuring. One person at a time; a
  project is a folder of files, shared by copying it or through OMERO.
- **HALO** - commercial desktop analysis software from Indica Labs, sold as
  modules. **HALO Link** is its web side: image management, review, sharing
  and annotation, with role-based access.
- **This project** - a browser viewer built around several people working
  on the same slide at once, with full history of who changed what. Analysis
  is out of scope.

So the gaps below are mostly analysis, and what's ours is mostly
collaboration. They aren't trying to be the same tool.

## 2. What they have that we don't

### Automatic analysis - the biggest gap

| Feature | QuPath | HALO | Here |
| --- | --- | --- | --- |
| Cell and nucleus detection | Watershed, StarDist, InstanSeg (0.6 on) | Nuclei modules, HALO AI | Manual dots only ([Cell Count](../image-viewer/README.md#tools)) |
| IHC positivity (H-score, % positive) | Positive cell detection | Yes | No |
| Stain separation | Colour deconvolution, stain vectors | Yes | No |
| Tissue / pixel classifier, trained from a few drawn examples | Random forest and others | AI Tissue Classifier | No |
| Classifying detected cells by type | Object classifiers | Yes | No |
| Multiplex fluorescence - channels, LUTs, unmixing | Yes | HighPlex modules | Brightness, contrast, gamma only |
| FISH / ISH | Through scripts | Modules | No |
| Spatial analysis - proximity, infiltration, nearest neighbour | Through scripts | Module | No |
| TMA dearraying | Yes | Yes | No |
| Density maps / heatmaps | Yes | Yes | No |
| Tissue detection by threshold | Yes | Yes | No |

### Measurements

- A table of measurements for every object - area, perimeter, intensity -
  exportable as CSV. Nothing here shows an annotation's area or perimeter
  yet. "Hover an annotation for its details" is in
  [todo.md](todo.md#12-ideas-from-the-reading), not built.

### Annotation tools

- **Brush and wand** (QuPath). The xOpat "automatic outline" idea in
  [todo.md](todo.md#12-ideas-from-the-reading) is the same thing.
- **Classes** - a fixed set of labelled categories ("Tumour", "Stroma") that
  analysis uses. Groups here are named sets, not classes.
- **Boolean operations** - merge, subtract, intersect shapes; expand and
  simplify.
- **Parent and child annotations** - QuPath keeps what's inside an
  annotation as its children.
- **Locking** an annotation so it can't be edited by accident.

### Workflow and extending it

- **Projects and batches** - many images, the same analysis run across all.
- **Scripting** - QuPath's Groovy, with the steps you took recorded so they
  can become a script.
- **Extensions** - both have plugin systems. Whether the toolbar's panels
  could load as plugins is in [todo.md](todo.md#12-ideas-from-the-reading).
- **Formats** - QuPath reads many through Bio-Formats and OpenSlide, HALO
  reads most vendor formats. The tiler only finds `*.mrxs`
  ([SlideCatalog.cs](../tiler/Slides/SlideCatalog.cs)); the way forward is in
  [tiler.md](breakdown/tiler.md#11-more-formats-and-more-than-one-tiler).
- **OMERO** - QuPath has an extension for it.

### Viewing

- **Several viewers side by side, moving together** - for serial sections or
  different stains. In [todo.md](todo.md#12-ideas-from-the-reading) from xOpat.
- **Image registration inside the app** - HALO has it built in, QuPath
  through extensions. Here it's done beforehand in
  [volume-prep](../volume-prep/README.md).
- **Exporting a picture** of a region or the current view.
- **The slide's label and macro image.**

### Clinical and enterprise (HALO and HALO Link)

- Role-based permissions per study.
- An audit trail through the Compliance add-on.
- A regulated clinical version, HALO AP.
- Lab system (LIMS) links, study and case management, result reports.
- Showing Visiopharm's annotations in HALO Link, a paid add-on.

## 3. What we have that they don't

### Working at the same time

- **Live edits** through [realtime-hub](../realtime-hub/README.md) - shapes
  show for others while they're still being drawn. QuPath is one person on
  one machine. HALO Link lets people be invited to view or change slides,
  comments and annotations, but nothing found says two people edit live.
- **Two people in the same box** - label and notes typed by several people at
  once, merged with Yjs (`sharedFields.ts`), and a rule per field for the rest:
  first change wins or last change wins.
- **Everyone's viewport** as a coloured box on the map and the overview.
- **Follow and Present** - Present also brings the host's open panels, tabs
  and image adjustments. The host can ask people to look somewhere or open a
  panel. See [image-viewer breakdown](breakdown/image-viewer.md#navigation-modes).
- **Sessions** - invite link or code, a cap on editors, host controls.
- **Guests** - join view only under a typed name, no account, nothing kept.
  See [guests.md](guests.md).
- **Counting together** - a tally per person, double counts found
  (`findDoubleCounts`, `tallyByContributor`), two counts compared
  (`matchCells`).

### History

- Every change is kept in change sets: who, from what, to what. Put back one
  change, one row or a whole collection. QuPath has undo for the open image;
  HALO's audit add-on logs, but nothing found says it puts things back. See
  [version-control.md](breakdown/version-control.md). None of the four
  collaborative viewers in [background.md](background.md#how-they-compare)
  does this either.

### Talking to each other

- Session chat and one to one messages, see [messaging.md](messaging.md).
- Send an annotation, a group, a collection or the area you're looking at.
  The other person can view it without saving, or add it to their
  collection, and the History tab says where it came from.
- Who's online and what they're doing, and inviting them, on the Users tab.

### Depth and 3D

- A ray-marched 3D block of serial sections in the browser - cuts, slices
  pulled apart, the current slice and cut faces sharpened from the slide's
  own tiles. See [zstack.md](zstack.md).
- Working together in 3D: Follow and Present carry the slice, and people on
  other slices get a labelled box. See [volume-live.md](volume-live.md).
- Annotations and counts tied to the slice they were made on, or on every
  slice.

### Interface and setup

- Nothing to install - a browser. QuPath and HALO are desktop apps (HALO Link
  is web).
- One sign-in through Keycloak, see [auth.md](auth.md).
- A shortcut wheel whose slots follow you to any browser, see
  [shortcut-wheel.md](shortcut-wheel.md).
- Panels that dock to any edge, or float.
- A gallery showing who's on each slide and its live sessions, see
  [gallery.md](gallery.md).
- A Grafana dashboard for load, timing and errors, see
  [dashboard](../dashboard/README.md).

## 4. Side by side

| | QuPath | HALO / HALO Link | This project |
| --- | --- | --- | --- |
| Runs as | Desktop | Desktop / web | Web |
| Cost | Free, open source | Commercial | Free |
| Cell detection | Automatic, deep learning | Automatic, deep learning | Manual |
| Tissue classifiers | Yes | Yes | No |
| Measurements table | Yes | Yes | No |
| Formats | Many | Many | `.mrxs` |
| Scripting / plugins | Groovy, extensions | Modules | No |
| Live editing together | No | Not found | Yes |
| Follow / Present | No | Not found | Yes |
| Chat and sending work | No | Comments | Chat, messages, send anything |
| Undo past one change | Undo in the open image | Audit log | Put back a change, a row or a collection |
| Guests without an account | n/a | Not found | Yes |
| 3D serial sections | No | Registration, synced views | 3D block, live in 3D |

## 5. For the write-up

- Leave the analysis gaps out of scope on purpose, and say so: QuPath and
  HALO have spent years on them, and they aren't the research question.
- The collaboration and history are the research question, and they're what
  neither has. The QuPath vs HALO comparison in
  [background.md](background.md#viewerwholeslide-images) shows what those
  tools are measured on - analysis accuracy - which makes the difference plain.
- The cheapest gap to close: area and perimeter on hover or in the Saved row.
  Already in [todo.md](todo.md#12-ideas-from-the-reading).
- The next cheapest: more OpenSlide formats in the tiler.

## 6. Verification log

| Claim | How | Status |
| --- | --- | --- |
| QuPath 0.6 added InstanSeg, through an extension | [QuPath 0.6 docs](https://qupath.readthedocs.io/en/0.6/docs/deep/instanseg.html) | Checked |
| QuPath's latest is 0.7 | [GitHub releases](https://github.com/qupath/qupath/releases) | Checked |
| HALO Link invites people to view or change slides, comments and annotations, with role-based access | [Directory listing](https://www.medical-xprt.com/software/halo-link-collaborative-image-management-software-844942), not Indica's own docs | Partly checked |
| HALO Link has a Compliance add-on | [Indica news](https://indicalab.com/news/halo-link-compliance-add-on-promoting-best-practices-in-digital-pathology-laboratories/) | Checked |
| HALO Link shows Visiopharm annotations as a paid add-on | [Indica announcement](https://indicalab.com/?p=28915) | Checked |
| HALO Link has no live co-editing | Nothing found saying it does | Not checked - settle from Indica's HALO Link page or a demo before claiming it |
| The rest of QuPath's and HALO's features above | General knowledge of both | Not checked one by one - check against QuPath's docs and Indica's module pages before quoting any single one |
| What this project has | This repo's READMEs and docs | Checked |
