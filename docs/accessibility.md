# Accessibility and browsers

What works without a mouse or with a screen reader, what doesn't, and which
browsers it's been tried in. Nothing here is an audit. It's what the code does, plus
the contrast, which is measured. Nobody who relies on any of this has tried the viewer.

## What's there

- **Panels are ordinary buttons, fields and lists**, so they can be reached with Tab.
  Icon buttons have names for a screen reader. Menus, popups and errors have roles, so
  they're announced as what they are
- **The map can be focused**, and then the arrow keys pan and + and - zoom
  (OpenLayers' own)
- **The shortcut wheel opens from the keyboard** with the menu key or Shift+F10, and
  the arrows and 1 to 8 pick from it. See [shortcut-wheel.md](shortcut-wheel.md)
- **Light and dark themes**, or whichever the computer's on
- **Less movement** if the computer asks for it, in the 3D view and the shortcut wheel
  only
- **On a tablet**, one finger or a pen draws and two fingers move the map

## Names for a screen reader

Every button, box and slider needs a name to be read out. Checked on 30 December 2026 by
opening each panel and each of its tabs in Chrome and asking the browser what name it had for
each one: 1,091 looked at, counting the toolbar again each time. One had none worth reading, the
zoom out button, which was read as a dash. Both zoom buttons have names now.

That was with nothing saved, so rows in the Saved lists, right-click menus and the forms for
saving weren't in it. **No screen reader has been used.** Having a name isn't the same as making
sense when it's read out.

## Contrast

Panel text on its background, worked out from the colours in
[palette.css](../image-viewer/src/palette.css) with WCAG 2's formula. AA asks for
4.5 for text this size. Everything passes, and
[palette.test.ts](../image-viewer/src/palette.test.ts) fails if a change of colour stops that.

Dark theme:

| Text           | Panel | Raised parts | Under the pointer | Picked row |
| -------------- | ----: | -----------: | ----------------: | ---------: |
| Main           | 14.11 |        12.60 |             11.29 |      10.61 |
| Second         |  7.40 |         6.61 |              5.92 |       5.57 |
| Faintest       |  6.13 |         5.47 |              4.90 |       4.61 |
| Accent (links) |  6.44 |         5.75 |              5.15 |       4.84 |
| Red            |  6.05 |         5.41 |              4.84 |       4.55 |
| Amber          |  8.16 |         7.29 |              6.53 |       6.13 |

Light theme:

| Text           | Panel | Raised parts | Under the pointer | Picked row |
| -------------- | ----: | -----------: | ----------------: | ---------: |
| Main           | 16.68 |        15.34 |             14.21 |      14.13 |
| Second         |  7.31 |         6.73 |              6.23 |       6.20 |
| Faintest       |  5.39 |         4.96 |              4.59 |       4.57 |
| Accent (links) |  5.79 |         5.33 |              4.94 |       4.91 |
| Red            |  5.67 |         5.22 |              4.83 |       4.80 |
| Amber          |  5.53 |         5.09 |              4.72 |       4.69 |

The scale bar and slice number sit over the slide on a chip that's nearly solid, so the worst
case can be worked out too: 12.27 in dark and 14.59 in light. In dark they used to be black on dark
grey, 1.71 at best. Shapes and people's boxes aren't in this, since they depend on what's behind them.

## What doesn't work

- **Drawing and counting need a pointer.** There's no way to place a point, a dot or a
  region of interest from the keyboard
- **What's on the slide isn't described.** A screen reader gets the Saved lists, not the
  map. For a picture of tissue that's hard to do anything useful about
- **Colour carries meaning** in places: cell count dots are told apart by colour alone on
  the map, and so are people's viewport boxes until you find their name

## Browsers

| Browser | State |
| ------- | ----- |
| Chrome  | Everything: the [evaluation](evaluation.md), the [rendering work](rendering.md) and the [playback videos](../playback/README.md) |
| Firefox | Tried on 30 December 2026, version 162 on Windows. Works, after two fixes |
| Safari  | Never tried. It needs a Mac |

**What was tried in Firefox.** 17 of the [playback](../playback/README.md) scenes, which use the
viewer as a person would and check what each one shows: moving round a slide, drawing, counting,
the ruler, adjustments, collections, docking, the 3D view, the gallery, messages, guests and
two people in a session. Run it again with `node record.js --firefox`.

It found two bugs:

- **Signing in failed on the dev server.** In development React starts everything twice, so two
  sign-ins started at once. Firefox stopped the second one when the first left the page, and the
  library then stopped both. Now they share one. A built viewer only starts once, so it
  shouldn't have had this, but that wasn't tried
- **The editor limit couldn't be typed in.** Firefox puts up and down arrows in number boxes, and
  they covered the middle of that one. Clicking it to type made 6 into 7. The arrows
  are gone, and the arrow keys still work

**What wasn't:** the other scenes, how fast it is, and a person using it. Firefox was run by
the recorder without a window, so nobody's sat and looked at it.

What a browser has to have:

- **https or localhost**, for signing in
- **WebGL**, for the slide. Without WebGL2, saved annotations are drawn by OpenLayers'
  layer instead of our own. Firefox has it

## Still to do

1. Run a session in Safari, once there's a Mac
2. Go through the panels with a screen reader, NVDA on Windows
