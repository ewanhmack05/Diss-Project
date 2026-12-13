# Hand tracking for a projected viewer - brief

Build a prototype that lets someone draw annotations on a projected slide with their hand.
A webcam watches the projected image; pinching thumb and forefinger together is "pen
down", opening them is "pen up", and the fingertip moves the pen. The viewer's existing
drawing tools do the rest.

## Why

The viewer is used on a laptop with a mouse. Projected on a wall in a teaching or review
session, the person at the wall can't annotate without walking back to the laptop. This
lets them draw where they're standing. For the dissertation it also gives a measurable
comparison: accuracy and drawing time against a mouse.

## What's there already

- `image-viewer/` is React 19 + OpenLayers 10 + Vite, tests in Vitest. Shapes are drawn with
  OpenLayers' `Draw` interaction, set up from `src/components/annotation/Tools.ts` (line,
  freehand, polygon, arrow, rectangle, circle). `Draw` listens to pointer events on the
  map's viewport element, so anything that produces pointer events can draw.
- `src/components/annotation/Select/useMapSelection.ts` shows how the viewer already
  listens to raw pointer events on the viewport.
- In the dev server, `window.viewerMap` exposes the map for poking at from the console.

## Approach

1. **Track the hand in the browser.** Use MediaPipe's `HandLandmarker` from
   `@mediapipe/tasks-vision` (Apache 2.0) on the webcam stream from `getUserMedia`. It
   gives 21 points per hand at about 30fps. Serve its wasm and `hand_landmarker.task`
   model from the viewer's own `public/`, not a CDN, so it works offline.
2. **Calibrate once per setup.** Full screen, show four targets near the corners. The user
   holds a fingertip on each for a second. From the four camera points and four screen
   points, work out a homography (a 3x3 matrix, solved from an 8x8 linear system) that maps
   camera pixels to screen pixels. Save it in localStorage, keyed by camera, and offer
   "recalibrate".
3. **Pen down and up from the pinch.** Distance between thumb tip (4) and index tip (8),
   divided by the hand's size (wrist 0 to middle knuckle 9) so it doesn't depend on how far
   away the hand is. Use two thresholds, not one, so it doesn't flicker: down below about
   0.25, up above about 0.35. Tune them from real recordings.
4. **Smooth the point.** A One Euro filter on the mapped point: steady when the hand is
   still, quick when it moves. Use an existing small implementation if there's a decent
   one, otherwise it's about 40 lines.
5. **Feed the viewer.** Turn the result into `pointerdown`, `pointermove` and `pointerup`
   events on the map viewport with a fixed `pointerId` and `pointerType: "pen"`. Check
   that OpenLayers takes synthetic events - it tracks pointers by id and listens on the
   document during a drag, so dispatch where it listens. Draw an on-screen cursor where the
   fingertip is, filled while the pen is down, so the user can see what the camera sees.
6. **A switch.** A toolbar toggle, off by default. Turning it on asks for the camera and
   runs calibration if there's none saved. Turning it off stops the camera.

Put it in `src/components/hand-tracking/`. Keep the maths (homography, pinch state,
filter) as plain functions with no browser or React in them, so they test on their own.

## Not in this round

- Real touch (finger on the wall). A normal webcam can't tell touching from hovering; it
  needs a depth camera or an IR touch kit. Pinch first, measure it, then decide.
- Two hands, gestures for pan and zoom, choosing tools by gesture. Panning stays with
  whatever the viewer already does.

## Things that will bite

- **Camera access needs a secure page.** `getUserMedia` works on `localhost` and HTTPS
  only. Opened over a plain-HTTP LAN or ZeroTier address, the browser blocks the camera.
  The machine with the webcam should open the viewer on localhost, or the dev server needs
  HTTPS.
- **The projector shines on the hand.** A moving image over the skin makes tracking worse
  than at a desk. Test under the real projector early, before tuning anything.
- **The body blocks the image.** The camera off to one side helps but makes the homography
  matter more. Recalibrate if the camera or projector moves.
- **Lag.** Camera, model and filter add up to about 60-100ms. Fine for pointing, noticeable
  when drawing. Measure it rather than guess.
- **Privacy.** The video never leaves the browser and nothing is recorded or sent. Say so in
  the UI when the camera turns on, and note it in `docs/ethics.md`.

## Tests

- Homography: four known point pairs map exactly; points in between land where they
  should; a degenerate set (three points in a line) is refused with a clear error.
- Pinch state: a recorded sequence of distances gives the right downs and ups, with no
  flicker at the thresholds.
- Filter: a still point stays still under noise; a step is followed within a set time.
- Event bridge: a pen-down, moves, pen-up sequence produces the matching pointer events on
  the viewport, and a freehand `Draw` on a test map ends with a line through those points.

## Measuring it

Add an accuracy harness: full screen, show 20 targets one at a time, the user pinches on
each, record the error in screen pixels and in millimetres on the wall (from a measured
projected width). Also time drawing a set rectangle and a freehand outline with the hand
and with a mouse. Save results as JSON in `docs/evaluation-data/` and write them up in
`docs/evaluation.md` with the conditions (room light, projector, camera, distance).

Good enough to keep going: median error under 15mm on the wall, pinch never firing on its
own during a minute of moving a hand around, and drawing a rectangle taking no more than
twice as long as with a mouse.

## Done looks like

- The toggle works end to end on a real projector: calibrate, pinch, draw a freehand line
  and a rectangle that save like any other annotation
- Tests for the maths and the event bridge, passing in the viewer suite
- The accuracy harness, run at least once, with results in `docs/evaluation.md`
- `docs/hand-tracking.md` saying how to set it up, the limits above, and what the numbers
  showed
