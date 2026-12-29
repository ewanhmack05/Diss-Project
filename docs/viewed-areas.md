# Viewed areas on the minimap

Idea: the minimap keeps track of which parts of the slide you've looked at,
like the shroud lifting off a game map as you explore it. Anything you haven't
been to yet stays covered.

The first three steps are built: a live shroud, your own, saved so it carries on
next time, and a session's host seeing what everyone in it has viewed. The rest is still the idea written up, with what it would need here.

## What's built

The eye button above the minimap turns it on. The minimap still follows you,
dimmed except where you've been. A second button, there while the eye is on,
switches it to the whole slide to see what's left. Clicking a dimmed area takes
you there. It keeps track from when you open the slide,
whether it's showing or not, and going to another slide and back keeps it.

On a brightfield slide it also says how much of the tissue you've viewed, under
the minimap - see [Knowing it was all of the tissue](#knowing-it-was-all-of-the-tissue).

An area counts once all of these have been true for `(LOOKS - 1) * LOOK_EVERY_MS`:

- It's on screen at `VIEWED_MAGNIFICATION` or closer, going by the slide's own magnification, then
  its pixel size, and x40 if it gives neither. A slide scanned below that counts
  at full zoom
- No panel, dialog or the minimap is over it, to within about 64 screen pixels
- The browser tab is showing, and the map's tiles have finished loading

The rules and the maths are in
[viewedMask.ts](../image-viewer/src/components/viewed-areas/viewedMask.ts), and
the drawing is in
[ViewedAreas.tsx](../image-viewer/src/components/viewed-areas/ViewedAreas.tsx).

What it gets wrong or leaves out:

- On a very big slide one screen is tiny. At x8 on slide 003 it's about four
  pixels of the small minimap with the whole slide showing, so hover to enlarge
  it, or go back to following
- A tile that fails to load still counts, as the map says it's finished
- What's on your screen while following someone counts as yours

### On a z-stack

Each slice has its own viewed areas, percentage and record, and the minimap shows
the slice you're on. Stepping through quickly doesn't count, or ask the store for
every slice on the way.

In 3D the same rule is worked out for each place on the slice, as the near side of a
turned block is closer than the far side
([blockView.ts](../image-viewer/src/components/depth/blockView.ts), `blockLook`):

- It's for the slice that shows: the front one of a solid block, or the back one
  from behind. With a gap between slices it's the slice you're on
- Seen at a slant it counts by its narrow side, so you have to be closer. Edge on it
  never counts
- The picture there has to be as sharp as x8. The block isn't, and nor is the sharp
  slice on a big slide, so the part on screen is loaded from finer tiles once you're
  close (`closeUpFor`)
- Nothing that's cut away, not drawn, or fainter than half solid counts, or has
  another slice's tissue in front of it, to within about 64 screen pixels

What it gets wrong or leaves out in 3D:

- The rest of the block doesn't count, such as a cut face or the other slices with a
  gap between them. You can see them, but not as sharply
- With a gap between slices, the ones in front are in the way close up. Start
  **Slices drawn** at the slice you want
- The slice numbers are the order of the files. Adding or removing a section moves
  what's saved onto the wrong slices

## Who it's for

- **The pathologist reading the slide** - shows an area they may have missed,
  while they can still go back to it
- **Someone reviewing the case** - shows whether all of the tissue was viewed
  and, if not, which parts were. That makes it an audit record

## What it looks like

An overlay on the minimap, drawn the way an AI heatmap would be: a see-through
layer over the slide, not a grid of boxes to tick off.

- Unseen areas are dimmed, but the tissue still shows through so you can tell
  what's left
- The dimming lifts as you pan, with soft edges
- Clicking a dimmed area could take you there
- It can be switched off, as some people will find it distracting

Games often have a third state between hidden and visible: explored, but not in
view now. The minimap has that already, as the box shows where you are now.

## What counts as viewed

This is the main decision. A slide opens fitted to the screen, so if being on
screen was enough, the whole shroud would lift before you'd done anything.

Suggested rule: an area counts once it's been on screen

- at or above a set magnification, and
- for a short time, so flying past on the way somewhere else doesn't count

The settings in viewedMask.ts are placeholders to try, not researched numbers. A
pathologist should set the real ones, and they may differ by type of case.
Keeping the highest magnification each area was seen at, not just yes or no,
would let a reviewer ask "what was seen at x20?" later.

**It records what was on screen, not what was looked at or noticed.** The wording
in the viewer should say "viewed" and never "checked" or "reviewed".

## How it would work here

- **Knowing where you are** - done. `MapNode.tsx` already works out the view's
  centre, zoom, rotation and size on every move, for the viewport boxes
- **Remembering it** - done, as a small picture of the slide, 1024 cells along
  its longer side. It's a grid underneath, but smoothed when drawn so it doesn't
  look like one. Each cell is only viewed or not. A reviewer might want the
  highest magnification each was seen at, which would be a new column
- **Drawing it** - done, an image layer on the overview map, under other people's
  viewport boxes
- **Showing the whole slide** - done. The minimap normally follows you, at about
  3.7 times the width of your view, so zoomed in it couldn't show what's left
  elsewhere. A button switches it to the whole slide. It did that by itself at
  first, but that made the minimap harder to get around with

## Saving it for a reviewer

Built. Only you can read yours, unless you join a session whose host can - see
[The reviewer's view](#the-reviewers-view). There's one record per person per
slide, or per slice of a z-stack, in annotation-store's `ViewedAreas` table, with when it was started and last
added to. The endpoints are in its
[README](../annotation-store/README.md#viewed-areas).

- **When** - every 5 seconds if there's anything new, and as you leave the slide or
  close the page. If the store can't be reached it says so once and keeps trying
- **Only ever adds** - the viewer sends the cells that are new and the store adds
  them to what's there. Two tabs, or two computers, can't undo each other
- **One record for each rule** - the rule it was recorded under (`x8 for 250ms,
  1024 cells`) is part of the key, since two rules can't be compared. So changing a
  setting in viewedMask.ts starts everyone's shroud again. The old records stay,
  and changing it back brings them back
- **No history** - the log keeps every change for good, and this changes constantly
- **No way to clear it** - there's no button or endpoint for it, as it's meant to
  be a record
- **Guests** - nothing's saved, theirs lasts until they reload

It's the viewer that says what was viewed, so someone who can call the API could
send anything. Fine for picking up where you left off. An audit record would need
more than this.

## The reviewer's view

The host of a session can see what everyone in it has viewed on its slide. It's in
the Collaboration panel's People list, under Active: how much of the tissue each
person's viewed, and an eye to show it. **Everyone** at the top is all of them
added together, so what's left dim is what nobody has viewed.

The dimming goes on the slide as well as the minimap, lighter, so the host can zoom
into a gap and see what was missed. A note at the top says whose it is, with **Stop
showing**. It's kept up to date every 5 seconds while the list is open or someone's
showing. The code is in
[ReviewContext.tsx](../image-viewer/src/context/ReviewContext.tsx) and
[review.ts](../image-viewer/src/components/viewed-areas/review.ts).

- **In 3D it's only on the minimap** - the block itself isn't dimmed
- **Off unless the host turns it on** - **Show me what people viewed**, when they
  start the session. It can't be changed after, so nobody joins and finds out later.
  Sessions from before this are off
- **People are told** - the invite says so before they join, and the Session tab
  says so while they're in it
- **Everything on the slide** - from before they joined as well, as a reviewer
  wants to know if it was covered at all. The invite says that too
- **The host only** - annotation-store checks, not just the viewer
- **After it's ended** - the host can still look, but not at anyone who's left or
  been taken out
- **Looking isn't viewing for them** - what the host looks at counts as the host's
- **Guests aren't in it** - nothing's saved for them
- **One slice at a time** - on a z-stack it's all for the slice the host is on, so
  the numbers change as they step through
- **Changing the rule empties it** - only records made under the viewer's current
  rule show, so settle viewedMask.ts first

## Knowing it was all of the tissue

"60% of the slide viewed" doesn't mean much when most of a slide is empty glass.
"All of the tissue" needs something that knows where the tissue is.

So the percentage is of the tissue. The viewer gets one small picture of the slide
from the tiler, a pixel to each cell, and goes by colour
([tissue.ts](../image-viewer/src/components/viewed-areas/tissue.ts)): a cell is
tissue if it has any real colour in it, or is dark.

It leans towards calling things tissue. Glass taken for tissue only leaves the
number a bit low. Tissue taken for glass would let it say 100% with some never
viewed. The 3D view has a stricter test (`tissueAlpha` in `volume.ts`), but it lost
the pale tissue on slide 003, so the cut-off here is 8 rather than 20:

| Slide | Cut-off 8 | Cut-off 20 |
| ----- | --------- | ---------- |
| 000   | 5.0% of the slide is tissue | 4.6% |
| 003   | 29.7% | 28.2% |

- It's only been tried on those two slides, by eye. A pathologist should check it
  before anyone relies on the number
- Dust and specks count as tissue, so it can stick just short of 100%. It never
  rounds up to 100%
- There's no number on fluorescence, which is bright on black, or on a flat slide that
  doesn't say which kind it is. A z-stack doesn't say either, but it's taken to be
  stained tissue, as the 3D view does. Tried by eye on Kartasalo's liver only
- The shroud covers glass and tissue alike, so it doesn't depend on any of this

## Order to build it

1. ~~**Live shroud**~~ - built. Your own, on a flat slide and on each slice of a z-stack, in 2D and 3D
2. ~~**Saved**~~ - built. Carries on where you left off
3. ~~**Reviewer's view**~~ - built. A session's host picks a person, or everyone
4. **Tissue** - ~~how much of it was viewed~~ (built), and jump to the next bit
   that wasn't

## Questions to settle

- What magnification and time count as viewed, and who sets them?
- Does it count while you're following someone or they're presenting, when
  they're the one moving your screen?
- Does the pathologist always see it, or only near the end? Seeing it might make
  people clear the map instead of reading the slide
- How long is a record kept? A host can see one now, and it's a record of a
  person's work, so it belongs with the questions in [ethics.md](ethics.md)
- On a z-stack each slice is separate, so there's no number for all of it. Would a
  reviewer want one, or is being on every 5th slice enough?
