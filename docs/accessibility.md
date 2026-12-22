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

## Contrast

Panel text on its background, worked out from the colours in
[palette.css](../image-viewer/src/palette.css) with WCAG 2's formula. AA asks for
4.5 for text this size.

| Text           | Dark, panel | Dark, under the pointer | Light, panel | Light, under the pointer |
| -------------- | ----------: | ----------------------: | -----------: | -----------------------: |
| Main           |       14.11 |                   11.29 |        16.68 |                    14.21 |
| Second         |        7.40 |                    5.92 |         7.31 |                     6.23 |
| Faintest       |        5.15 |                **4.12** |         5.39 |                     4.59 |
| Accent (links) |        6.44 |                    5.15 |         5.79 |                     4.94 |
| Red            |        5.10 |                **4.08** |         5.67 |                     4.83 |
| Amber          |        8.16 |                    6.53 |         4.73 |                 **4.03** |

So everything passes on the panel itself, and three fall short while a row's under the
pointer. Amber in the light theme also misses on raised parts of a panel, at 4.35. What
floats over the slide isn't in this, since it depends what's behind it.

## What doesn't work

- **Drawing and counting need a pointer.** There's no way to place a point, a dot or a
  region of interest from the keyboard
- **What's on the slide isn't described.** A screen reader gets the Saved lists, not the
  map. For a picture of tissue that's hard to do anything useful about
- **Colour carries meaning** in places: cell count dots are told apart by colour alone on
  the map, and so are people's viewport boxes until you find their name

## Browsers

Everything measured or recorded so far was in Chrome or Chromium: the
[evaluation](evaluation.md), the [rendering work](rendering.md) and the
[playback videos](../playback/README.md). There's no record of a run in Firefox or
Safari, so treat them as untested.

What a browser has to have:

- **https or localhost**, for signing in
- **WebGL**, for the slide. Without WebGL2, saved annotations are drawn by OpenLayers'
  layer instead of our own

## Worth doing before the write-up claims anything

1. Run one session in Firefox and one in Safari
2. Go through the panels with a screen reader, NVDA on Windows
3. Lift the contrast misses above. They're one colour each in `palette.css`
