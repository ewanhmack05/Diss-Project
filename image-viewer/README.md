# Diss Project - Image Viewer

[![image-viewer](https://github.com/ewanhmack05/Diss-Project/actions/workflows/image-viewer.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/image-viewer.yml)

React + TypeScript + OpenLayers viewer for a dissertation on real-time
collaboration around whole-slide image annotation. Proof of concept.

Slides are loaded as tiled pyramids from `tiler`, and annotations, cell
counts and image adjustment presets are saved to `annotation-store`
(Postgres), grouped into a collection per slide. Everyone on the same slide
is kept in sync through `realtime-hub` - annotation and cell count changes
show up for others straight away, shapes show up while they're still being
drawn, an annotation's label and notes can be typed in by several people at
once, other people's viewports are drawn as coloured outlines (main map and
overview), and who's on the slide shows top-left. Everyone signs in with
Keycloak, apart from guests - someone opening an invite link without an
account can join view only under a name they type, which isn't saved
anywhere (see [docs/guests.md](../docs/guests.md)). Guest code is in
`src/components/guest/`.

## Tools

How to use them is in [docs/using-the-viewer.md](../docs/using-the-viewer.md).

Tools are toggled from a toolbar. Each one opens a floating panel that can be
dragged anywhere over the slide ([dnd-kit](https://dndkit.com/)) or docked to
any edge of the screen - two panels on the same edge split it evenly.

- **Annotations** - **Draw**, **Groups** and **Saved** tabs
  - Six shape tools: line, freehand, polygon, arrow, rectangle, circle, plus
    line thickness, line style (solid/dashed) and a colour palette
  - On a tablet one finger or a pen draws, and two fingers pan and zoom
  - Finishing a shape opens a label + colour form. While it's open, the shape
    can be dragged to reposition it before saving (an OL `Translate`
    interaction)
  - The arrowhead tracks the live sketch while drawing, not just once finished
  - Annotations can be drawn anywhere, including outside the slide's border
  - Other people's shapes show while they draw them, and while they sit
    waiting to be named, tagged with their name in their presence colour
  - Hovering a saved annotation on the map shows its details in a small box -
    area and perimeter (length for a line), group, and what its Saved row has.
    With no tool on, clicking one opens its row on the **Saved** tab
  - **Saved** lists the slide's annotations; opening one shows an edit form
    for its label, notes and colour, with Delete. Label and notes are shared
    live with anyone else who has the same annotation open - a
    [Yjs](https://github.com/yjs/yjs) CRDT, so two people typing in the same
    box both keep their text (`src/components/realtime/sharedFields.ts`).
    Everything saves as it changes, each person saving only what they typed
    (`src/components/realtime/ownText.ts`); the form lists who else is editing
  - **Saved** lists every group, folded, with how many are in it. Opening one
    shows everything in it, newest first, 50 a page with a pager of its own,
    so a big group never pushes the others out of sight. A search or filter
    opens the groups with matches. The page size is `SAVED_PAGE_SIZE` in
    `src/components/saved/paging.ts`, shared with saved cell counts
  - **Saved**'s Filter narrows by who saved it, shape, colour, group, notes
    and date. While it's open the map only draws what the search and
    filters let through, and the tab's count is the list's
  - **Select** picks annotations on the map - drag a box or a lasso round
    them (fully inside only), Shift to add, click one to put it in or take
    it out. Then recolour them, put them in a group, or delete them (with
    Undo). **Groups** are named sets of annotations in the collection: show
    or hide one on the map, pick everything in one, or open its page to
    rename it, add notes, recolour it, merge it into another group or delete
    what's in it (`src/components/annotation/Select/`). Viewers get this tab
    as **Groups**, to show and hide only
- **Cell Count** - place dots to manually count cells (e.g. mitotic figures),
  with a running tally, dot size and colour options, and an optional region
  of interest box. Saved counts can be reopened and viewed on the slide.
  A saved count's label and notes are shared live and autosave, the same
  as annotations. Saved counts are listed, paged and searched the same way. A count's dots
  load only when it's viewed on the map - the list and the edit form use
  the colour and placed-by summary annotation-store sends instead
- **Gallery** - every slide the tiler has, as cards (size, zoom, real size,
  channels, collections, who's on it) or a filmstrip, and going to another
  without a reload. Which one is your own setting, in the user panel. Asks first if you'd lose
  something - see [docs/gallery.md](../docs/gallery.md)
- **Rotate** - rotate the slide view
- **Ruler** - measure a straight-line distance, shown in µm using the slide's
  microns-per-pixel, or in pixels. Right-click a measurement to convert it
  to an annotation named with its length, in a Measurements group
- **Image Adjustments** - brightness, contrast and gamma, applied in the
  WebGL tile layer's shader. Settings can be saved as named presets,
  yours on every slide, and shared with a session or saved to the image
- **RealTime** - **Session** and **Users** tabs (and **Active** and
  **Settings** while in or hosting a session)
  - **Session** - start, host, join or leave a session. Rejoining one you're
    already in, or looking back at an ended one, is in **Collections**. The host gets an
    invite link and the same code on its own. Working alone, **Join with a
    code** takes either the code or the whole link and brings up the same
    invite card the link does, over the viewer rather than instead of it
  - **Users** - everyone with an account in Keycloak. Who's online now
    comes first, with what they're doing (hosting, in a session, working
    alone, which slide), then everyone offline. The host can **Invite**
    anyone online on the same slide - they get a popup, look at the
    invite, and join if they want. With no working invite, one is made
    (can edit, 24 hours). Kept up to date over realtime-hub's presence hub
    (`src/context/PresenceContext.tsx`, `src/components/users/presence.ts`).
    If Keycloak's list can't be had, it shows just who's online
- **Messages** - an inbox of one to one conversations with anyone with an account, and a chat for
  the session you're in, with a badge for how many are unread. The list folds down to a rail of
  initials. **Send** on a saved row, a group or a collection asks who to. **Attach** sends what's selected,
  the area you're looking at, or if you're hosting an invite. Cards show a small preview of the area. **View** takes the map to what was
  sent and draws it in its own colours, without saving anything. What's sent is a copy, and **Add to my collection** adds it as new rows, which the
  History tab says came from them. Needs [messaging](../messaging/README.md) running, at the `messagingUrl` prop. Without
  it the panel says so and everything else works. Not for guests.
- **Collections** - **Mine** and **Shared** tabs, each collection with how
  many annotations and cell counts it has and when one was last added
  - **Mine** - your own collection on the slide: rename it, **Let others
    view it** (anyone signed in can then look, read-only), export, import
  - **Shared** - the sessions you're in (rejoin or view, export, import if
    you can edit, leave, or delete one you host once it's ended), and other
    people's shared collections (view and export)
  - **Export** is GeoJSON in slide pixels from the top left (y down, like
    QuPath) - annotations as their shapes, cell counts as their dots, groups
    by name. **Import** reads that or a QuPath-style file, shows what it
    found and what it can't use, then saves it all in one go
    (`src/components/collections/`)
- **Fullscreen** - uses the Fullscreen API (`requestFullscreen`)
- **User** - at the right end of the toolbar, and always there whatever
  `tools` the viewer is given, since signing out is in it. **Account** and
  **Wheel** tabs
  - **Account** - who you're signed in as, **Switch user** and **Sign out**
    (**Sign in** and **Leave** for a guest). **Preferences** has the theme
    (dark, light or the computer's), how the gallery and Messages are laid
    out, and whether the scan's blocky edge is smoothed (off by default),
    saved like the wheel's slots (`src/context/ChoicePreference.tsx`)
  - **Wheel** - what each of the shortcut wheel's 8 slots does
    (`src/components/user-panel/`)
  - **Documentation**, at the bottom of **Account**, opens the
    [documentation page](#documentation-page) in a new tab, for guests too
- **Shortcut wheel** - right-click the slide for a ring of 8 shortcuts
  round the pointer: a shape tool, or a panel to open. Hold and let go on
  one, or click and then click one; Escape or a click off it closes it.
  Each person picks their own in the **User** panel's **Wheel** tab, kept in
  annotation-store as one of their preferences so it follows them to any
  browser (`src/preferences.ts`), with a copy in the browser for when the
  store can't be reached. Shift+right-click still gets the
  browser's menu. See [docs/shortcut-wheel.md](../docs/shortcut-wheel.md)
  (`src/components/shortcut-wheel/`)
- **Right-click menus** - right-click a saved annotation, cell count, group,
  collection, gallery slide or measurement for what you can do with it, the
  same as its more button. See
  [docs/breakdown/image-viewer.md](../docs/breakdown/image-viewer.md#right-click-menus)
  (`src/components/panel/RightClickMenu.tsx`)
- **Depth** - moving through a volume's slices: serial sections lined up on
  one canvas (see [docs/zstack.md](../docs/zstack.md)). The button's only
  there when the slide has more than one slice, and the panel closes itself
  on a flat slide. A slider with a mark per slice (a gap - cuts that are
  missing - is a break in the row), Previous and Next, and back to the
  slice it opened on. A note says when the slice is next to a gap. Page Up
  and Page Down, or Shift and the wheel on the slide, do the same from the
  map - a trackpad swipe adds up to one slice rather than racing through.
  The slice showing is in a chip at the top of the map. In Present it's
  locked, like panning (`src/components/depth/`, `src/context/SliceContext.tsx`)
  - **On a slice** - on a volume, a shape drawn in 2D goes on the slice it
    was drawn on (the add form's **On every slice** puts it on all of them),
    and a cell count on the slice it was counted on. The map only draws them
    there, the Saved lists say "Slice 4", and viewing one from another slice
    goes to its slice. Moving off a viewed count's slice stops viewing it
    (`sliceOf`, `countOnSlice` in `src/components/depth/markers.ts`).
    The Saved edit form's **Slices** card moves a shape or marker after it's
    saved: another range, or on every slice and back. It saves as you type,
    like the rest of the form, and goes through first change wins like the
    colour (`SliceRangeCard.tsx`, `moveToSlices` in
    `AnnotationStoreContext.tsx`).
  - **3D** - the switch at the top of the Depth tab shows the volume as a
    block ([three.js](https://threejs.org/), loaded the first time it's
    opened). Drag to turn it, scroll to zoom, right-drag to move it. Cut it on
    X, Y or a diagonal to see inside, draw fewer slices to make it
    thinner (**Slices drawn** is one bar with a handle at each end - drag
    either, press the bar to bring the nearer one there, or tab to a handle
    and use the arrow keys; `SliceRangeBar.tsx`, `sliceRange.ts`), lower the opacity, stretch the depth, space the slices out, turn
    the outline and grid off. A frame on the block shows the slice the 2D
    view's on, and a gap is an empty layer. **Gap between slices** (none up to
    8 times a slice's thickness) pulls the block apart into separate slices
    so each one can be seen on its own: the block gets deeper to make room,
    and each slice stays as thick as it was. Slices can be thinner than a
    step of the ray, so the shader jumps across each gap to the next slice
    rather than stepping through it, and a click in a gap lands on nothing
    (`slabAt` in `src/components/depth/volume.ts`). Clicking the tissue opens that slice at that place in 2D.
    The block is built in the browser from one thumbnail per slice
    (`thumbnail.jpg?slice=`), each written into it as it arrives - 1024 px
    wide, or narrower for a volume with many slices so the block stays under
    64 million voxels (256 MB): 1024 for both livers (15 and 47 slices, about
    15 um a pixel on Kartasalo's), 447 for the 260-slice prostate. The last
    two blocks opened are kept, so 2D and 3D back and forth fetches nothing.
    **The slice you're looking at is sharp**: one slice is drawn from the
    slide's own tiles instead of the block, at the finest level that fits 4096
    x 4096 pixels (64 MB) - 1/8 of Kartasalo's slides, about 3.7 um a pixel,
    individual nuclei. Which slice (`detailSlice` in `volume.ts`): with no gap,
    the face towards the camera - the first slice drawn from the front, the
    last from behind; spaced out, the framed one,
    so stepping through slices sharpens each in turn. It's stitched from
    tiles (`loadDetail.ts`) - the 2D view's, so usually cached - rather than
    one big thumbnail, so the tiler never holds a large picture for it, and
    "Sharpening slice N" shows in the corner while it comes, about 3 s for
    256 tiles. It has mipmaps, picked in the shader by how far the ray's gone,
    so it doesn't shimmer zoomed out. **An X or Y cut's face is sharp too**:
    the face is one line of each slice, so it's read from one column (X) or
    row (Y) of every slice's tiles, at the finest tier that keeps it under
    1200 tiles (`faceTier` in `volume.ts`, `loadFace.ts`) - 1/8 for
    Kartasalo's liver, 752 tiles in 1.2-3.4 s, four times the block along the
    face; 1/32 for the 260-slice prostate. It fills in slice by slice
    ("Sharpening the cut, N of M slices"), waits until the cut slider's been
    still for 250 ms, and only fetches again when the cut moves onto
    another line of pixels. Through the slices it can't be finer than the
    sections are, so each one's its own sharp-edged band, not blended into
    the next: nothing was measured between sections, and neighbours only
    line up to tens of microns, so a blend just smears cells. The block's
    drawn about 11x deeper than it is by default (Kartasalo's liver), which
    makes each band wide; **True depth** in the panel draws it as thick as
    the sections really are (`depthStretch` in `volume.ts`) - a thin sheet,
    but the cut face is then real tissue at real proportions, about a pixel
    a section. Moving the Depth slider turns it off. Zoomed out it fades into the block,
    which is as good there. A diagonal cut runs across tiles and isn't
    sharpened. There's no Z cut: it only kept a run of slices from the
    front, which **Slices drawn** already does from either end. It's ray marched in a fragment shader
    (`src/components/depth/volumeShader.ts`), stored premultiplied so
    filtering next to glass or a gap doesn't darken it. Sections are much
    thinner than the slide is wide, so it's drawn thicker than it is. How
    thick comes from the volume's `sectionMicrons` when it has one, and is
    assumed to be 4 um when it doesn't

## Rendering

Slide tiles, saved annotations, cell-count dots and ROI boxes are drawn with
WebGL layers. Saved annotations and their arrowheads use our own WebGL layer
(`open-layers/AnnotationLayer.ts`); the rest are OpenLayers'. Canvas is only
used for the shape currently being drawn and the ruler label.
`?renderer=webgl` swaps in OpenLayers' annotation layer with canvas
arrowheads, and `?renderer=canvas` draws them all on canvas, both for
comparing. Without WebGL2 the viewer uses OpenLayers' layer. See
`docs/rendering.md`.

On a volume the slice showing has its neighbours loaded too, as tile layers
at opacity 0 - a hidden layer wouldn't load anything - so a step to the next
slice only swaps opacities and fetches nothing for the slice now showing,
just the new neighbour. Each tile layer is a GL context and browsers allow
about 16, so `SliceLayers` (`src/components/open-layers/sliceLayers.ts`)
keeps at most three and gives a new slice the layer that dropped out,
with a new source, rather than making another. Moving through every slice,
or to another slide, makes no new GL contexts. A flat slide is one layer on
the slide's own tile route, the same URLs as before volumes.

## Running

```bash
npm install
npm run dev     # http://localhost:5173 - passes --host, so it's also reachable on your LAN IP
npm start       # builds it and serves that on the same address - quicker from other machines, no hot reload
npm test        # vitest
npm run lint    # oxlint
```

Needs `tiler` and `annotation-store` running (see the root README).
`realtime-hub` is optional - without it the viewer works on its own, keeps
retrying in the background and shows "Offline" top-left.

## Pointing it at a slide

`src/index.tsx` sets which slide it starts on (`source`, currently `003`) and
which tools appear in the toolbar. `?slide=001` in the address opens another,
and the Gallery moves between them. Every backend goes through the page's own
server - `/tiler`, `/store`, `/hub`, `/messaging` and `/auth`, proxied by
`vite.config.ts` to ports 5095, 5252, 5180, 5260 and 8080 - so it works the
same from `localhost`, the LAN or the VPN with only port 5173 reachable.

Available slide IDs are listed in `tiler/README.md`.

`TILER_URL` points `/tiler` at another tiler, e.g. one started with a volume
on another port, without stopping the usual one:

```bash
TILER_URL=http://localhost:5096 npx vite --port 5175 --strictPort --mode http
```

`.claude/launch.json`'s `image-viewer-volume` does the same.

### Vendored colour picker

`react-colour-palette` (from [ewanhmack/ColorPicker](https://github.com/ewanhmack/ColorPicker))
is a private, unpublished package, so it's vendored as a prebuilt tarball at
`vendor/react-colour-palette-0.0.1.tgz` and installed as a `file:` dependency.

- `npm install` picks it up like any other dependency, no extra step needed.
  To update it: pull the latest ColorPicker source, `npm run build && npm pack`
  there, replace the tarball in `vendor/`, then `npm install` here again.

## Documentation page

`docs.html` shows every `.md` file in the repo as one site: grouped contents
and search on the left, the page on the right. It opens from the **User**
panel (the `docsUrl` prop - leave it out and there's no link), or straight
from `/docs.html`, and needs no sign-in or running services.

- It's a second page in `vite.config.ts` rather than a screen in the viewer,
  so opening the viewer loads none of it, and reading it doesn't leave the
  session you're in
- The files are read where they are (`src/docs/files.ts`), so there are no
  copies. `docs.test.ts` fails if git has an `.md` file the page doesn't.
  `CLAUDE.md` is left out - it's working instructions
- Groups and their order are in `src/docs/contents.ts`. A new file in
  `docs/` shows under **More** until it's put in one
- Links between files go to that page and heading, and the tests fail on one
  that goes nowhere. Links to source files go to GitHub's default branch, so
  a file that isn't merged yet is a 404 there
- An address is `docs.html#docs/guests.md/not-done` - the file, then the
  heading, with the same ids GitHub uses
- Theme is the one last used in the viewer in this browser, dark if there
  hasn't been one

Markdown is [markdown-it](https://github.com/markdown-it/markdown-it), picked
because it leaves raw HTML off and refuses `javascript:` links by default, so
there's nothing to sanitise. HTML in an `.md` file shows as text. Diagrams are
[Mermaid](https://mermaid.js.org/), which is what GitHub draws them with. It's
big, so it only loads on a page that has one.

### Interactive demos

Design work from along the way, running in the page. The files are in
`public/demos/`, and each has a page in `docs/demos/` saying what it was for.

- A link to a file in `public/demos/`, on a line of its own with a size as its
  title, shows as the demo:
  `[Rotate](../../image-viewer/public/demos/tab-redesigns/Rotate.html "1440x900")`.
  On GitHub it's still a link
- They run in a sandboxed frame, so they can't reach the page round them, its
  storage or your sign-in. They get the page's theme as `?theme=`, though not
  every one has a light version
- `public/demos/runner.js` is what makes the clickable designs work. It isn't
  used by the viewer
- To add one: put the file in `public/demos/`, link to it from a page in
  `docs/demos/`, and add the page to **Interactive demos** in
  `src/docs/contents.ts`. The tests fail on a demo that no page shows

## Study start page

`start.html` is where people taking part in the feedback study begin: a made-up
name to sign in with, the way into the session, things to try, and the
questionnaire. While the study's on, opening an invite link signed out goes here
instead of to the guest card. It needs no sign-in or running services. It's a third page in `vite.config.ts`, for the same reasons as
the documentation. How the study runs is in [docs/study.md](../docs/study.md).

- `src/start/testNames.json` is the names, which `scripts/study_accounts.py` makes
  the accounts from
- `QUESTIONNAIRE_URL` in `src/start/study.ts` is the Microsoft Form. Empty, the page
  says the link is in the message people were sent
- `VITE_STUDY_PASSWORD` is the accounts' password, shown beside the username. Setting it
  for a build or the dev server is what turns the study on, and starts sessions at 50
  editors rather than the 6 in `src/index.tsx`. Without it, invite links work as usual and
  `start.html` goes to the viewer

## Layout

```
docs.html                 the documentation page's own entry
start.html                the study start page's own entry
src/
  docs/                   the documentation page - contents, links, search
  start/                  the study start page - test names, tasks, questionnaire link
  index.tsx               entry point - slide id, backend paths, enabled tools
  App.tsx                 composes the providers + map, panels, toolbar
  newId.ts                v4 ids that still work over plain http (LAN, VPN)
  textFilter.ts           name rules and the profanity check (obscenity)
  palette.css             colour variables
  interfaces/             Annotation, AnnotationGroup, CellCount, CellCountGroup,
                            ImageAdjustment, ImageSource
  context/                one provider per concern:
                            stores - AnnotationStore, CellCountStore,
                              AnnotationGroup, CellCountGroup, Collection
                            drawing - Draw, CellCountDraw, AnnotationSelect
                            live - Realtime, Presence, Navigation, Viewports,
                              SharedCount, Comparison, Messaging
                            tools - Adjustments, Rotation, Ruler, Toolbar
                            app - Auth, ImageViewer, Event, Dialog, Toast
  components/
    MapNode.tsx           mounts the OpenLayers map, syncs features onto it
    open-layers/          map/view/layer setup, styles, GeoJSON (de)serialisation,
                            WebGL, our own WebGL or canvas renderer, less
                            detail zoomed out
    annotation/           FreeForm/ (tool picker, add form), Saved/ (list, edit),
                            Select/ (box and lasso picking, groups), bulk batches
    cell-count/           CellCounter/ (tool picker, during-count, add form),
                            Saved/ (list, edit, groups), comparison/ (everyone
                            counts the same ROI), shared/ (shared counts),
                            dot + view helpers
    saved/                what both Saved lists share - rows, paging, filters
    collections/          Collections panel, export and import, history/
    gallery/              Gallery panel, ?slide= in the address, the check
                            before moving
                            (History tab, one row's timeline, put back, rollback)
    realtime/             RealTime panel, the hub connection, shared label and
                            notes (Yjs), live sketches, sessions and invites,
                            edit policy
    presence/             who's on the slide, top-left
    users/                Users tab, join with a code
    user-panel/           User panel - who you are, sign out, your settings
    shortcut-wheel/       right-click wheel, its settings, and saving them
    messages/             Messages panel - conversations, Send, Attach, previews
    guest/                joining as a guest, and making an account to edit
    rotation/             panel + rotation maths
    ruler/                panel + distance maths
    adjustments/          panel + adjustment values
    colour-picker/        colour picker wrapper + popup positioning
    toolbar/              toolbar, draggable panel, docking (DockZone,
                            DockEdge, DockPreview, DockedCard), focus order
    dialog/               popups for things a toast would let you miss
    info/                 (i) buttons that explain something, one open at a time
    toast/                toast notifications
    auth/                 sign-in screen styles (the screen is in AuthContext)
  icons/                  toolbar SVGs, plus shapes/ and changes/
```

Tests (`*.test.ts`) sit next to the code they cover.

## Text filter

[`src/textFilter.ts`](src/textFilter.ts) checks names people type in, using
[obscenity](https://github.com/jo3-l/obscenity)'s English list. Picked over
allprofanity for its use (1.5M downloads a month against 5k) and for
catching leetspeak, lookalike letters and stretched words.

- `nameProblem(name)` - null if the name is fine, otherwise the message to
  show. 2 to 24 characters after trimming, letters and numbers in any
  script plus space `-` `_` `.` `'`, and nothing rude.
- `isClean(text)` / `censorText(text)` - for other text. `censorText` hides
  rude words in what the Messages panel shows (messages, people's names,
  session names). Labels and notes aren't checked yet. `isClean` also
  catches spaced-out letters ("f u c k"); `censorText` doesn't, since it can
  only hide the exact spans it found.

Real names the list blocks (Dickinson, Cumming, Fukuda, Penistone...) are
let through by `REAL_NAMES` in the same file.
[`textFilter.names.test.ts`](src/textFilter.names.test.ts) holds the names
that must get through, and the ones still blocked on purpose ("Dick",
"Tit"). A new false positive goes in that test first, then in `REAL_NAMES`.

This only runs in the viewer, so someone sending a name straight to the
backend skips it. The backend only checks for SQL and special characters.

## Not yet implemented

- Rotation and image adjustments are only shared in Present, not live
  otherwise
- Whether someone's viewport box is on or off isn't kept past a reload
- Labels, notes and group names aren't run through the text filter yet -
  only names people type, and what the Messages panel shows
- Exporting a collection to a GeoJSON file leaves cell count groups out.
  Sending one keeps them
- The backend paths are fixed on the page's own origin, so every service
  has to sit behind one proxy. Separate apps on Azure need them made
  configurable first

The full list is in [docs/todo.md](../docs/todo.md).
