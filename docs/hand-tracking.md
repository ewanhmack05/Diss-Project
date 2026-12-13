# Hand tracking

Draw on a projected slide with your hand. A webcam watches the projected image, and
pinching thumb and forefinger together is pen down, opening them is pen up. The fingertip
moves the pen. The viewer's own drawing tools do the rest, so a shape drawn by hand saves
like any other annotation.

It's a prototype for one question: can someone at the wall annotate without walking
back to the laptop, and how much worse is it than a mouse? The [harness](#measuring-it)
answers the second half in numbers. The brief it was built from is
[hand-tracking-brief.md](hand-tracking-brief.md).

Code is in `image-viewer/src/components/hand-tracking/`.

## Setting it up

1. **Install the model, once.** From `image-viewer/`:

   ```bash
   npm run hand-assets
   ```

   This copies MediaPipe's wasm out of `node_modules` and downloads Google's
   `hand_landmarker.task` (7.8MB) into `public/mediapipe/`, so the viewer serves both
   itself and works offline. They're model weights, so they're kept out of git
   (`image-viewer/.gitignore`). If they're missing, turning hand tracking on says so and
   names this command.
2. **Open the viewer on the machine with the webcam, on `localhost` or https.** The
   browser only gives a page the camera on a secure address. `npm run dev` is https
   already; `npm run dev:http` works too, but only as `http://localhost:5174`. A plain-http
   LAN or VPN address gets no camera, and the card says why.
3. **Point the camera at the wall** so it sees the whole projected window. Off to one
   side is fine and keeps your body out of the image - calibration takes out the skew.
4. **Turn it on** with the hand button at the right of the toolbar. The browser asks for
   the camera. The card in the bottom left shows what the camera sees, whether there's a
   hand and how big it is in the camera (px), the frame rate, how long a frame takes to
   become a pen event, and the live pinch value.
5. **Calibrate.** The first time for a camera it starts on its own. The viewer goes full
   screen and shows four targets near the corners, one at a time. Hold the tip of your
   forefinger on each until its ring fills, about a second. That's saved in the browser,
   per camera. **Recalibrate** whenever the camera or projector moves, or the window
   changes size - the card warns when the window is a different size from when it was
   calibrated.
6. **Draw.** Pick a tool in Annotations as usual, then pinch on the wall. The cursor ring
   follows your fingertip and fills while the pen's down.

Turning it off, or closing the tab, stops the camera.

## How a pinch becomes drawing

Every camera frame goes through four steps, each a plain function with its own tests:

| Step           | File            | What it does                                                                                                                                                                  |
| -------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hand landmarks | `tracker.ts`, `crops.ts` | MediaPipe's `HandLandmarker` on the webcam (1920x1080 asked for), 21 points per hand, one hand, on the GPU - on tiles of the frame, then a crop round the hand. See [a hand at the wall is small](#a-hand-at-the-wall-is-small) |
| Camera to wall | `homography.ts` | A 3x3 homography from the four calibration pairs (an 8x8 linear system, Gaussian elimination). Refuses a set with three points in a line                                    |
| Smoothing      | `oneEuro.ts`    | A One Euro filter on the mapped point: steady when the hand is still, quick when it moves                                                                                    |
| Pen up or down | `pinch.ts`      | Thumb tip (4) to index tip (8), over wrist (0) to middle knuckle (9), so distance from the camera doesn't matter. Down below 0.25, up above 0.35, so it doesn't flicker between |

`pen.ts` puts the last three together. `penBridge.ts` turns the result into
`pointerdown`, `pointermove` and `pointerup` events with `pointerType: "pen"` and a fixed
`pointerId`, dispatched on the map's viewport. They bubble, which matters: OpenLayers
listens for `pointerdown` on the viewport but, during a drag, for `pointermove` and
`pointerup` on the document.

The brief assumed a pinch could simply be a press. That's right for freehand, but most
of the viewer's tools are click to start, click to finish, and a press-and-drag on them
pans the map instead of drawing. So the bridge maps a pinch by tool:

| Tool                         | Pinch                                 | Moving while pinched                     | Letting go                             |
| ---------------------------- | ------------------------------------- | ---------------------------------------- | -------------------------------------- |
| Freehand, or no tool         | Press                                 | Draws (or pans, with no tool)            | Release                                |
| Line, arrow, rectangle, circle | A click where it starts             | Hover - the shape follows                | A click where it ends                  |
| Polygon                      | A click (one corner)                  | Hover                                    | Nothing. Pinch on the first corner to close |

So a rectangle is pinch on one corner, move, let go on the other. A pinch shorter than
300ms (`MIN_PRESS_MS`) is only the first click, so tap-move-tap works as well. It also
means two clicks never land close enough together in time to count as a double click,
which would zoom the map.

Losing the hand lifts the pen. A freehand stroke ends there; a rectangle that was started
waits for the next pinch to finish it.

## Measuring it

**Measure accuracy** on the card opens the harness, full screen:

1. **Setup** - hand or mouse, the measured width of the projected window on the wall in
   millimetres, and the conditions: room light, projector, camera, distances.
2. **20 targets** one at a time on a shuffled 5x4 grid, the same every run. Pinch (or
   click) on each. Error in window pixels, and in millimetres from the measured width.
3. **A minute without pinching** (hand only) - move the hand as you would while talking.
   Every pen down is counted as unwanted, and the pinch value is recorded every frame,
   for tuning the thresholds.
4. **3 rectangles** over a dashed target, timed from the first press. Scored by how far
   the corners are from the target's.
5. **3 freehand circles**, one stroke each, timed. Scored by the mean distance of the
   stroke from the circle, and how much of the way round it got.

**Download JSON** saves `hand-accuracy-<hand|mouse>-<date>.json`. Put it in
[evaluation-data](evaluation-data), run the harness again with the mouse, then:

```bash
node scripts/eval_hand.mjs
```

That prints the hand against mouse table for [evaluation.md](evaluation.md#hand-tracking),
the conditions of each run, and a pass or fail against the bar the brief set for carrying
on:

- median error under 15mm on the wall
- no pinch firing on its own during the minute
- a rectangle taking no more than twice as long as with the mouse

The harness's maths is in `accuracy.ts`, with tests.

## What the numbers showed

**Not run with a real hand and projector yet.** That needs a person at a projected wall,
so it's the next step, and it's what fills this section and the table in
[evaluation.md](evaluation.md#hand-tracking). What has been checked so far, on the
Lenovo laptop from evaluation.md:

- **Model load:** 2.2s for the wasm and model from `public/mediapipe`, nothing from a CDN.
- **Detection time:** 22ms for one 384px tile on the GPU, 105ms on the CPU. So searching
  (2 tiles a frame) runs near 20fps and following a hand (1 crop) near the camera's 30.
  Not measured end to end with a real camera - the test browser has none, and throttles
  a hidden tab to a few fps.
- **Drawing in the real viewer:** the bridge's events, sent at the live map, finish a
  freehand stroke and a rectangle and open the save form, without panning the map.
- **The harness's arithmetic:** a scripted mouse run with every click 5px right and 12px
  down of each target came out at 13px (30.5mm at 2400mm across 1024px), rectangles drawn
  exactly on target at 0, and circles drawn 3px outside at 3px.
- **Smoothing defaults:** a sweep on synthetic 30fps data (±4px noise when still, a 800px
  step, a 300px/s drag) picked `minCutoff 0.5`, `beta 0.02`: about a third of the jitter
  left when still, the step caught within a frame, about 5px behind a steady drag. Lower
  `minCutoff` is steadier and laggier, higher `beta` the other way:

  | minCutoff | beta  | Jitter left when still | Behind a 300px/s drag |
  | --------- | ----- | ---------------------- | --------------------- |
  | 0.3       | 0.005 | 16%                    | 12.8px                |
  | 0.5       | 0.01  | 25%                    | 8.1px                 |
  | **0.5**   | **0.02** | **31%**             | **5.0px**             |
  | 1         | 0.02  | 40%                    | 4.8px                 |
  | 1         | 0.05  | 50%                    | 2.4px                 |

None of that says how well it works at a wall. The pinch thresholds (0.25, 0.35) are
the brief's starting point, not tuned - the minute's recorded pinch values are what to
tune them from.

## A hand at the wall is small

The first try at a real wall found no hand at all. MediaPipe's palm detector shrinks
whatever it's given to 192px wide. A camera that sees the whole projected window sees a
hand a few percent of its width, so by then a palm is about 5px across - too small to
find. From the first setup's photo (the window about 1320px across a 1920px frame):

| Wall width | Palm in a 1920px frame | Palm the detector sees, whole frame | In a 384px tile |
| ---------- | ---------------------- | ----------------------------------- | --------------- |
| 1.8m       | 62px                   | 6.2px                               | 31px            |
| 2.4m       | 47px                   | 4.7px                               | 23px            |
| 3.0m       | 37px                   | 3.7px                               | 19px            |

Moving the camera doesn't change this. It has to see the whole window, so a hand is
always about 85mm out of the window's width, wherever the camera is. So `crops.ts`
gives the model smaller pieces:

- **Searching** - square tiles a fifth of the frame wide, overlapping by 40% so a whole
  hand (about 105px) on a seam is still inside one tile, 2 a frame. Once calibrated, only
  the projected window and 15% round it, so fewer tiles
- **Following** - once found, a square three times the hand's size round it, one a frame
- **Lost** - back to searching, starting at the tile nearest where it was

Each crop goes to the model in image mode, as video mode's own tracking can't follow a
crop that moves. Detection and presence confidence are 0.4 rather than 0.5, as a hand
lit by the projector scores lower.

## The projection washes the hand out

The second try found the hand on the dark calibration screen but lost it over a slide.
A webcam on auto exposes for the dark room, so the projected image clips to white in the
camera - and so does a hand in front of it, with the slide drawn across it. No finger
edges, nothing for the model to find.

**Camera exposure** on the card turns it down (`exposure.ts`). It uses the best control
the camera offers to the browser: exposure time switched to manual, else exposure
compensation, else brightness; no slider if it has none. Saved per camera. Turn it down
until the bright parts of the slide stop being flat white in the preview and the fingers
have edges again, then pinch. **Back to auto** hands it back to the camera.

If that isn't enough, the next step is the projector's side: dim the slide under the
tracked hand, so the hand sits in a dark patch the way it does on the calibration screen.
Not built.

In a dark room a hand outside the projected light is nearly black to the camera. A lamp
behind the camera, pointed away from the wall, gives it something to see without washing
out the image.

## Limits

- **Pinch, not touch.** A normal webcam can't tell a finger touching the wall from one
  hovering near it - that needs a depth camera or an IR touch kit. Pinch first, measure
  it, then decide.
- **One hand, no gestures.** No two hands, no pinch to zoom, no choosing tools by
  gesture. Panning with no tool selected is a pinch drag, the same as a pen drag.
- **Secure page only.** `localhost` or https, see [setting it up](#setting-it-up).
- **The projector shines on the hand.** A moving image over the skin makes tracking
  worse than at a desk, and in a dark room the hand is only lit by it. Test under the
  real projector before tuning anything.
- **A small hand, a slower find.** Searching tiles takes up to about a second to sweep
  the frame. Once it has the hand it follows it, so this is only after the hand's been
  lost.
- **The body blocks the image.** A camera off to one side helps, but makes the
  homography matter more. Recalibrate when anything moves.
- **Calibration is per window size.** It maps to window pixels, so calibrate full
  screen and draw full screen.
- **Lag.** Camera, model and filter add up. The card shows the measured camera to pen
  event time where the browser reports when a frame was taken
  (`requestVideoFrameCallback`'s `captureTime`). It doesn't include the projector's own
  delay.
- **Pinching moves the fingertip.** Bringing thumb and finger together pulls the index
  tip a little, so the pen lands slightly off where the finger was pointing. The
  harness's target error includes this; if it turns out to be most of the error, the
  fix is to take the point from a few frames before the pinch.
- **The pen goes to the map, wherever the cursor is.** A pinch over a panel draws on the
  map underneath it, not on the panel.
- **Calibration is keyed by the browser's id for the camera.** Clearing the site's data
  forgets it, and `localhost:5173` and `localhost:5174` are separate sites.

## Privacy

The video never leaves the browser. Frames go from the camera straight into MediaPipe
running in the page, and only the 21 points come out. Nothing is recorded, saved or
sent; the harness's JSON has screen positions and timings, no images. The card says so
whenever the camera is on. See [ethics.md](ethics.md#hand-tracking-camera).

## Tests

In image-viewer's suite (`npm test`):

| File                  | What it checks                                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `homography.test.ts`  | Four pairs map exactly, points in between land where they should, straight lines stay straight under perspective, three points in a line is refused with a clear error |
| `pinch.test.ts`       | A recorded sequence gives the right downs and ups, no flicker at either threshold, losing the hand lifts the pen                                                      |
| `oneEuro.test.ts`     | A still point stays still under noise, a step is followed within a quarter of a second                                                                                |
| `crops.test.ts`       | Tiles cover the frame and hold any 100px hand whole, the follow crop sits round the hand and stays in the frame, a lost hand is looked for first where it was |
| `exposure.test.ts`    | Picks exposure time, then compensation, then brightness, the slider's log scale for exposure time, the constraints for manual and auto, saved per camera |
| `pen.test.ts`         | The three together, and starting fresh after the hand's lost                                                                                                          |
| `calibration.test.ts` | Holding still for a second is found, moving away restarts it, saved calibration round trips per camera and anything broken is ignored                                 |
| `penBridge.test.ts`   | The events for each tool, and a real OpenLayers `Draw` on a test map (jsdom) ending with a freehand line through the pen's points, a rectangle and a closed polygon  |
| `accuracy.test.ts`    | The harness's targets, summaries, rectangle and circle scoring, and when a rectangle or stroke counts as done                                                         |

And `scripts/eval_hand.test.mjs` for the write-up script, run with the other scripts.

The camera, MediaPipe and the React parts aren't unit tested - they were checked by hand
in the browser, as above.
