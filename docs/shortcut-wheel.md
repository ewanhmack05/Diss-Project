# Shortcut wheel

Right-click the slide and a ring of 8 wedges opens round the pointer, like an
emote wheel in a game. Each wedge is a shortcut the person picked: a shape
tool or a panel. Code is in `image-viewer/src/components/shortcut-wheel/`.

## Using it

- **Hold and let go** - press the right button, move onto a wedge, let go.
  Letting go on the hub (without moving off it) leaves the wheel open.
- **Click then click** - right-click, then click a wedge.
- **Closing** - Escape, a click off the wheel, or a click on the hub. A
  right press somewhere else moves the wheel there. Resizing the window or
  leaving it closes it too.
- **Keyboard** - with nothing else focused (or focus on the map), the menu
  key or Shift+F10 opens it over the middle of the map with slot 1 focused.
  Arrow keys go round, Home and End jump to 1 and 8, Enter picks, 1 to 8 pick
  that slot straight away, Escape or Tab closes and puts focus back.
- **Screen readers** - the wheel is a `menu` of 8 `menuitem` buttons, each
  read as "3: Polygon", with why it can't run if it can't ("Open a
  collection you can edit to draw.") and how to use the keys.
- **Touch** - a long press opens it (the browser's `contextmenu`), then tap a
  wedge.
- **Near an edge** it moves in until the whole ring fits (`placeWheel`).
- **Shift+right-click** gets the browser's own menu, for Inspect or saving
  the image. While a shape tool is on, OpenLayers' Draw already holds the
  browser menu back, as it did before.

## What a slot can hold

- **A shape** - line, freehand, polygon, arrow, rectangle, circle. Opens
  Annotations on Draw with that shape picked. Not while counting cells,
  and not without a collection you can edit - the toast says which.
- **A panel** - Annotations, Gallery, Collaboration, Collections, Messages,
  Cell Count, Ruler, Navigation, Adjustments, Depth. Opens it and brings it to
  the top. Same rules as the toolbar: a guest has no Collections, Messages or
  Gallery, Depth is only for a z-stack, and a panel left off the viewer's
  `tools` isn't there.
- **Empty** - picking it just closes the wheel.

A slot that can't run right now is greyed when pointed at, and picking it
says why in a toast rather than doing nothing silently.

Defaults, clockwise from the top: Freehand, Polygon, Rectangle, Ruler,
Annotations, Gallery, Navigation, Adjustments.

## Settings

The **User** panel's **Wheel** tab (the person at the right end of the
toolbar) has a picture of the wheel and a list of the 8 slots, each a
dropdown. Pointing at a row lights its wedge. **Back to the
defaults** puts the defaults back. A slot can also open the User panel
itself.

Right-clicking a slot has **Swap with** another slot and **Back to default** for
just that one. In the picture it also has **Change to** and **Empty this slot**,
which the list has in its dropdowns. The same shortcut can be in more than one
slot, so changing one never touches another. The menu key works on the
dropdowns. The picture can't be reached by keyboard, but the dropdowns do
everything its menu does.

`WheelSettings` and everything it uses stand alone (their own context,
styles and classes), so it can sit in any panel.

### Where it's kept

As a preference in annotation-store (`/preferences/shortcut-wheel`, see
[its README](../annotation-store/README.md#preferences)), so it follows
the person to any browser or machine. The value is a list of 8 ids
(`"shape:polygon"`, `"panel:gallery"`, `null`).

The browser keeps a copy too, in `localStorage` under
`shortcut-wheel:<user id>`. It's what shows the moment the viewer opens,
before the store answers, and what's used if the store can't be reached.

- **Opening** - the copy shows at once, then the store's replaces it.
  Something changed in this tab before the store answers wins over the
  answer
- **Changing a slot** - into the copy straight away, then to the store
  half a second after the last change, so picking through several
  dropdowns is one request. A swap is one change to both slots (`createSaver` in `src/preferences.ts`).
  Closing the tab sends anything still waiting (`keepalive`)
- **Back to the defaults** - deletes the store's and the copy, so someone
  who's never changed it follows the defaults if they change
- **The store can't be reached** - the copy is marked unsynced
  (`shortcut-wheel:<user id>:unsynced`) and a toast says it's kept in this
  browser. Next time the viewer opens, an unsynced copy is sent up rather
  than replaced by the store's older one (`afterLoad` in `wheelConfig.ts`)
- **Reset in another browser** - nothing in the store and nothing unsynced
  here means it was put back to the defaults somewhere, so this browser's
  old copy is dropped rather than sent back up
- **Guests** - no account, so the store says no (401). Theirs is only in
  the tab (`sessionStorage`), since their id is new every time
- **Switching user** - each person has their own copy and their own row.
  A save waiting for one person is never sent as the next: it stays
  unsynced and goes when they're back

Last save wins between two browsers - it's one person's own setting, so
there's nobody else's change to lose.

## What right-click did before

Nothing of ours. The viewer had no `contextmenu` handler on the map, so the
browser's menu showed. But OpenLayers' `Draw` takes a press from any button
(its default condition only checks modifier keys), so a right-click while
drawing a polygon added a point, and a right-drag with freehand or the
Select tab's lasso drew. The wheel catches right presses on the window in
the capture phase and stops them there, so OpenLayers never sees them -
that's gone. Middle-button pan (`useMapSelection.ts`) and left-button
drawing, selecting and cell counting are untouched. The 3D view sits beside
the map's element, not in it, so right-drag still moves the block there.

The overview map and the scale bar sit on the map but aren't the slide, so the
wheel doesn't open on them. The overview and its magnification have menus of
their own.

Right-clicks in the panels - rows, gallery slides, measurements, map chips -
open their own menus and are left alone. See
[Right-click menus](breakdown/image-viewer.md#right-click-menus).

## Files

- `wheelConfig.ts` - the slot type, defaults, ids, load and save
- `wheelGeometry.ts` - which wedge an angle is in, wedge paths, keeping it on
  screen
- `runShortcut.ts` - whether a shortcut can run, and running it
- `ShortcutWheelContext.tsx` - your slots, per person, loaded from and
  saved to annotation-store
- `src/preferences.ts` - the store's preference endpoints, and the saver
  that holds a save back until changes stop
- `ShortcutWheel.tsx` - the open wheel and its listeners
- `WheelFace.tsx` - the drawing, shared by the wheel and the settings picture
- `WheelSettings.tsx` - the settings
- `wheelMenus.ts` - the slots' right-click menus, tested in `wheelMenus.test.ts`
- `wheel.test.ts` - geometry, config load/save and defaults, what to do
  with what the store has, running shortcuts
- `src/preferences.test.ts` - the endpoints' client and the saver
- `annotation-store/Tests/PreferencesTests.cs` - the endpoints
