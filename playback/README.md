# playback

[![playback](https://github.com/ewanhmack05/Diss-Project/actions/workflows/playback.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/playback.yml)

Records the viewer being used and saves it as MP4s, showing everything it does,
so the videos can be remade with one command instead of by hand. It drives the
real app with a real mouse and keyboard through Playwright, in your installed
Chrome.

## Running it

Needs Chrome, ffmpeg (see [SETUP.md](../SETUP.md)) and everything running -
`python scripts/run_all.py` from the repo root.

```bash
cd playback
npm ci
npx playwright install ffmpeg      # once - the encoder Playwright captures with
node record.js                     # every scene, about an hour
```

```bash
node record.js --only ruler depth      # just these
node record.js --list                  # the scenes
node record.js --headed                # watch it happen
node record.js --firefox               # check the scenes in Firefox, no videos
node record.js --out ../some/folder    # save somewhere else
node record.js --clean                 # remove the recording users and what they made
```

Videos go in `playback/videos/`, which git ignores - video files don't belong in
the repo. Upload them wherever the PR needs them.

`--firefox` uses the Firefox that's installed, not a copy of Playwright's. It can't record there, so
it only checks that each scene passes, and leaves the videos and manifest alone. Last run on
30 December 2026, see [accessibility.md](../docs/accessibility.md#browsers).

## The videos

One for each tab in the toolbar:

| Tab           | Video                   | Shows |
| ------------- | ----------------------- | ----- |
| Gallery       | `gallery.mp4`           | Every slide as a card, search and filters, tagging - several at once, one from its menu, by tag, renaming, deleting, their history - copying a link, moving to a slide on the same map, collections counted as work is saved, the filmstrip, docked down the side and along the bottom, being asked before losing a drawing, back and forward |
| Annotations   | `annotations.mp4`       | Draw - all six shapes, thickness, dashes, colours, redraw, quick draw. Saved - pointing at one, search, every filter, view on map, editing, a row's menu, draw another like this, deleting. Groups - box, lasso, shift and click picking, moving the map, recolouring and deleting what's picked with undo, and everything a group does |
| Cell Count    | `cell-counter.mp4`      | New - dot size, colours mid-count, undo and redo by button and key, recount, a plain tally, a region of interest. Saved - search, filter, on the map, editing, a timeline, deleting. Groups - making, drawing on the map, members, renaming, notes, merging, deleting |
| Navigation    | `navigation.mp4`        | Magnification by slider, typed and from a menu, moving a screen at a time, the middle of the slide, rotation by button, dial, slider and typed, and each reset |
| Depth         | `depth.mp4`             | The liver volume: stepping, keys, the slider, missing cuts, a shape and a count kept on their slice, the 3D block turned, cut, faded and stretched, part of the stack, opening a slice from it, a marker through several slices. Needs the `liver` slide (see [zstack.md](../docs/zstack.md)) |
| Ruler         | `ruler.mp4`             | Measuring, the list of measurements, hiding, zooming to one, copying, removing, turning one into an annotation, clearing |
| Adjustments   | `image-adjustments.mp4` | All six sliders, resetting one or all, and presets - saving, applying, updating, renaming, saving to the image, deleting with undo |
| Collaboration | `collaboration.mp4`     | Two people live: chips, where someone's looking, shapes as they're drawn, typing in one box, a count kept private, the ruler, look here, asking to open a tab, a save that fails, Follow me, Present. Then running a session: the editor cap, first change wins, renaming, the link and its settings, inviting from Users, view only, who's viewed what, roles, a collision, taking someone out, reopening, leaving, ending, deleting |
| Collections   | `collections.mp4`       | On the map - hiding and showing by group and person. Collections - renaming, sharing, export, import with its preview, a long list. History - order, filter, one change, putting back, one annotation's timeline, putting the whole collection back |
| Messages      | `messaging.mp4`         | Sending an annotation, a group of counts and the area on screen, each arriving live with a preview, viewing without keeping, adding a copy, folding the list, inviting someone to a session, and the session's own chat |
| User          | `user.mp4`              | Signing in, changing your name, theme, gallery and messages layouts, smooth edges, the shortcut wheel and its settings, changing password, switching user, signing out |

The whole of a case, in one take:

| Video          | Shows |
| -------------- | ----- |
| `workflow.mp4` | Sam opens 47 sections of a mouse liver, goes through them, adjusts, measures, marks and groups what matters, counts nuclei in a box, looks at the block in 3D and exports a first look. The frame then splits in two as Jo joins: Sam shows Jo round, they talk in the session's chat, outline and describe a patch together, count the same box and compare, look at the block together, put back a deletion and go back on a rename from the history, and end the session. Needs the `kliver` slide |

And what isn't one tab:

| Video                   | Shows |
| ----------------------- | ----- |
| `map-navigation.mp4`    | Pan, scroll, the zoom buttons, double click, shift-drag, Alt+Shift rotate, the scale bar, the overview map and its menu, viewed areas, fullscreen |
| `tab-docking.mp4`       | Floating, bringing to the front, docking to all four edges, sharing an edge, undocking, a closed panel reopening where it was, keeping its tab as it docks, then every tab across the top |
| `counting-together.mp4` | A comparison - invite, counting blind, waiting, results with rings, saving, declining - and a shared count - one tally, cells counted twice, undo, leaving, saving |
| `sending.mp4`           | Sending what's picked, a group of annotations and a whole collection, with the other person adding each and everything arriving |
| `guests.mp4`            | Joining with just a name, what a guest can't do, being listed for the host, being asked to edit, leaving |
| `gallery-together.mp4`  | Who's on each slide live, an invite to a session on another slide, moving out of a live session and still being in it, going after someone from the Users tab |

## Measuring volumes

```bash
node measure-depth.js            # headless Chrome, still on the GPU
node measure-depth.js --headed   # in a window
```

Opens the `liver` volume as Sam and prints the tiles requested and time until
sharp for 10 slice steps, then the 3D view's frame rate still and with the cut
moving. The arithmetic is in `lib/measure.js`, tested. Results are in
[zstack.md](../docs/zstack.md#9-phases).

## What "everything" means

[`lib/coverage.js`](lib/coverage.js) lists every feature, from reading the
viewer's components. A scene calls `did('feature')` once it's done that feature,
nearly always straight after checking it worked. Between two people the check is
on the other person's screen. `LOOKED_AT` in the same file lists the few that are
only a look on a canvas, like a dashed line - those were checked by eye in the
frames, so look again after changing them. And:

- A test fails if a feature on the list has no scene, so a new feature can't be
  forgotten - add it to the list and the test says it needs showing.
- `videos/manifest.json` records what each saved video proved, and each run ends
  by printing how much of the list the saved videos cover.

Anything deliberately not shown is in `NOT_SHOWN` in the same file, with why.

## How it works

- **`scenes/`** is the walkthroughs. The bigger tabs have a file each, `solo.js`
  is the rest for one person, `together.js` is two, and `workflow.js` is the whole
  case. To add one, write the function and add it to `scenes/index.js`.
- **Scenes check what they show.** Each one asserts the app really did it - the
  saved count went up, the readout changed, the other person saw it. If the app
  breaks, that scene fails and says so rather than saving a video of it not
  working. A screenshot of where it stopped goes in `videos/failed/`, and the
  other scenes still run.
- **Clicks check what's under them.** If something's covering the control, or it
  moves as the pointer arrives, the mouse would hit the wrong thing without saying
  so. The recorder follows it, and fails if it's covered.
- **It has its own users.** `playback-sam` and `playback-jo` (password
  `password`), made through Keycloak's admin API the first time, using the dev
  admin from `auth/docker-compose.yml`. Nobody's real annotations are touched or
  shown.
- **Each scene starts empty.** Before recording it deletes the collections those
  two own on every slide, and the viewer makes a new one on load. A deleted
  collection is only hidden, so it and everything in it stay in Postgres until
  `scripts/sql/reset_all.sql`. Their messages, presets and preferences go too.
- **Tags are everyone's.** The gallery scene makes a tag with "Playback" in its
  name and deletes it, but the tag history keeps a record of both.
- **Videos start once the app is ready.** Recording starts when the page opens,
  so the sign-in is cut off the front with ffmpeg.
- **A pointer and captions are drawn into the page** (`lib/overlay.js`), because
  capture doesn't include the mouse. They don't take pointer events, so the app
  behaves as normal, and captions sit low so the viewer's toasts stay in view.
  They're not part of the viewer.
- **Two person scenes** record one browser context each and put them side by
  side, each cut to the same moment. That's close enough to follow along, around
  a few hundred ms, but it isn't a measure of how long something took to reach the
  other person - [docs/timing.md](../docs/timing.md) is for that.
- **`workflow.mp4` starts with one person.** Its scene has `joinsLater`, so Sam is
  recorded at 1920x900 until the scene calls `makeRoom()`. That halves Sam's
  window, and ffmpeg puts Jo's recording in the other half from that moment.
- **The workflow counts real nuclei.** `nuclei()` in `lib/pixels.js` finds the dark
  blue blobs on screen, so the dots land on cells. It's enough to click on, not a
  count to trust.
- **Finished videos are checked** with ffprobe for codec, size and length.
- **Checks read whole page screenshots** and cut out the area themselves
  (`lib/pixels.js`). A clipped screenshot makes the page flash grey on video.
- **Progress is kept.** The manifest is written after every scene, so a run that
  dies keeps what it finished, and it won't start a scene with under 4 GB of
  memory free.

The labels in the videos ("Example region", "Round area") are made up and the
dots don't mark real cells, other than in `workflow.mp4`. What the two of them say
about the liver there is made up as well. The videos show the tools, not a
diagnosis.

## If it fails

- **"Not running: ..."** - start the services. It checks their ports first.
- **A scene fails after a UI change** - look at `videos/failed/<scene>-sam.png`.
  Scenes find controls by the text and labels people see, so renaming a button
  means changing the scene too.
- **"Stopping before ... GB of memory free"** - close something and run the rest
  with `--only`.
- **Positions on the slide** are for slide 003, the viewer's default, in a
  1600x900 window, or 960x900 each side by side. Another slide means changing
  `TISSUE` in `scenes/helpers.js`. `depth.js` has its own for `liver`, and
  `workflow.js` for `kliver`.
- **A volume scene stops at the 3D block the first time after starting the
  viewer** - the dev server reloads the page once when it first loads the 3D code.
  Run it again.

## Tests

```bash
npm test
```

Gate tests for what doesn't need a browser: the coverage list against the scenes,
pointer paths, finding nuclei, flags and scene picking, the manifest, ffmpeg's arguments, checking
a finished video, the import file, and that only the recording users and their own
collections can be removed. Runs in about a second. CI runs them; it can't record,
as that needs the whole stack and a slide.

The scenes are tested by running them. No LLM is involved, so there are no evals.
