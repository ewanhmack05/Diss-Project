# image-viewer breakdown

The image-viewer is the part people actually use. It's a React app that
shows a whole-slide image you can pan and zoom, with tools for drawing
annotations, counting cells, measuring, rotating and adjusting the image -
on your own, or live with other people in a session.

React 19 · TypeScript · Vite · OpenLayers 10 (WebGL layers) ·
oidc-client-ts · SignalR client · Yjs · dnd-kit · Vitest · port 5173

Setup and the tool list are in
[image-viewer/README.md](../../image-viewer/README.md). This page explains
how it all fits together.

## Contents

1. [Where it sits](#1-where-it-sits)
2. [Folders](#2-folders)
3. [Start-up - the provider tree](#3-start-up---the-provider-tree)
4. [Signing in](#4-signing-in)
5. [Collections and invite links](#5-collections-and-invite-links)
6. [The map](#6-the-map)
7. [Drawing an annotation](#7-drawing-an-annotation)
8. [Counting cells](#8-counting-cells)
9. [The other tools](#9-the-other-tools)
10. [Saving - optimistic writes](#10-saving---optimistic-writes)
11. [The Saved lists](#11-the-saved-lists)
12. [Working together](#12-working-together)
13. [Panels and docking](#13-panels-and-docking)
14. [Events, toasts and popups](#14-events-toasts-and-popups)
15. [Tests](#15-tests)
16. [Known gaps](#16-known-gaps)
17. [Glossary](#17-glossary)

## 1. Where it sits

```mermaid
flowchart LR
  B["Browser<br/>image-viewer"]
  V["Vite dev server :5173<br/>https + proxy"]
  T["tiler :5095"]
  S["annotation-store :5252"]
  H["realtime-hub :5180"]
  K["Keycloak :8080"]
  B --> V
  V -- "/tiler" --> T
  V -- "/store" --> S
  V -- "/hub (WebSocket)" --> H
  V -- "/auth" --> K
```

Everything goes through the page's own address. Vite's dev server proxies
each prefix to its service ([vite.config.ts](../../image-viewer/vite.config.ts)),
so another machine on the LAN or VPN only needs to reach port 5173. The
services can stay on localhost.

The dev server runs **https** with a self-signed certificate. Sign-in uses
the browser's crypto, which only works on https or localhost, so without it
nobody connecting over the VPN could sign in. `npm run dev:http` skips it
for localhost-only use.

Of Keycloak, only signing in goes through
([keycloakPaths.ts](../../image-viewer/keycloakPaths.ts)). Its admin console
doesn't, or sharing the viewer would share that too.

**One bad row can't take the page down.** A saved row or live sketch that can't
be drawn is left out, and a toast says how many saved ones were. If the map or the 3D block does
throw, [ErrorBoundary.tsx](../../image-viewer/src/components/ErrorBoundary.tsx)
says so in its place with **Try again**, and the panels carry on.

What each service is for, from the viewer's side:

| Service          | Used for                           | If it's down                                 |
| ---------------- | ---------------------------------- | -------------------------------------------- |
| tiler            | Slide size and tiles               | No image                                     |
| annotation-store | Collections, everything saved      | Can't load or save - toasts say so           |
| realtime-hub     | Seeing other people live, presence | Works alone, shows "Offline", keeps retrying |
| Keycloak         | Signing in                         | Can't get past "Signing in…"                 |

## 2. Folders

```
src/
  index.tsx          entry - the slide it starts on, service URLs, which tools show
  App.tsx            the provider tree, then the shell: map, panels, docking, toolbar
  docs/              the documentation page (docs.html) - apart from the viewer, no sign-in
  newId.ts           UUIDs that work over plain http too
  interfaces/        Annotation, CellCount, ImageAdjustment, ImageSource
  context/           22 providers, one per concern (section 3)
  components/
    MapNode.tsx      the OpenLayers map and everything drawn on it (~1500 lines)
    open-layers/     map, view, tile layer, overview, scale bar, styles, GeoJSON
    annotation/      Draw tab (tool picker, name form), Groups tab (picking, groups) and Saved tab
    cell-count/      counter, saved counts, comparison/, shared/
    saved/           paging, search, filters - shared by both Saved lists
    realtime/        Collaboration panel, invite gate, sketches, shared text, autosave
    collections/     Collections panel - yours, sessions, shared ones, GeoJSON in and out
    gallery/         Gallery panel, ?slide= in the address, what a move would lose
    users/           Users tab, presence state, join with a code
    presence/        who's here, top left
    viewed-areas/    the overview's shroud - what you've viewed on this slide
    navigation/      zoom, one-screen arrows, and the panel rotation/ goes in - moves the map or the 3D camera
    rotation/ ruler/ adjustments/   one panel or section each, plus their maths
    toolbar/         toolbar, draggable panels, docking
    panel/           the parts every panel is built from - layout by dock state, header buttons, more and right-click menus, the grouped list, panel.css
    colour-picker/   wrapper round the vendored react-colour-palette
    toast/ dialog/   notifications and popups
  icons/             every fixed icon as an .svg file, and Icon.tsx to draw one
```

**Icons are files, not inline SVG.** Each one in `icons/` (`shapes/` for the
shape tools, `changes/` for the History list) draws in `currentColor` and
carries only a `viewBox`. A component imports it as text and hands it to
`Icon` with a size - `<Icon svg={pencilSvg} size={14} />`, after
`import pencilSvg from '../icons/pencil.svg?raw'` - so it takes the colour
of the text around it, hover included. The toolbar's own icons go through
`Toolbar.tsx` the same way. Only two SVGs stay inline, because they're drawn
from live values: `LinePreview` (the annotation's thickness, colour and
dashes) and the rotation dial. `icons/icons.test.ts` fails if any other
component draws an `<svg>` inline, or an icon file has no viewBox or a fixed
colour (only `roi.svg` keeps its cyan, the colour ROI boxes had before you
could pick one).

The pattern throughout: **maths and rules in a plain `.ts` file with tests
next to it, React in the `.tsx`**. `compare.ts`, `sharedFields.ts`,
`dock.ts`, `paging.ts`, `presence.ts` and so on can all be tested without a
browser or a map.

## 3. Start-up - the provider tree

[App.tsx](../../image-viewer/src/App.tsx) wraps the viewer in a stack of
React context providers. The order matters - each one can use the ones
above it.

```mermaid
flowchart TD
  T["Toast · Dialog · Event"] --> A["Auth<br/>nothing below renders until signed in"]
  A --> I["ImageViewer<br/>which slide, tiler URL"]
  I --> C["Collection<br/>which collection you're working in"]
  C --> G["InviteGate<br/>?invite= handled before the viewer opens"]
  G --> P["Presence<br/>who's online, always connected"]
  P --> R["Realtime<br/>the session's room, only in a session"]
  R --> S["AnnotationStore · AnnotationGroup · AnnotationSelect · CellCountStore<br/>load, save, mirror others' ops"]
  S --> D["CellCountDraw · Draw · Rotation · Ruler · Adjustments<br/>tool state"]
  D --> N["Toolbar · Navigation · Comparison · SharedCount"]
  N --> V["ViewerShell<br/>MapNode, panels, toolbar"]
```

| Provider                           | Holds                                                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Auth`                             | The signed-in user, `authFetch` (fetch with the token), sign out, switch user                                                                                                                           |
| `ImageViewer`                      | The slide id and tiler URL                                                                                                                                                                              |
| `Collection`                       | Your collections on this slide, which one is active, sessions, invites, roles                                                                                                                           |
| `Presence`                         | Everyone with an account, who's online and what they're doing                                                                                                                                           |
| `Realtime`                         | The SignalR connection to the session's room - see [realtime-hub.md](realtime-hub.md#10-viewer-side)                                                                                                    |
| `AnnotationStore`                  | Every annotation in the collection, plus the OpenLayers source they're drawn from. Bulk updates and deletes (each one change set, undone by restoring it), and the Saved list's filter the map draws by |
| `AnnotationGroup`                  | The collection's groups, and which groups and people are hidden on the map while the Groups tab's open                                                                                                  |
| `AnnotationSelect`                 | What's picked on the Groups tab, and box or lasso. Your own, not shared                                                                                                                                 |
| `CellCountStore`                   | Counts loaded so far (not all - see [section 11](#11-the-saved-lists))                                                                                                                                  |
| `Draw`                             | Selected shape tool, colour, thickness, line style, the shape waiting to be named, quick draw                                                                                                           |
| `CellCountDraw`                    | Whether you're counting, the tally, dot size, colour, ROI settings, the count waiting to be saved                                                                                                       |
| `SlideMap` | The map and the slide on it, and the 3D block while it's open (`block`), for the Navigation panel, the overview and viewed areas |
| `Rotation`, `Ruler`, `Adjustments` | Each tool's state. Adjustments also loads and saves presets                                                                                                                                             |
| `Toolbar`                          | Which panels are open and which tab each is on                                                                                                                                                          |
| `Navigation`                       | Follow and Present - whether your map should follow the host                                                                                                                                            |
| `Comparison`, `SharedCount`        | The two group counting modes                                                                                                                                                                            |
| `Toast`, `Dialog`, `Event`         | Notifications, popups, and the public `on` callback                                                                                                                                                     |

`MapNode` is the one place that holds the OpenLayers map, so tools that
need it (cell count undo) ring a counter in their context and
`MapNode` notices it went up - a "request bell" rather than calling the map
directly. The ruler doesn't need one: `MapNode` draws whichever measurement
the context says is shown.

## 4. Signing in

[AuthContext.tsx](../../image-viewer/src/context/AuthContext.tsx) uses
`oidc-client-ts` to sign in to Keycloak with the authorization code flow and
PKCE.

```mermaid
sequenceDiagram
  participant B as Browser
  participant V as Viewer
  participant K as Keycloak
  B->>V: open https://host:5173/?invite=abc
  V->>V: no user in sessionStorage
  V->>K: redirect to sign in (state = "?invite=abc")
  K-->>B: sign-in page
  B->>K: username + password
  K-->>V: redirect back with ?code=…&state=…
  V->>K: swap code for tokens
  K-->>V: access + refresh token
  V->>V: put "?invite=abc" back in the address
  Note over V: render the viewer
```

- **Nothing renders until there's a user.** Every request needs a token,
  so there's no point showing the viewer without one.
- **The address survives the trip.** Whatever was in the query string
  (an invite link's `?invite=`) is sent as the OIDC `state` and put back
  afterwards.
- **One tab, one person.** Tokens are kept in `sessionStorage`, so two tabs
  can be signed in as two people. "Switch user" signs in again asking which
  account - handy for testing a session alone.
- **Renewed in the background** with the refresh token. If that fails it tries
  again, 2 seconds later and then up to 30 apart
  ([renewal.ts](../../image-viewer/src/components/auth/renewal.ts)), unless you've been
  signed out elsewhere, when there's nothing to renew. Once the token's run out a bar
  says so with **Sign in again**. The page is left alone, so nothing you haven't saved
  goes until you press it.
- **A failed sign-in can be tried again.** The used code comes out of the address,
  and an invite link goes back in it
  ([signInAddress.ts](../../image-viewer/src/components/auth/signInAddress.ts)).
- **Code swapped once.** React runs effects twice in development, and a code
  can only be used once, so the first attempt is kept and shared.

`authFetch` adds `Authorization: Bearer …` to every annotation-store call.
The hub gets the token in the query string, since WebSockets can't send the
header.

## 5. Collections and invite links

[CollectionContext.tsx](../../image-viewer/src/context/CollectionContext.tsx)
decides where everything is read from and saved to.

- **On load** it calls `POST /collections/ensure` for your personal
  collection, then `GET /collections?slideId=` for everything else you're in.
- **Active collection.** Your own, unless you're in a session. Which one is
  active is kept in `sessionStorage` per slide, so a reload stays in the
  same session.
- **Room.** When the active collection is a session that hasn't ended, its
  id is the realtime room. Working alone there's no room at all and the
  viewer doesn't connect to it.
- **Your presets are yours.** They're kept against you, not a collection, so
  they're there on every slide. Sharing one puts a copy in the session, and
  saving one to the image puts a copy there for everyone who opens it. Either
  can be copied back to your own.
- **Role.** `canEdit` is false for viewers and in ended sessions. The stores
  check it before saving, so a viewer gets a "read only" toast rather than a 403.
- **Being taken out or the session ending** - someone in the room tells
  everyone to refetch, and if you're no longer in it (or it's ended) you get
  a popup and go back to your own collection.
- **Shared personal collections.** The owner can turn on "Let others view"
  for their own collection. It then comes back in everyone's
  `GET /collections` on that slide with `myRole: viewer`, so it opens the
  same way an ended session does - read-only. If they turn it off while
  you're looking, the next list load sends you back to your own with a popup.

### The Collections panel

[CollectionsPanel.tsx](../../image-viewer/src/components/collections/CollectionsPanel.tsx)
lists every collection you can see on the slide, each with how many
annotations and cell counts it has and when something was last added. It has
three tabs, kept in the panel itself so Present doesn't follow the host's:

- **On the map** - opens first. The collection you're in, whether new
  annotations save there, a bar and "N of M shown" with the biggest reason
  for the rest, and a chip per person and per group (plus **None** for
  ungrouped) to show or hide. Click toggles, double-click or Shift+Enter shows
  only that one, and right-click has the same and more (see
  [Right-click menus](#right-click-menus)).
  **Show all** also clears the open Saved list's search and filters. With the
  panel closed and something off the map, the Collections button has a dot.
  **Switch** goes to the Collections tab. Off chips are yours alone and last
  until you move collection. While this panel's open, annotations are drawn
  even with the Annotations panel closed. See [layers.md](../layers.md).
- **Collections** - three lists:
  - **Your own** - rename it, turn sharing on or off, export, import.
  - **Sessions** - the ones you host or joined, moved here from RealTime.
    Rejoin or view, rename one you host (until it ends), export, import (if you can edit and it hasn't ended),
    leave for good, or delete one you host once it's ended. Each row says
    when it started (or ended) and how many are in it. Live ones are listed;
    ended ones fold under **Ended (n)**, latest first, open while you're
    looking at one
    ([sessions.ts](../../image-viewer/src/components/collections/shared-collection/sessions.ts)).
  - **Shared with you** - other people's shared collections. View and
    export only.
- **History** - every change made in the collection you're in, newest first.
  See below.

When you're not in your own, the Collections and History tabs show which
one you are in, with the way back (**Back to mine**, **Rejoin** or
**Reopen**). On the map shows it in its own header instead. A quiet session
looked at read-only has no room, so nothing changed in it meanwhile comes
through live. Reopen and Rejoin load it all again (`reopened` in
CollectionContext, which each store's `reload` follows), since the collection
id doesn't change and nothing else would.

The counts reload whenever an annotation or cell count is added or deleted.

**Export** fetches `GET /collections/{id}/export` and writes a FeatureCollection
([collectionGeoJson.ts](../../image-viewer/src/components/collections/collectionGeoJson.ts)):
annotations as their line or polygon, cell counts as one MultiPoint of their
dots with each dot's colour alongside, and the ROI box and its colour in the
properties.
Each one's group is its `group` property, by name, and the file lists the
groups with their notes - `groups` for annotations, `cellCountGroups` for
counts. Coordinates are slide pixels from the top left with y going down - what
QuPath and most slide tools use - so y is flipped from the map's.

**Import** reads a file, shows what it found and what it can't use, then
sends everything to `POST /collections/{id}/import` in one go. Lines and
polygons become annotations (each part of a Multi- one on its own), points
become cell counts. Names and colours are taken from `label`/`name`/QuPath's
`classification` and `colour`/`color`. A file where nothing has y above 0
is taken to be in the map's own space already and isn't flipped. A `group`
puts it in the collection's group of that name, made if there isn't one, kept
apart for annotations and counts.

### One row's timeline

[ItemHistory.tsx](../../image-viewer/src/components/collections/history/ItemHistory.tsx)
is everything that's happened to one annotation or cell count, newest first,
under day headings, each change from and to. It opens from **History** on a
Saved row, in place of the list, and from a deleted row's name on a change in
the History tab - the only way to a row that isn't in a Saved list.

- **Anyone in the collection can look.** Editors get **Go back to this** on
  every version but the newest, which is marked **Now**. If the newest deleted
  it, that one can be gone back to as well, meaning how it was when deleted.
- **The next page is the confirm**, the same as a change in the History tab:
  what would change, from and to, or if it's deleted, what it'd come back as,
  from `GET .../history/{entryId}`. A line says it undoes every change since,
  whoever made it, and says so if the group it was in has gone.
- **Going back** is
  [useGoBackItem.ts](../../image-viewer/src/components/collections/history/useGoBackItem.ts).
  It sends the newest entry and the row the preview was worked out from, so if someone's changed it
  since it gets a 409, says so in a toast, and the timeline loads again with
  their change on it. Otherwise the answer goes through the same `addRestored`
  and `restoredOps` as a change set's restore, so it changes on the map and in
  the lists for everyone without loading anything.
- **A cell count keeps its dots.** The store's answer leaves them out, so
  `addRestored` keeps the ones already loaded, and `restoredOps` leaves `dots`
  off the update - a null would wipe them for everyone else.

The wording and paths are plain functions in
[itemVersions.ts](../../image-viewer/src/components/collections/history/itemVersions.ts).

### A whole collection back to a change

A change in the History tab has **Put whole collection back to here…** for
editors, on its right-click menu or its more button once it's open, from
[CollectionRollbackPanel.tsx](../../image-viewer/src/components/collections/history/CollectionRollbackPanel.tsx).
It asks the store what that would do and says so in plain lines ("3 annotations
go back how they were"), which is the confirm.

There can be too many rows to send to everyone, so nothing's sent per row. The
store answers with counts, every viewer loads the collection again, and everyone
else is told once with a `collection` op carrying `rolledBack` (`rollbackOp` in
[realtime.ts](../../image-viewer/src/components/realtime/realtime.ts)) - the hub
needed no change, since it passes a collection nudge on as it is. The annotation,
cell count and group contexts each have a `reload`, which clears what's marked
deleted and what's selected, and loads again. Everyone else gets a toast saying
someone did it. If someone's changed something since the preview it's a 409, and
the panel shows what it would do now.

### History - putting deletes back

How this fits with the store's change sets is in
[version-control.md](version-control.md).

[HistoryList.tsx](../../image-viewer/src/components/collections/history/HistoryList.tsx)
lists `GET /changesets?collectionId=` for the collection you're in, a page of
50 at a time with the Saved lists' pager (`useSavedPage` with path
`changesets`, and `GET /changesets/total` for the page count). It's kept
compact - one line a change, under day headings (Today, Yesterday, then the
date - `dayHeading` in savedDates). Above it, the Saved lists' **Filter**
popout (`SavedFilterMenu` with a Kind section, "Made by" and "When", and no
Notes), with `kinds` in `SavedFilters` sent as `kind`, and **Newest first /
Oldest first**, sent as `order` on the page only. Changing either goes back
to the first page. Each row:

- An icon for the kind of change (`changeKind` in
  [history.ts](../../image-viewer/src/components/collections/history/history.ts),
  drawn by `ChangeIcon`). A delete whose rows are still deleted gets a red
  bin, so what can be put back stands out; once it's back the bin goes grey.
- What it did - the change set's `what` read out (`changeLabel`):
  `delete annotations` with 2,140 still deleted is "Deleted 2,140
  annotations".
- Who, as initials, and the clock time. Hovering gives the name and the
  full date.

Clicking a row opens it
([HistoryDetail.tsx](../../image-viewer/src/components/collections/history/HistoryDetail.tsx)),
in place of the list, with a way back:

- Who, with their full name.
- When, to the second (`formatFullDate`), and how long ago (`timeAgo`).
- What's still deleted ("300 annotations still deleted", or "Already put
  back") - `restoreStatus`.
- The change set's id, shortened, with the whole id on hover.
- **What changed**
  ([ChangeList.tsx](../../image-viewer/src/components/collections/history/ChangeList.tsx)),
  loaded when it's opened from `GET /changesets/{id}/changes`, and turned
  into lines by [changes.ts](../../image-viewer/src/components/collections/history/changes.ts):
  each field from and to - "Label Region 4 -> Region 4 (checked)", nothing
  as _(empty)_, colours as swatches, groups by name, yes or no, an image
  adjustment's settings one by one. Rows that all went to the same thing are
  one line ("10 annotations", the colours they started as -> the one they
  went to). One row's name is said once at the top. What it deleted is named,
  and past the first 5 **Show all 60** opens
  [DeletedList.tsx](../../image-viewer/src/components/collections/history/DeletedList.tsx):
  every row, from `GET /changesets/{id}/deleted`, a page at a time with a
  search. An annotation or count opens its timeline, and Back comes back to the
  same page and search. Settings read as what they mean: "Access Not in it ->
  Can edit" under the name of whoever joined. A change from before history was
  kept says nothing was recorded for it.
- **Put back** and **Cancel**, for editors and the owner, when something's
  still deleted (`canRestore` - the one place that says who can, so it's one
  line to change if restore is narrowed to the author and the host). A line
  above says what happens, and that a group comes back with what was in
  it. This page is
  the confirm - there's no popup on top. **Put back** on a row's right-click
  menu does the same straight away. Viewers and guests get the same
  page without the buttons.

Put back calls `POST /changesets/{id}/restore` through
[useRestoreChangeSet.ts](../../image-viewer/src/components/collections/history/useRestoreChangeSet.ts).
annotation-store answers with the rows it put back, so nothing is loaded
again:

1. Groups, annotations and cell counts (without dots) go
   back into their contexts with each one's `addRestored`, which also clears
   them from the deleted ids, so the Saved lists show them again, and bumps
   the revisions so those lists refetch. Presets are loaded again. `changedAnnotations` - ones that
   were already there and went back how they were, like being put back in a
   group - replace the copy the annotation context has.
2. A label or notes that went back goes into any form that has that row open,
   keeping what's being typed there
   ([usePutText.ts](../../image-viewer/src/components/realtime/usePutText.ts)),
   before anyone's told.
3. Everyone else gets a create op per row and an update op for each changed
   annotation, count and group (`restoredOps` - groups first, so an annotation never arrives
   before its group). Shared presets are one nudge (`presetsOp`) to load them again.
   Receiving a create also clears that id from the other person's deleted
   ids.
4. A toast says what came back ("Put back 2,140 annotations"), or that
   someone else had already put it back. A failure is the usual
   `annotations:restored:error` toast.

The page stays open and says it's back, keeping the title it opened with.
If you move to another collection while it's on its way, the rows aren't put
in the new one's lists. The list reloads after a restore - the restore is a
change of its own ("Put back a change"). What's picked on the Groups tab
forgets anything deleted, so putting it back later doesn't pick it again.

### The invite gate

[InviteGate.tsx](../../image-viewer/src/components/realtime/InviteGate.tsx)
sits above the realtime providers. If the address has `?invite=code` it:

1. fetches `GET /invites/{code}` and shows a card - which session, who's
   hosting, what role you'll get, who's already in it
2. on Join, calls `POST /invites/{code}/accept` and makes that session
   active
3. if it's expired, stopped or ended, says which
4. takes `?invite=` out of the address so a reload doesn't ask again

Working alone, **Join with a code** in the Collaboration tab takes either the code
or the whole link and brings up the same card over the viewer.

The server side is in
[annotation-store.md](annotation-store.md#6-invite-links).

## 6. The map

### Building it

[OpenLayers.ts](../../image-viewer/src/components/open-layers/OpenLayers.ts)
builds the map once the slide's size has come back from the tiler:

- **Pixel projection.** A slide has no geography, so the map's coordinates
  are the slide's own level-0 pixels, with y flipped (OpenLayers' y goes
  up). Annotations are saved in these coordinates.
- **Zoomify tile source** on a `WebGLTileLayer`. Its tiers match the
  tiler's exactly - see [tiler.md](tiler.md#4-tiers---the-zoom-ladder).
- **Zoom ladder.** Zoom is limited to the same tiers, so you can't zoom past
  full resolution or out past the whole slide.
- **No pan limit.** You can pan past the slide's edge, because annotations
  can be drawn outside it.
- **Overview map** top right, with its own copy of the tile layer (layers
  can't be shared between maps), a viewport box that never shrinks below a
  few pixels, and a status bar showing magnification (x1, x40). The bar's
  above the map so its buttons stay put when the map grows on hover. The eye
  button puts a shroud over what you haven't viewed - see
  [viewed-areas.md](../viewed-areas.md). On a volume it shows the slice you're
  on. In 3D the map is still there under the block, and only its overview comes out on
  top (`map-node--under`). `depth/BlockOverview.tsx` draws what the camera can see on
  it, and moves the camera when it's pressed.
- **Scale bar** bottom right, in µm or mm (or pixels on slides with no
  microns per pixel), always a round number.
- `preload: Infinity` on the tile layer, so blurry lower-res tiles fill in
  while sharper ones load rather than leaving white gaps.
- **Built once.** Another slide goes on the same map through `showSlide`:
  new tile sources and a new view for the main map and the overview, the
  zoom label and scale bar moved onto it, and nothing else rebuilt - see
  [gallery.md](../gallery.md#moving-to-another-slide).
- **Covered until the slide's there.** The new slide's annotations can arrive before
  its details do, so "Opening 003…" goes over the old picture and keeps the tools off
  it. If it can't be loaded it says why, with **Try again**
  ([slideDetails.ts](../../image-viewer/src/components/open-layers/slideDetails.ts)).
- **`?v=` on every tile**, with what the tiler says that slide's files are, so a slide
  that's been replaced isn't drawn from tiles the browser kept
  ([tileQuery.ts](../../image-viewer/src/components/open-layers/tileQuery.ts)). The
  map, message previews and 3D all ask the same way, so each can use what another's
  fetched.

### What's drawn on it

[MapNode.tsx](../../image-viewer/src/components/MapNode.tsx) adds every
layer and keeps them in step with the contexts. Big sets of features go on
WebGL layers; small ones that need things WebGL can't do (text, a shape at a
line's end, style functions) stay on canvas. Saved annotations and their
arrowheads are drawn by our own WebGL layer
([AnnotationLayer.ts](../../image-viewer/src/components/open-layers/AnnotationLayer.ts),
see [rendering.md](../rendering.md#our-own-webgl-layer---2026-12-09)), and
only with `?renderer=webgl`, or without WebGL2, by the two OpenLayers layers
in the table.

| Layer                             | Renderer | Shows                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slide tiles                       | WebGL    | The image. Brightness, contrast, gamma and colour gains run in its shader                                                                                                                                                                                                                                            |
| Saved annotations                 | WebGL    | Every annotation in the collection - minus hidden groups and people, and anything the open Saved list's search and filters leave out. Drawn with less detail zoomed out ([LessDetail.ts](../../image-viewer/src/components/open-layers/LessDetail.ts), see [rendering.md](../rendering.md#less-detail-zoomed-out---2026-10-25)) |
| Selected annotations              | Canvas   | A teal halo round what's picked on the Groups tab                                                                                                                                                                                                                                                                    |
| Arrowheads                        | Canvas   | The heads of arrow annotations - only with `?renderer=webgl`, ours draws them otherwise                                                                                                                                                                                                                              |
| Viewed annotation                 | Canvas   | A halo round the one picked with View on map                                                                                                                                                                                                                                                                         |
| Draw                              | Canvas   | The shape being drawn or waiting to be named                                                                                                                                                                                                                                                                         |
| Cell count dots, ROI              | WebGL    | Your live count                                                                                                                                                                                                                                                                                                      |
| Viewed dots, viewed ROI           | WebGL    | A saved count picked with View                                                                                                                                                                                                                                                                                       |
| Shared dots                       | WebGL    | Everyone's dots in a shared count                                                                                                                                                                                                                                                                                    |
| Double counts, comparison results | Canvas   | Rings round problem cells                                                                                                                                                                                                                                                                                            |
| Ruler                             | Canvas   | Your measurement and its label                                                                                                                                                                                                                                                                                       |
| Remote sketches, rulers, counts   | Canvas   | What other people are part way through                                                                                                                                                                                                                                                                               |
| Remote viewports                  | Canvas   | Coloured boxes where other people are looking, on both maps                                                                                                                                                                                                                                                          |

Layers for a tool are hidden while its panel is closed - saved annotations
show while either Annotations or Collections is open. Closing a panel
also drops anything picked with View on map, so it doesn't come back on
reopening.

The measured limits (smooth to ~10k annotations, dots fine to 450k+) and
why are in [rendering.md](../rendering.md).

The annotations layer is kept in step by `showAnnotations`
([annotationFeatures.ts](../../image-viewer/src/components/open-layers/annotationFeatures.ts)),
which adds and removes only what's different, so hiding a group, searching or
someone else's edit leaves everything else as it was. See
[rendering.md](../rendering.md#our-own-webgl-layer---2026-12-09).

### Hovering an annotation

[AnnotationHover.tsx](../../image-viewer/src/components/annotation/AnnotationHover.tsx)
shows a box by the pointer with the annotation's label, area and perimeter
(length for a line), group, and the same details as its open Saved row - both
come from `annotationFacts`. Sizes are in microns, or pixels when the slide
doesn't give a pixel size. Where shapes overlap the smallest wins, the same as
a click on the Select tab.

It shows whenever saved annotations do, but not while a shape tool or the Ruler
is on, during a cell count, while the map's moving, or on touch. Notes past six
lines are cut off - the Saved tab has all of them.

With no tool on, a click goes to the annotation on the Saved tab - its group
opened on the right page (`placeOf`), its row open and scrolled to - opening
the panel if it's shut. On the Groups tab a click still picks, and while a new
shape is waiting for its name it does nothing.

### Coordinates and GeoJSON

[GeoJSON.ts](../../image-viewer/src/components/open-layers/GeoJSON.ts)
turns an OpenLayers feature into a GeoJSON string and back, using
OpenLayers' own GeoJSON format. GeoJSON has no circles, so the circle tool
draws a 50-sided polygon and the rectangle tool a box polygon
([Tools.ts](../../image-viewer/src/components/annotation/Tools.ts)) - every
shape is a plain line or polygon by the time it's saved. That string is what
goes in annotation-store's `GeoJson` column, with coordinates rounded to a
tenth of a slide pixel (`CoordinateDecimals`) - full doubles nearly doubled
what the map loads, and a tenth of a pixel never shows. The store rounds
anything else saved the same way.

## 7. Drawing an annotation

```mermaid
sequenceDiagram
  participant U as You
  participant M as MapNode
  participant D as DrawContext
  participant F as AddAnnotationForm
  participant A as AnnotationStoreContext
  U->>M: pick a shape tool, drag on the map
  M-->>M: live sketch sent to the hub (≤10/sec)
  U->>M: finish the shape
  M->>D: pending = { feature, shape, … }
  D->>F: name form opens
  Note over M: shape can be dragged (Translate)<br/>others see it waiting
  U->>F: label, group, colour, Save
  F->>A: addAnnotation(…)
  A-->>A: add locally, send op, POST
```

- **Six shapes** - line, freehand, polygon, arrow, rectangle, circle - each
  an OpenLayers `Draw` interaction, with thickness, solid or dashed, and a
  colour from the palette or a custom one.
- **Fingers and pens.** One finger or a pen draws every shape but the polygon
  in a single drag; a polygon's corners are tapped in and a drag pans. Two
  fingers pan and zoom, whatever tool's on - a second one landing part way
  through a shape throws the shape away and moves the map. While a pen's down
  other touches are palms and ignored, and it takes over from one that landed
  first
  ([OneFinger.ts](../../image-viewer/src/components/open-layers/OneFinger.ts)).
  It's round the ruler, the box and lasso, and moving an unnamed shape too.
  A mouse still clicks twice for a two-point shape, or drags with Shift.
- **The arrowhead follows the sketch** while drawing, not just when done.
- **Naming.** Finishing opens a form for its label, notes, group and colour.
  While it's open the shape can be dragged to move it before saving.
- **Quick draw** skips the form - every shape drawn while it's on saves
  straight away with a set label, notes and group. On a volume they go on the
  slice they're drawn on.
- **The group box**, on both, suggests the ones there are; a name that isn't one
  yet is made when the shape saves
  ([groupNamed.ts](../../image-viewer/src/components/annotation/groupNamed.ts)),
  once, however fast they're drawn. If it can't be made the shape still saves,
  in no group.
- **Drawing is paused** while the Annotations panel is closed, while a shape
  waits to be named, and while you're counting cells, so one click only
  ever means one thing.
- **Editing.** In the Saved tab, opening an annotation shows its label,
  notes and colour. Label and notes are shared text - see
  [realtime-hub.md](realtime-hub.md#7-two-people-typing-in-the-same-box) -
  and everything autosaves a second after you stop (`TEXT_SAVE_MS` in
  [autosave.ts](../../image-viewer/src/components/realtime/autosave.ts)). You
  only save what you typed - someone else's in the same box is theirs to save
  ([useSharedText.ts](../../image-viewer/src/components/realtime/useSharedText.ts)
  and what's behind it, in
  [version-control.md](version-control.md#labels-and-notes)).
  Colour changes show live on the map as you drag the picker. Every save
  while the form's open goes in one change set, so the History tab shows
  one row for the whole edit (see
  [version-control.md](version-control.md#3-change-sets)).

### The Groups tab - many at once

[SelectTab.tsx](../../image-viewer/src/components/annotation/Select/SelectTab.tsx)
picks annotations on the map to change together. The map side is
[useMapSelection.ts](../../image-viewer/src/components/annotation/Select/useMapSelection.ts),
which MapNode calls; what's picked is in `AnnotationSelectContext`, your own
and not shared.

- **Picking.** Drag a box (OpenLayers' `DragBox`) or draw a lasso (a
  freehand `Draw`) - everything _fully_ inside it is picked
  ([selection.ts](../../image-viewer/src/components/annotation/Select/selection.ts)).
  Shift adds to what's picked. Clicking a shape puts it in or takes it out,
  the smallest one under the click winning. Esc or clicking empty space
  clears. Picked shapes get a teal halo on a canvas layer under the
  annotations. Only while the tab's open and you're not counting cells.
  The Saved tab has a pick box on each row too, and picks carry between
  Select and Saved; they clear on Draw, closing the panel or losing edit.
- **The bulk bar** ([PickedActions.tsx](../../image-viewer/src/components/annotation/Select/PickedActions.tsx))
  sits at the foot of Select and Saved once anything's picked: Group and
  Recolour, with Send, taking them out of their groups, clearing and Delete
  in its menu.
- **Recolour** and **group** go to `PUT /annotations/bulk` in one request,
  with an update op per annotation for everyone else. On first change wins,
  any someone else changed first are left as they are, and a card says how
  many, with **Use mine for those**.
- **Delete** asks first, then takes them off the map and sends the delete
  straight away, every batch with the same `Change-Set-Id`
  ([bulk.ts](../../image-viewer/src/components/annotation/bulk.ts)), so
  annotation-store keeps it as one change set. Nothing's removed there, only
  hidden. The Undo toast (8s) restores that change set
  (`POST /changesets/{id}/restore`) once the delete has landed, then puts
  them back on the map and sends a create op each - same ids and authors.
  After the toast's gone it can be put back from the Collections panel's
  [History](#history---putting-deletes-back) tab. See
  [annotation-store.md](annotation-store.md#11-history-and-change-sets).
- **Groups** (`AnnotationGroupContext`) - named sets of annotations in the
  collection, one level. On this tab, about what's picked: **Pick a group…**
  (by All and Clear) picks a group's annotations that are on the map, and the
  **Group** section makes a new one from what's picked, adds what's picked to
  one (**Add to a group…**, counting only those not already in it), or takes
  them out of their groups. Everything else about a group is its page
  ([GroupPage.tsx](../../image-viewer/src/components/annotation/Select/GroupPage.tsx)),
  opened by right-clicking its chip on the Collections panel's On the map tab
  ("Open group"): rename it, notes (saved as you type), **Select on map**
  (opens this tab, brought to the front, with its shown annotations picked),
  **Send**, recolour everything in it, merge it into another group, delete
  its annotations (with Undo), or delete the group and keep them. Viewers see
  the name and notes and can send it. Group changes go out as
  `annotationGroup` ops. The Saved list's filter has a **Group** section too -
  any of the groups, and **No group** - sent as `group`.
- **Editors only.** Viewers don't get this tab - the Annotations panel shows
  them Saved, and groups are on the On the map tab for everyone.
- **Leaving clears what's picked** - closing the panel, another tab, or losing
  edit. `useClearPickedOnLeave` in the viewer shell watches for it, rather
  than the tab clearing as it unmounts: React mounts twice in development,
  and Select on map picks just before the tab opens, so an unmount clear threw
  that pick away.
- **Showing and hiding** people and groups is on the Collections panel's
  [On the map](#the-collections-panel) tab, kept in `LayersContext`. One
  check, `isShown` in
  [layers.ts](../../image-viewer/src/components/collections/map/layers.ts),
  decides what's on the map for MapNode and what **All** picks here, so the
  two can't disagree. Hiding something on that tab takes it out of what's
  picked here. Leaving this tab no longer shows everything again - that's on
  moving collection now.

## 8. Counting cells

A cell count is a tally of clicks, one per cell. Its state is in
[CellCountDrawContext.tsx](../../image-viewer/src/context/CellCountDrawContext.tsx);
the clicking itself is in `MapNode`.

```mermaid
stateDiagram-v2
  [*] --> Setup
  Setup --> PlacingROI: Start, with ROI
  Setup --> Counting: Start, no ROI
  PlacingROI --> Counting: Confirm box
  PlacingROI --> Setup: Cancel
  Counting --> Saving: Stop
  Saving --> Setup: Save or discard
  Counting --> Setup: Discard
```

- **Before starting** you pick whether clicks drop a visible dot ("with
  annotation") and whether to limit counting to a box ("with ROI"). Both are
  locked once counting starts, since they change what a click does.
- **The ROI box** is a fixed size in microns (500µm by default), in a colour
  picked beside the size - set before starting, like the size. It can be
  dragged into place, and clicks only start counting once it's confirmed -
  otherwise placing it would count as clicks. Clicks outside it are refused
  with a toast.
- **The box's colour is saved in its GeoJSON**, as a `colour` property
  ([roiBox.ts](../../image-viewer/src/components/cell-count/roiBox.ts)), so
  it goes wherever the box does: the saved count, someone joining a shared
  count or comparison, people watching a count presented, and messages. The
  store and hub pass it on as it is. A box saved without one is cyan, as they
  all were before.
- **Each dot keeps its own colour**, so changing colour mid-count works as
  categories.
- **Undo and redo** with buttons or Z and Y. Every click goes on a history
  stack (the dot, or null if dots are off); a new click after undoing clears
  redo.
- **Stopping** freezes the count into a save form with the dots, ROI box,
  location (the view or box centre) and dot size. Saving goes to
  annotation-store like an annotation.
- **Viewing a saved count** fetches its dots (lists don't have them - see
  [section 11](#11-the-saved-lists)), draws them and the box on their own
  layers, and fits the map to them. A big count's dots share features
  (`dotFeatures` in `CellCountDots.ts`), at most 2,000 runs of them.

Comparison counts and shared counts reuse the same counter with extra rules
on top - see
[realtime-hub.md](realtime-hub.md#8-comparison-count). The matching
([compare.ts](../../image-viewer/src/components/cell-count/comparison/compare.ts))
and double-count check
([sharedCount.ts](../../image-viewer/src/components/cell-count/shared/sharedCount.ts))
happen in the viewer. If your connection goes during a shared count, everyone's dots so
far go on the save form as an ordinary count.

## 9. The other tools

| Tool                  | How it works                                                                                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Navigation**        | Zoom, rotation, and arrows that pan exactly one screen (`screenStep`), less the toolbar and docked panels (`visibleSize`). Quick presses count from where the last was going. It moves whichever `useNavigator` gives it: the map in 2D, or the block's camera in 3D, both as a `Navigator`. The sums for the camera are in `depth/blockView.ts`, checked against three.js's own camera. Rotation is a dial and buttons, plus OpenLayers' own Alt+Shift+drag and pinch. Map and panel stay in sync both ways, compared with a small tolerance so they don't fight over rounding.                                    |
| **Ruler**             | A two-point line `Draw`. Distance in µm using the slide's microns per pixel, or pixels without. One line on the map at a time; the panel keeps the last 10 on this slide under Recent, and any of them can be put back on the map. Right-click one to zoom to it, copy it or convert it to an annotation. Closing the panel takes the line off; moving slide clears the list. |
| **Image adjustments** | Brightness, contrast, gamma and red/green/blue gain. Sliders update WebGL style variables on the tile layer - no shader rebuild, so dragging is smooth. Settings can be saved as named presets, yours on every slide, and an editor can share a copy with the session (`AdjustmentsContext`). Right-click a slider to put back just that one or its group, or a preset to copy, rename, update or delete it. Everyone else hears through a `collection` op and loads the list again. |
| **Fullscreen**        | The browser's Fullscreen API.                                                                                                                                                                                               |
| **RealTime**          | Session and Users tabs - see [section 12](#12-working-together).                                                                                                                                                            |
| **Collections**       | Yours, your sessions and other people's shared ones, GeoJSON export and import - see [section 5](#the-collections-panel).                                                                                                   |
| **Gallery**           | Every slide the tiler has, as cards or a filmstrip, and moving between them without a reload - see [gallery.md](../gallery.md).                                                                                             |

Which tools show is set by `index.tsx`'s `tools` list.

## 10. Saving - optimistic writes

[AnnotationStoreContext.tsx](../../image-viewer/src/context/AnnotationStoreContext.tsx)
and `CellCountStoreContext` save the same way:

```mermaid
flowchart LR
  A["addAnnotation"] --> B{"canEdit?<br/>collection loaded?"}
  B -- no --> X["kept in a toast"]
  B -- yes --> C["add to local state<br/>(shows straight away)"]
  C --> D["emit annotation:created"]
  C --> E["sendOp to hub<br/>(others see it)"]
  C --> F["POST to annotation-store"]
  F -- fails --> G["taken off here and for everyone,<br/>kept in a toast to try again"]
  F --> H["revision + 1<br/>(Saved list refetches)"]
```

- **Shown before it's saved, put back if it isn't.** The UI doesn't wait for
  the server. If annotation-store turns a save down, the store context puts
  it back how the store has it and sends that to everyone who was told -
  a new annotation or count comes off again, a delete comes back, a colour,
  group or slices go back to what was stored. `undoOp` in
  [failedSave.ts](../../image-viewer/src/components/realtime/failedSave.ts)
  works out the op; it goes through the same `applyOp` as anyone else's.
  - Something new is kept in a toast that stays up
    ([unsaved.ts](../../image-viewer/src/components/realtime/unsaved.ts)): **Try again**,
    **Save to my own collection** or **Discard**. A reload loses it.
  - A form's last save, as it closes, has nowhere left to try again from. What's stored
    goes back on screen, with **Try again** and **Discard** in a toast.
  - A bulk delete that half went in restores its change set, so it's all or
    nothing, the same as Undo. If the restore fails too, they stay off the map
    and a toast says so, with **Try again**.
  - A bulk change goes back only for the batches that were turned down.
  - Text being typed stays as typed - the form still has it and its next
    save tries again. A cell count's figures are the same, and weren't sent
    to anyone before the save.
  - A delete turned down with 404 was already gone, so there's no toast.
  - A failed save no longer marks the store as errored, so the Saved list
    keeps working.
- **The op goes out before the save**, to keep the delay down for everyone
  else. The id is made in the browser (`newId()`) so the op and the saved
  row match. A label or notes is the exception: everyone with the form open can
  see it already, so its op goes once it's saved, and what anyone's heard is
  always what's stored. In a first change wins session a colour, group or slices
  wait for the save too. Something new or deleted never does.

### Catching up

Because ops go out before the save, and the hub doesn't replay them, what's on
screen can end up different from what's stored. `CatchUp` in
[catchUp.ts](../../image-viewer/src/components/realtime/catchUp.ts) works out when:

- **You were disconnected**, so missed whatever was sent meanwhile.
- **Someone left within a minute of changing something**, so it may never have
  been saved, or put back.
- **Someone changed something while they were disconnected.** Nobody was told, so
  they say so once they're back (`missedOp`).
- **One went missing, or came out of order.** The hub numbers them, and `OpOrder` waits 5
  seconds for a gap to fill. An older change to something never goes over a newer one.

3 to 8 seconds later, spread out so a room doesn't all do it at once,
everyone affected loads the list again quietly. No loading state, no toast, and open
forms stay open unless what they're editing isn't there any more. It's about 10
seconds from start to finish.

People carry on editing while it loads, so
[quietLoad.ts](../../image-viewer/src/components/realtime/quietLoad.ts) waits for
your own saves, then compares with the list as it was 2 seconds before it asked.
Anything that's changed since is left alone, as it may not have been saved when
the store answered. Rows that are the same keep the same object, so the map
only draws what's different. If the load fails nothing's said, and the next one
tries again.
- **Other people's ops** come in through `onOp` and go through `applyOp`
  (add, merge or remove), with no toast - those are for your own actions.
- **Deleted ids are remembered.** An edit form closing because its
  annotation was deleted still flushes its last autosave, which has to be
  dropped rather than sent to something that's gone.
- **Updates send label, notes and colour together**, because
  annotation-store's `PUT` replaces all three - with the colour it started
  from (`wasColour`), so the store can tell a colour change from one that's
  just along for the ride.
- **Two people changing the same thing.** In a session on first change wins
  the op goes out after the save instead, saves to one annotation or group
  go one at a time, and a save turned down (409) shows theirs and a card -
  "Bob Hughes changed the colour of Region 4 just now, before your change
  got there" - with **Use mine** and **Keep theirs**. Each item's colour,
  group, name and notes as the store last had them are kept to send as the
  was. See
  [version-control.md](version-control.md#8-two-people-changing-the-same-thing)
  and [editPolicy.ts](../../image-viewer/src/components/realtime/editPolicy.ts).
- **Bulk changes** from the Groups tab go in one request
  (`PUT /annotations/bulk`), with an op per annotation for everyone else. A
  bulk delete is shown and sent straight away, and Undo restores it - see
  [the Groups tab](#the-groups-tab---many-at-once).
- **Only for the collection it started in.** An Undo, a retry or a restore can finish
  after you've moved to another, so it's saved but doesn't touch what's open now or
  tell that room
  ([useOpenCollection.ts](../../image-viewer/src/components/realtime/useOpenCollection.ts)).

`newId()` uses `crypto.randomUUID()` where it exists and builds a v4 UUID
from `getRandomValues` where it doesn't (plain http from another machine).

## 11. The Saved lists

The annotations list is made from the map's copy, which has every annotation.
Cell counts aren't all loaded, so theirs comes from annotation-store. The
shared code is in
[components/saved/](../../image-viewer/src/components/saved).

Both used to fetch the newest 50 and then group those, so an older group of
132 could show one row, or be pages away. Now:

- **Every group is listed**, empty ones too, folded to begin with and with its
  full count. Ungrouped is last. With only one to show, it starts open.
- **Each group has its own pages** of 50 (`SAVED_PAGE_SIZE`), so opening one
  shows everything in it and nothing moves to another page.
- **A group's name stays at the top** while its rows scroll, so a long one can
  be folded from anywhere in it.
- **A search or filter** leaves only the groups with matches, opens them, and
  their counts become the number of matches.
- What's open and which page each is on are kept through Edit and History.

Annotations are grouped by `savedSections` in
[sections.ts](../../image-viewer/src/components/annotation/Saved/sections.ts).
For cell counts, `GET /cellcounts/groups` says how many match in each group
(`useGroupCounts`), and each open group fetches its own page
([CountGroupRows.tsx](../../image-viewer/src/components/cell-count/Saved/CountGroupRows.tsx)).
A folded group fetches nothing.

- **Grouped the same way** with
  [GroupedList.tsx](../../image-viewer/src/components/panel/GroupedList.tsx):
  each group folds, Ungrouped comes last, and a group's swatch is the colour
  most of its items use (`mostUsedColour` in `grouping.ts`). Every row and
  group has the same two slots, an eye and a more menu, so they line up. An
  annotation group's eye hides it on the map (the same as its chip on the On
  the map tab); a row's crosshair views it. A count's eye shows it on the map,
  one at a time, so count groups have none. The eye beside the annotations
  search hides every group in the list, or shows them all again once none are
  on - searched or filtered, just the groups still listed (`toggledAll` in
  `layers.ts`). Viewing or editing one in a hidden group shows just that one,
  and it goes again once you stop.
- **Right-click a row** for the same menu as its more button, at the pointer:
  Edit, Add to group (or Move to another group and Take out), History, Send
  and Delete, and for annotations Recolour and Draw another like this. See
  [Right-click menus](#right-click-menus).
- **Cell count search and filters run on the server**, across every row, not
  just the page. Typing waits 250ms after the last key before asking.
- **Filters** - who saved it, shape, colour (palette colours or Custom),
  group (or No group), has notes, has an ROI, date range. The Filter button
  shows how many are on.
- **The tab's count follows the list.** While the Saved tab is open its
  label is the list's own count - so it follows the search and filters, and
  says `Saved (0)` when they find nothing. On other tabs it's the whole
  collection's.
- **The map follows the list too.** While the annotations Saved tab is open,
  the map only draws what its search and filters let through
  (`mapFilter` in `AnnotationStoreContext`, checked with the same `passes`
  and `matchesSearch`). Leaving the tab draws everything again.
- **Live changes merge into a page of cell counts** (`mergePage`) until the next fetch:
  an edit shows straight away, a delete drops out, and something new goes to
  the top of page 1 if it passes the filters (and there's no search, since
  whether that matches is the server's call).
- **Refetch on `revision`.** The stores bump it each time a create or delete
  settles, and a burst of them turns into one refetch.
- **Deletes come off the tab's count straight away.** Each fetched total
  remembers the revision it was made at. A bulk annotation delete that was
  sent after that is taken off until a fetch arrives that already leaves it
  out - so nothing's taken off twice.
- **Page kept in range.** Deleting the last row on a group's last page moves you
  back a page rather than leaving you on an empty one.

### Annotations vs cell counts

The map loads **every annotation**, so all of them can be drawn, and the list
uses the same copy. Cell counts aren't drawn unless you View one, so
`CellCountStoreContext` only loads the newest (for the counter's "Recent"
card) plus whatever pages you go through. List rows come **without dots**,
with a colour and placed-by summary instead. Dots load only for the count on
the map, fetched by id if it isn't loaded (e.g. following a host who's
viewing one you've never paged to).

Both **Groups** tabs are built the same way, on
[GroupManager.tsx](../../image-viewer/src/components/panel/GroupManager.tsx):
what's picked at the top, then every group (Ungrouped last) with its swatch,
how many are in it, an eye and a menu - Add picked, only this one on the
map, Send, Rename (in place), Notes and more (the group's own page) and Delete,
with Pick these for annotations and Merge into for cell counts. Opening a group
lists what's in it, each with a button to take it out, and a lookup to find
more to add. A new group is made from what's picked, or empty.

- **Annotations** are picked on the map, by box or lasso. A group's eye hides
  it on the map, the same as its chip on the On the map tab.
- **Cell counts** are picked with the boxes in Saved - the panel keeps the
  picks, so they carry to the Groups tab, and New clears them. A group's eye
  draws every count in it at once (`shownGroups` in `CellCountStoreContext`):
  it pages the group's counts 500 at a time, then fetches their dots four at a
  time, as the list leaves dots out. The map keeps each count's dots and only
  redraws one whose dots change
  ([shownCounts.ts](../../image-viewer/src/components/cell-count-map/shownCounts.ts)).
  Yours alone, and cleared when you move collection. A group's right-click menu
  in Saved draws it too, which view only people can use.

## 12. Working together

Three providers deal with other people. The hub side is in
[realtime-hub.md](realtime-hub.md).

| Provider     | Connection              | What for                                                                      |
| ------------ | ----------------------- | ----------------------------------------------------------------------------- |
| `Presence`   | Its own, the whole time | The Users tab: everyone with an account, who's online, what they're doing     |
| `Realtime`   | Only in a session       | The room: viewports, sketches, ops, shared text, comparison and shared counts |
| `Navigation` | Uses `Realtime`         | Follow and Present                                                            |

### The Collaboration panel

[RealTimePanel.tsx](../../image-viewer/src/components/realtime/RealTimePanel.tsx)
shows one of four things on its Session tab, kept to what you reach for
during a session:

- **Working alone** - start a session, or join with a code. Rejoining one
  you're already in is in the Collections panel. Starting one picks how many
  editors a link lets in and "when two people change the same thing" - last
  change wins or first change wins - starting from the viewer's
  `maxEditors` and `editPolicy` options in `index.tsx`. It also picks whether
  the host sees what people have viewed (off to start with, see
  [viewed-areas.md](../viewed-areas.md#the-reviewers-view)). None can change
  once it's started; Settings says what they are. It's named for the host and
  when it started on their clock ("Bob Hughes's session, 17 Nov 14:05"), so
  two are never the same - annotation-store's own default has no date, as it
  doesn't know the host's time zone.
- **Hosting** - the quick controls: the invite link and code to copy, making
  a (new) link, a line saying what it lets people do with **Change** (which
  opens Settings), navigation, and ending the session. Ending one that
  nothing happened in - nothing drawn or counted, nobody else in it, nothing
  said in its chat - deletes it rather than keep an empty row forever; the
  confirm says so first ([useEndSession.ts](../../image-viewer/src/components/realtime/useEndSession.ts)).
  It's checked against a fresh list before and after ending, so anything
  added in between keeps it, and a chat messaging couldn't answer for counts
  as something said. Ending an older one from the Collections tab does the
  same.
- **Joined** - what the host has everyone doing, and leaving.
- **Ended** - read-only, to look back at.

The other tabs:

- **Active** (in a session) - for the host, Ask people to…; everyone
  in the session once, whoever's here first (`sessionPeople` in
  [activeUsers.ts](../../image-viewer/src/components/realtime/activeUsers.ts)),
  with a menu for going to where they're looking, messaging them and the
  host's role changes and remove; and any guests.
- **Settings** (the host, while the session's live) - who the link lets in
  as, when it runs out, stopping it, and what was fixed when the session
  started (editors through the link, and when two people change the same
  thing). The link's two parts share `useSessionInvite` in
  [SessionInvite.tsx](../../image-viewer/src/components/realtime/SessionInvite.tsx).
- **Users** - everyone in Keycloak, online first. The host can invite
  anyone online on the same slide - they get a popup with the invite card.
  Presence messages can arrive out of order, so `presence.ts` only takes
  something newer than what it has.

### Navigation modes

[NavigationContext.tsx](../../image-viewer/src/context/NavigationContext.tsx):

- **Free** - everyone moves on their own. Other people's viewports show as
  coloured boxes on the main map and the overview.
- **Follow** - your map follows the host's, fitted to your screen. Moving it
  yourself breaks away; the Follow button by the presence list puts you
  back.
- **Present** - like Follow, but you can't break away (pan and zoom are
  turned off), and you also get the host's open panels, the tab each is on,
  the annotation or count they're viewing, and their image adjustments.
  Your own adjustments come back when it ends. Panels and tabs you're busy
  in (part way through drawing or counting) catch up once you're done.

Nobody's viewport box is drawn in Follow or Present, for the host either -
everyone's in the same place. The same goes for cameras, cuts and boxes in
the 3D view. Break away from Follow and they come back.

The host can also **ask** everyone, or one person, to look where they are or
open a panel. It comes up as a toast with Go / Not now.

**Going to someone** from their menu is `goTo`, the same as Go on that toast:
their view and slice in 2D, or into 3D to their camera if they're in it. Someone
in two tabs has a name over the slide for each, and each goes to its own.

On a **volume** the viewport carries the slice (`z`), so all of this works in
depth too:

- Follow and Present put you on the host's slice as well as their view.
  Stepping slices yourself breaks Follow, like panning; in Present the
  Depth tab's slice controls are off and you're held on the host's
  (`followSlice` in `realtime.ts`, used by `MapNode`).
- Someone on another slice has a dashed box labelled with it - "Bob Hughes ·
  slice 6" - on the map and the overview (`sliceNote`). Same slice, a solid
  box as before.
- The Active list says which slice each person's on. Not your own row, and
  not the Users tab, which only has app-wide presence.
- Go on a "look here" takes you to the host's slice too, and back to 2D if
  they asked from there.
- Everyone's screen says whether they're in 2D or 3D and how their block's
  drawn (`Screen.depth`). Someone in 3D has a **3D** tag on their chip and
  "in 3D" in the Active list.
- Present takes you into 3D and back out with the host, and gives you their
  block - cut, opacity, slices drawn, depth, gap, guides. The Depth tab's
  switch and block settings are off while it lasts; turning and zooming the
  block stay yours. Your own settings come back when it ends, like image
  adjustments; you stay in whichever view it left you in. Follow doesn't
  switch you. `SliceContextProvider` sits above `NavigationContextProvider`
  in `App.tsx` for this.

- In 3D you see everyone else in the block: a small pyramid for each
  person in 3D, where their camera is and which way it's looking, with
  their cut as a faint outline; a box on their slice for each person in 2D.
  Their name sits by it - click it to go to their camera, or open their
  slice and place in 2D. A camera still for 30 s fades; past six, only the
  host's and those that moved in the last minute are drawn. Cameras go out
  in block units (`Viewport.camera`), so someone who's stretched their block
  deeper is still drawn in the same place against the tissue. The maths is
  in `depth/cameras.ts`; `SliceContext` holds your camera outside React
  state so turning the block doesn't re-render the viewer.

- Follow in 3D eases your camera to the host's (half the gap every 60 ms,
  `easeCamera`) and takes their cut; opacity, the gap and the rest stay
  yours. Turning or zooming, cutting it yourself, Reset view or Go there
  breaks away. Present takes the camera too and turns your controls, Reset
  view and Go there off. Following someone in 2D leaves your camera alone.

- Look here in 3D: the host Shift+clicks the tissue (or uses Look here,
  which points at the middle of their view). The same `look` request as in
  2D, with their camera and the spot (`lookIn3d`). Everyone in 3D sees rings
  pulse there for 4 s in the host's colour; anyone not following gets a
  toast whose Go takes them into 3D, onto the host's slice and camera.

- 3D markers: Mark a box in the Depth tab's 3D section, then three clicks - a
  corner on the tissue, the opposite corner on the same slice, then how deep.
  Name it, and change its slices if they're off. It saves as a rectangle annotation
  with `sliceFrom`/`sliceTo` (`depth/markers.ts`), drawn as a box in the
  block for everyone, and on the 2D map only on its slices. While it's being
  placed it goes out as a `marker3d` sketch, dashed in others' 3D views.

See [volume-live.md](../volume-live.md) for the rest of working together in 3D.

Everyone sends a small **screen** message (open panels, tabs, adjustments,
what's being viewed or edited) whenever it changes, which is what Present
copies.

## 13. Panels and docking

Each tool opens a panel ([DraggablePanel.tsx](../../image-viewer/src/components/toolbar/DraggablePanel.tsx))
that can float anywhere or dock to an edge. Dragging uses dnd-kit.

- **Floating panels** open in columns from the top left
  (`placeInColumns`), stay clamped on screen and above the toolbar, and
  come back where they were when reopened. With something docked along the
  top they open below it (`boundsBelowDock`), so the title bar always shows.
- **Docking** - drag a panel to an edge and a preview shows where it'll
  land. Two panels on one edge split it; which half you drop on decides
  the order. Top and bottom take the full width; left and right stop short
  of them.
- **The map's corners** (minimap, zoom buttons, names, scale bar) step clear of
  a docked panel, from the `--dock-*-inset` sizes `App.tsx` sets. Anything new
  in a corner has to use them too.
- **Undocking** keeps the panel under the cursor even though its width
  changes (a top dock spans the screen, a floating panel is 20em). A ghost
  stands in for it during the drag, because dnd-kit would otherwise undo the
  position change.
- **Docking never remakes a panel.** Every open panel is drawn from one list in
  `App.tsx`, floating or docked, and a docked one is placed over its edge in
  CSS. So it keeps its tab, search and anything half typed. It's only closing
  a panel that starts it again. `DockEdge` is just the strip behind.
- **Stacking** - the last one clicked is in front (`focusOrder.ts`). Something that
  opens another panel for you, like Message or Invite on the Users tab, uses
  `raiseTool` so it comes in front of the panel you just clicked in.

The geometry is in [dock.ts](../../image-viewer/src/components/toolbar/dock.ts),
[panelPlacement.ts](../../image-viewer/src/components/toolbar/panelPlacement.ts)
and [focusOrder.ts](../../image-viewer/src/components/toolbar/focusOrder.ts),
all tested without a browser.

### Right-click menus

Right-clicking a row in a panel (or the context menu key on it) opens its menu
at the pointer. A row's right-click menu and its more button are always the
same list of `MenuItem`s, so neither can fall behind the other.

| Right-click | Menu |
| --- | --- |
| Saved annotation | Edit, Recolour, Draw another like this (its shape, colour and line, on the Draw tab), Add to group or Move to another group, Take out of the group, History, Send, Delete, which is straight away with an Undo on the toast. View only has History and Send. The foot of its edit form has the same without Edit and Recolour |
| An open annotation's details | Copy this line or Copy notes, Copy all details |
| A group's heading in the Saved annotations | Open group, Pick these, Only this group on the map or Show the rest again, Fold or Open every group, Send |
| A group on the annotations Groups tab | Add what's picked, Pick these, Only this group on the map, Send, Rename, Notes and more, Delete group |
| An annotation in an open group on that tab | View on map, Show in Saved, Edit, Add to or Move to another group, Delete. One found to add has the first two |
| The bar for the picked annotations, or the count on the Groups tab | Send, Take out of their groups, Clear picks (Saved only), Delete |
| The name and count on a group's page | Only this group on the map, and for editors its two deletes. View only can copy its notes |
| The Filter button in Saved annotations or cell counts | Only mine or Everyone's, Clear filters |
| A person, shape, colour or group in that Filter sheet | Only this one, Everything but this one, Clear this section |
| Colour, in an annotation's edit form | Draw in this colour, Copy colour code |
| Slices, in the same form | Start at, End at or Only the slice showing |
| A version in an item's history, or a value before or after a change | Copy details, or Copy text or Copy colour code. The same in Collections |
| Saved cell count | Edit, Add to group or Move to another group, Take out of the group, History, Send, Delete, which asks first, and can be put back from History. View only has History and Send. The top of its edit form has the same, with View on map in place of Edit |
| A cell count's details, saved or not | Copy count, Copy notes, Copy all details |
| A group's heading in the Saved cell counts | Pick these (while it's open), Open group, Show on or Hide from the map, Show in the list, Send, Delete group |
| The top of a cell count group's page | Show on or Hide from the map, Delete group. View only can copy its name and notes |
| A group on the cell count Groups tab | Add what's picked, Only this on the map, Send, Rename, Merge into, Notes and more, Delete group |
| A cell count in an open group on that tab | View on map, Edit, Add to or Move to another group. One found to add has the first two |
| The bar for the picked cell counts | Take out of their groups, Clear picks (Saved only) |
| The last count saved, on the New tab | View on map, Edit, Send, Copy count |
| The dot or box colour | Copy colour code, Match the box colour or Match the dot colour |
| The running count | Copy count, and Discard this count when you're counting on your own, which asks first if anything's been counted |
| A click in a count's History | Go to this dot, Copy position |
| A comparison's agreement or table | Copy table, tab separated for a spreadsheet, Copy agreement |
| Someone else's name in Cell Count, or beside an edit form you both have open | Hide or Show where they're looking, Only show theirs or Show everyone's, Go to where they're looking, Message. Only Message once they've gone |
| Someone else on the Active tab | The same, and for the host Ask them to… (Look here, or open a tab), Let them edit or Change to view only, and Take out of the session, which asks in the menu whether to stop the invite link too. A guest has no Message or role |
| Someone else's name over the slide, or in the list +N more opens | The same without Hide or Show, which a click does. For a guest the host also has Ask to edit |
| +N more | Show all, Hide all |
| Everyone is following you, or You're presenting | Let everyone move freely, Switch to Present or Switch to Follow me |
| Someone on the Users tab who's in the session you host | Let them edit or Change to view only, Take out of the session |
| Someone in an ended session, or one nobody's in | Message |
| The invite link, its code or the line under them | Make it view only or Let people edit, Change when it expires, Stop this link |
| The invite link's settings | Copy invite link, Copy invite code, Make a new link, Stop this link |
| The line about a count going on | Open Cell Count (editors), Copy the number of cells (a shared count) |
| A slide tag in the tag list | What its more button has |
| A collection on the Collections tab | What its more button has: Export, Send, and Import where you can edit. Rename on your own and on a session you host until it ends, View on one you host that nobody's in, End on an older one you host, Leave, Delete once it's ended |
| The collection you're in, at the top of On the map | Back to mine (when it isn't yours), Export, Send, Import (editors) |
| Gallery slide, card, filmstrip or the open one's details | Add tag, Take off a tag, Select (floating only), Copy link, Copy name, Source and licence (where there's someone to credit). While selecting, Open and Select all showing instead of Select. Tagging works docked too |
| One of several picked slides | Add tag and Take a tag off for all of them, Select all showing, Unselect all, Open |
| The count of picked slides | Select all showing, Unselect all |
| A tag on a gallery slide | Show slides with it, Take off this slide, Send, Manage tags (floating only) |
| A change in the tag history | Show slides with its tag, Copy text |
| The gallery's Filter button, with filters on | Clear filters, Clear search and filters |
| A chip in the gallery's Filter sheet | Only this one, Everything but this one, Clear this section |
| Ruler measurement, or the distance showing | Zoom to it (in 2D, on the slice it was measured on), Copy distance, Convert to annotation, Remove. View only has no Convert, and it's greyed out once a session's ended or with no collection open |
| An Adjustments slider | Reset to 0.00 or 1.00, Reset tone sliders or Reset colour sliders, Copy value |
| An adjustment preset | Share with this session (one of yours, for editors), Save to your presets (one that's shared or on the image), Save to this image, Rename, Update from sliders, Delete preset. The last three are for editors on a shared one, and only for whoever saved it on an image's. A guest has none |
| A person on the On the map tab | Only them or Show the rest again, Show all people, Message, which isn't on your own or Before sign-in |
| A group on that tab | Only it or Show the rest again, Show all groups, Open group, Select on map (editors), Send. None, for the ones in no group, has the first two |
| A change in the History list | Put back (editors, while something's still deleted), Clear filters (with some on), Show only its person, kind or day, Message, Copy details, Put whole collection back to here (editors) |
| Who, when and the ID of a change that's open | What its more button has: Message, Copy details, Copy change ID, Put whole collection back to here (editors) |
| Something a change deleted, by name | Bring it back (editors, an annotation or count, until the change is all put back), Copy name |
| What can't be used, before an import | Copy the whole list, not just the 20 that show |
| Someone in the Messages list | Mark as read (with some unread) and Mark all as read (when another chat has some too), then what the chat's more button has |
| The top of a chat with someone | What its more button has: Go to their slide (when it's a different one), Invite to your session (host, greyed out if they're in it), Delete your conversation. A deactivated person only has Delete |
| Someone in New message | Go to their slide, Invite to your session. None while picking who to send something to |
| The session chat in that list, and the top of it | Copy invite link (host, until it ends), Delete this session's chat (host). In the list, Mark as read and Mark all as read as well |
| A message, or its name and time | Copy message, as it's shown with the word filter on. In the session chat, Message for whoever wrote it, which isn't on yours or a deactivated person's |
| Something sent in a chat | Send (a tag, or an area of the slide that's open), Copy name (not an area), Copy link to the slide it's from (when it's a different one), Message in the session chat. With nothing written, its name and time have this too |
| An invite you sent | Copy invite link, which is that invite's own and stops when it does, and Copy name |
| Your picture, name, username and email on the User tab | Copy name, Copy username, Copy email (with one). A guest has Make an account, which comes back to the invite link |
| The Documentation link there | Copy link |
| A slot in the picture of the shortcut wheel | Change to (Draw or Open), Swap with another slot, Back to default, Empty this slot. The middle has none |
| A slot in the list under it | Swap with another slot, Back to default - the dropdown does the rest |
| What went wrong saving your name or deactivating your account | Copy message |
| The magnification slider | Go to x5, x10, x20 and x40, up to what the slide was scanned at, or Go to full detail when it doesn't say |
| The rotation dial or slider | Turn to 90°, 180° or 270° |
| A screening arrow | Half a screen this way |
| The magnification above the overview | Zoom out to the whole slide, the slider's jumps, Copy magnification |
| The overview | Show the whole slide or Follow where I am, in 2D while viewed areas are off. For a host who can see what people viewed, Show what someone viewed or Show someone else's |
| How much tissue has been viewed | Copy |
| The note saying whose viewed areas are showing | Show someone else's |
| The slice number, slider or marks | Go to a typed slice, First slice, Last slice, Copy slice number |
| The Block heading | Reset block settings |
| Slices drawn | Draw all, Start at, End at or Only the slice showing |
| Where, Opacity, Depth or Gap between slices | Reset to 50%, 100%, x1 or none |
| The tissue in 3D | Go to the slice pointed at, Mark a box from here (editors), Point everyone here (a host with others there), Slices drawn from that slice, Reset view |
| The space round the block | Back to 2D, Reset view, Hide or Show outline and grid, Draw all, Reset block settings |
| Anywhere in 3D while placing a box | Start the box again, Cancel the box |
| Someone's name in 3D | Go to the slice they're on, Ask them to look here (host) |

The ones that move the slide are greyed out while a host presents to you. The
Depth tab and the 3D view have no menus then. Boxes and going to someone are
greyed out in Follow and Present, for the host too.

A right-drag moves the block in 3D, so its menu opens when the button's let go,
and only if the pointer moved 5 px or less (`pressDoes` in `depthMenus.ts`). It
stays on the spot that was clicked, however the block's drawn after that.

- `panel/menuItems.ts` - the item type and the group items. An item can do
  something (`onSelect`), open more choices in the menu's place (`items`) or
  ask for some text first (`ask`), like a new name for a group or preset, or a
  slice number.
- `panel/Menu.tsx` - the open menu, for both. Arrow keys, Home and End move
  through it, right and left go in and back, and Escape gives the focus back.
  Its keys are caught before the map's, so Escape doesn't also clear what's
  picked. It's kept on screen with `computePopupPosition`.
- `gallery/slideMenu.ts` has the gallery's items, `annotation/annotationMenus.ts`
  the annotations', `cell-count/countMenus.ts` the cell counts',
  `navigation/navigationMenus.ts` the Navigation panel's and the magnification's,
  `viewed-areas/viewedAreasMenus.ts` the overview's and its note's,
  `depth/depthMenus.ts` the Depth tab's and the 3D view's,
  `ruler/rulerMenus.ts` a measurement's,
  `adjustments/adjustmentMenus.ts` the sliders' and presets',
  `collections/collectionMenus.ts` the Collections panel's (a value's are in its
  `history/changes.ts`),
  `messages/messageMenus.ts` the Messages tab's (`useChatMenus` and
  `useMessageMenus` do what they say),
  `presence/personMenu.ts` a person's, wherever their name is (`usePersonItems`
  works out which apply), `realtime/realtimeMenus.ts` the rest of Collaboration's,
  `user-panel/accountMenus.ts` your details' on the User tab,
  `shortcut-wheel/wheelMenus.ts` a wheel slot's,
  and `saved/filterMenus.ts` the
  filter chip's and Filter button's, which any `FilterSheet` can use.
- `panel/RightClickMenu.tsx` - `RightClickRow` for a row, or
  `useRightClickMenu` for anything else. `useRightClickMenuOn` is for what
  React didn't make, like the overview.

Text boxes, highlighted text, the toolbar and title bars have menus too, and
where there's nothing to open the browser's own is held back - see
[Right-clicks](../right-clicks.md). Shift+right-click still gets it. On the map,
right-click is the [shortcut wheel](../shortcut-wheel.md).

**Copy invite link** in Messages gets the session's working link
(`inviteFor` in `useSentThings.ts`), and only makes one (edit, 24 hours) if
there isn't one, once it's picked. Making one goes in the history. **Invite to
your session** is the Users tab's Invite (`useInvitePerson.ts`).

**Converting a measurement** saves a line between its two points, named with
its length ("7.3 mm"), in the colour and line the Draw tab is set to and on the
slice it was measured on (`ruler/rulerAnnotation.ts`). It goes in the
**Measurements** group, made the first time it's needed. The measurement goes, and
Annotations opens on Saved, since annotations only show while that panel's open.

## 14. Events, toasts and popups

- **`on` callback.** `App` takes an `on(event, payload)` prop, so a page
  hosting the viewer can react to it - `annotation:created`,
  `cellcount:deleted:error`, `annotations:load-error` and so on.
  [EventContext.tsx](../../image-viewer/src/context/EventContext.tsx) is the
  one place every user action goes through: it calls `on` and shows the
  matching toast. `index.tsx` logs them to the console, in dev only.
- **Toasts** for most things, some with buttons (Go / Not now).
- **Popups** ([DialogContext.tsx](../../image-viewer/src/context/DialogContext.tsx))
  for things too easy to miss as a toast, like being taken out of a session.
  One at a time; Escape runs the last button.
- **Info boxes** ([InfoNote.tsx](../../image-viewer/src/components/info/InfoNote.tsx)) -
  an (i) beside a label opens a small box saying how something works, so
  the explanation's there when wanted without taking up the panel. What you
  need before acting stays on the page as a short line instead ("Neither can
  change once the session's started"). The box is a fixed-position portal
  placed with `computePopupPosition`, like the colour picker's, since a
  docked panel clips anything that spills out of it, and takes the viewer's
  text size from `.app`. One open at a time across the viewer
  ([oneOpen.ts](../../image-viewer/src/components/info/oneOpen.ts)); a
  press outside, Esc (back to the button), a scroll or a resize closes it.
  Used in the Collaboration panel for editors through the link, the edit
  policy, navigation and guests.

## 15. Tests

138 test files, 2,240 tests, run with Vitest (`npm test`). They sit next to
the code they cover and test the plain `.ts` logic, not React components or
a live map.

| Area        | Files                                                                                                        | Covers                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| open-layers | OpenLayers, Styles, GeoJSON                                                                                  | Zoom ladder, styles, GeoJSON round trips                                                                                                                                                                           |
| realtime    | realtime, sharedFields, ownText, sharedTyping, textMerge, storedText, putText, textSaves, sketch, editPolicy, catchUp, quietLoad, unsaved, useOpenCollection | `applyOp`, caret moves, Yjs merges, sketch simplifying; which of a shared box is yours to save and when, simulated with people, a store and a hub; reading a 409, the conflict card's wording, saves one at a time |
| cell-count  | CellCountDots, CellCountView, compare, sharedCount                                                           | Dot parsing, view extent, comparison matching, double counts                                                                                                                                                       |
| saved       | paging, filters, savedBy, savedDates, sheetPlacement, useSavedTotal                                          | Page maths, `mergePage`, filter query strings, live filtering, search matching, the tab label, History's day headings and times                                                              |
| annotation  | selection, bulk                                                                                              | Fully inside a box or lasso, which shape a click is on; batches and one change set per bulk change                                                                                                                 |
| collections | collectionGeoJson, history                                                                                   | Export and import, y flipping, QuPath-style files, groups, what's skipped; History labels, icons, initials, what's still deleted, day headings, who can put back, the ops sent                                     |
| toolbar     | dock, focusOrder, panelPlacement                                                                             | Docking, splitting, stacking, placing                                                                                                                                                                              |
| panel       | menuItems, grouping, panelLayout | Group items in a menu, following a path through it, grouping rows, layout by dock state |
| other       | adjustments, navigation, rotation, ruler, rulerAnnotation, popupPosition, presence, newId, icons                                          | Clamping, angles, distances, out-of-order presence, every icon is a file with a viewBox and no fixed colour                                                                                                        |

CI (`.github/workflows/image-viewer.yml`) runs lint (oxlint), tests and a
build on every push that touches the viewer.

## 16. Known gaps

- **The map loads every annotation.** Your own are kept while you're in a
  session, so only the first load is a wait. Zoomed out it now draws a simplified
  copy, which cuts what the GPU draws at the fitted view to about a fifth,
  but the whole collection is still loaded and held. Loading by extent is
  the rest - see [rendering.md](../rendering.md#what-would-move-the-limits).
- **Viewing a count of hundreds of thousands still blocks for a moment** -
  about 0.25s at 450k, most of it reading the dots' JSON. A worker would take
  that off the page. See
  [rendering.md](../rendering.md#big-counts-without-the-freeze---2026-12-22).
- **A create that went in but whose answer was lost** (a dropped connection
  after the store committed) is taken off as if it failed, until the next
  load shows it or you press **Try again**, which the store answers with the one it has.
- **`MapNode.tsx` is ~1500 lines.** It's the one place with the map, so
  everything that touches it ends up there.
- **Dev server only.** It's run with `vite`, whose proxy is what joins the
  services up. A production build would need something else doing that
  (see [azure.md](../azure.md)).
- **One slide per session.** The Gallery moves between slides, but a session
  stays on the one it started on - sessions that move are next, see
  [gallery.md](../gallery.md#whats-next---sessions-across-slides).
- **Guests only look.** Someone joining from a link without an account is
  view only, and has no collection of their own - see
  [guests.md](../guests.md).
- **No component tests.** Logic is well covered; the React side and the map
  are checked by hand and by `scripts/map_bench.js`.

## 17. Glossary

| Term               | Meaning                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| Context / provider | React's way of sharing state down the tree without passing props through every level        |
| OpenLayers         | A JavaScript mapping library. Used here with a pixel projection instead of geography        |
| Layer / source     | In OpenLayers, a source holds features or tiles, a layer draws a source                     |
| WebGL layer        | A layer drawn on the GPU - much faster for thousands of features                            |
| Interaction        | An OpenLayers mouse/touch behaviour - `Draw`, `Translate`, `DragPan`                        |
| Feature            | One drawn thing on the map - a shape, a dot, a box                                          |
| Sketch             | A shape someone is part way through drawing                                                 |
| Pending            | A finished shape or count that's waiting on its save form                                   |
| View on map        | Picking a saved annotation or count to fly to and highlight                                 |
| Optimistic write   | Showing a change before the server has confirmed it                                         |
| Revision           | A counter the stores bump when a save settles, so the Saved list knows to refetch           |
| Shared collection  | Someone's own collection they've let anyone signed in look at, read-only                    |
| Group              | A named set of annotations in a collection, with notes - made and managed on the Groups tab |
| Picked             | Annotations selected on the Groups tab, to change together                                  |
| OIDC / PKCE        | The sign-in standard Keycloak speaks, and the extra check that makes it safe in a browser   |
| Present / Follow   | Navigation modes where your view follows the host's                                         |
| Dock               | Snapping a panel to an edge of the screen                                                   |
