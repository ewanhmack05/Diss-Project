# Slide tags

Tags on slides - "Patient 12", "H&E", "Adenoma", "x40" - that anyone signed in
can add and take off, and that the gallery's Filter sheet narrows by. A slide
has any number of them, so it can be patient 12 _and_ H&E _and_ an adenoma at
once, which named groups couldn't do without putting it in three. Every change
is in the history log and can be put back. This is option 3 in
[todo section 13](todo.md#13-grouping-slides-in-the-gallery---tags-built),
done as tags rather than groups: a group is just the slides with a tag.

## What it does

- **Filter by tags.** The Filter sheet's first section is **Tags**: a chip
  per tag with how many slides here have it. Pick any number and the gallery
  shows slides with any of them, together with search and the other filters.
  The arrows step through what's showing. Works docked too. Each card shows
  its tags, and a strip tile has them in its tooltip.
- **Select slides** (in the header's menu, floating only). A click picks a
  slide instead of opening it. The bar at the bottom then says how many are picked, has a
  box to **Add tag** to all of them (it suggests existing tags as you type),
  and **Take off…**, listing the tags any of them have, with how many.
  Right-click the count for **Select all showing** or **Unselect all**. Select
  all picks what the search and filters let through, on every page, in place of
  what was picked. It's greyed out past 1,000 slides, the most the store takes
  at once.
- **Right-click a slide** to add a tag to just that one - an existing tag or
  a new one - or take one off. Works docked and in the filmstrip. Right-click
  one of several picked slides and it's for all of them, including any the
  filters are hiding now, and the menu says how many.
- **Right-click a tag** on a card to show the slides with it, take it off that
  slide, send it, or go to the tag list (floating only).
- **Manage tags** (in the header's menu, floating only) lists every tag with
  how many slides have it, and how many of those this tile server hasn't got.
  Click one to filter the gallery to it; its own menu has **Select its slides**
  (picks them, ready for another tag), **Rename**, **Send** and **Delete**.
  Renaming into a tag that's already there merges them, after asking.
  Deleting asks first. **Tag history** (the header's menu, or from the tag
  list) lists every change by anyone, newest
  first ("Alice deleted Patient 12, 3 slides"), with **Put back** on anything
  that took tags off or renamed them. Right-click a change to show the slides
  with its tag, if it's still there, or copy the line. Taking off, renaming and deleting also
  put up a toast with **Put back**.

A renamed or merged tag that was on in the filter stays on under its new
name. A deleted one comes off.

## Rules

- **One spelling.** A tag is spelt the way it was first typed. "h&e" added
  to a slide when others have "H&E" becomes "H&E". Spaces are trimmed and
  squashed. Renaming can change just the case.
- **Who.** Everyone signed in sees every tag and can change every tag. Nobody
  owns one. The history says who did what, and anything can be put back.
  Guests get no tags (the store gives them a 401). They're in one session on
  one slide, and the Filter sheet tells them tags are for people signed in.
- **Two people at once.** The last save wins. Two people tagging the same
  slide with the same tag at the same moment: the second gets a 409 and tries
  again.
- **Putting back** works the same as for annotations. A tag that was taken
  off goes back on, and a rename or merge goes back, unless the slide has
  that tag again by now or the row's been renamed again since. Adding is
  never undone, so putting back "tagged slides" has nothing to do (a 409).
- **Not live.** Tags load when the gallery opens, after each change you make,
  and on Refresh in the tag history. Someone else's change shows then, not as
  it happens.

## Sending a tag

**Send** in the Tags list opens Messages to pick who, the same as Send on an
annotation group. The attachment (`kind: "slideTag"` in messaging) carries
the tag and the slides that had it then, `{ tag, slideIds }`. Slides are
files, so nothing is copied.

The message has **Open in gallery**. That opens the gallery with search
cleared and the filter on that one tag, so it shows the tag **as it is
now**. If no slide has the tag any more (it's been deleted or renamed), or
the tags couldn't be loaded, the gallery shows **the slides that had it when
it was sent** instead. It says that's what you're looking at, and offers
**Tag them (tag) again**, which puts the tag back on those slides. Picking any
other tag moves on from the sent one. Like an area, a sent tag can't be
added to a collection - messaging gives a 400 for that.

What the viewer reads from a message is checked first (`readSentSlideTag`),
since it's whatever the sender's viewer put there: blank, repeated and
over-long slide ids are dropped, and one with no tag isn't opened.

## How it's stored

annotation-store, [SlideTags/](../annotation-store/SlideTags/): one table,
`SlideTags`. Each row is one tag on one slide (`Id, SlideId, Tag, AddedById,
AddedByName, Added`), unique on `(SlideId, Tag)`. Tagging and untagging are
rows coming and going, so each one is a history entry like any other row.
Renaming changes `Tag` on each row, and a merge deletes the row on a slide
that has both tags. Slides are files on the tiler, so a tag only stores the
slide's id. Nothing checks it against the tiler, and the viewer shows the
ones it has.

`SlideTag` is in `HistoryLog.Entities` (`slideTag`), so every save is logged
without any endpoint having to remember to. History is keyed on a
collection: `ChangeSets.CollectionId` has a foreign key to `Collections`, and
every query over entries matches on it. Tags aren't in a collection, so the
`SlideTags` migration adds one row for them: `CollectionId
00000000-0000-0000-0000-000000000001`, `Kind = Library`
(`SlideTagEndpoints.Library`). It has no members and isn't shared, so
`RoleAsync` and `VisibleTo` never let anyone at it. All the collection
endpoints (`/changesets`, `/collections/{id}`, collection restore and
rollback) give a 404 for it, and `SlideTagsTests` checks that. The other ways
to do this were a nullable `CollectionId` on change sets and entries, which
would have touched every history query, or a second set of history tables,
which would have meant a second copy of the history code.

| Endpoint                                          | What                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /slidetags`                                  | Every tag by name, each with its `slideIds` in order - `[{ tag, slideIds }]`                            |
| `POST /slidetags/add`                             | `{ slideIds, tags }` - each tag on each slide. Ones there already are skipped, and nothing new makes no change set |
| `POST /slidetags/remove`                          | `{ slideIds, tags }` - each tag off each slide, in any case. Ones not there are ignored                 |
| `POST /slidetags/rename`                          | `{ tag, to }` - on every slide. Into a tag that's there already merges them. 404 if no slide has `tag`  |
| `POST /slidetags/delete`                          | `{ tag }` - off every slide. 404 if no slide has it                                                     |
| `GET /slidetags/history?skip=&take=`              | Changes newest first - `{ id, userId, userName, what, created, tags, slideIds, canPutBack }`            |
| `GET /slidetags/history/total`                    | How many there are, for the pager                                                                       |
| `POST /slidetags/history/{changeSetId}/restore`   | Puts that change back, in a change set of its own. 409 if nothing's left to put back                    |

All of them are signed in only. Every write answers with every tag, so the
viewer just takes the list, and with `Change-Set-Id`, which is what the
toasts put back. Tags are POSTed in the body rather than put in the address,
so a tag can have a `/` in it. Tags are up to 64 characters, slide ids up to
200, and one request takes up to 1,000 slides and 20 tags.

The viewer side is [gallery/slideTags.ts](../image-viewer/src/components/gallery/slideTags.ts)
(the calls and everything worked out from them),
[useSlideTags.ts](../image-viewer/src/components/gallery/useSlideTags.ts),
[SlideTagControls.tsx](../image-viewer/src/components/gallery/SlideTagControls.tsx),
and the Tags section in [galleryFilters.ts](../image-viewer/src/components/gallery/galleryFilters.ts)
and [GalleryFilterMenu.tsx](../image-viewer/src/components/gallery/GalleryFilterMenu.tsx).

## Tests

- annotation-store: `SlideTagsTests`, 26 tests. Adding, with one spelling
  whatever the case, spaces squashed and each tag once, and nothing new
  making no change set. Blank, long and too many turned down. Taking off in
  any case, and the last one going. Anyone signed in changing anyone's
  tags, and guests refused. Renaming, changing just the case, merging, and a
  404 for a tag nobody has. Deleting. Putting back a delete, a take-off (not
  over a slide tagged again since), a rename (not over a later one), a
  merge, twice, and an add. The history's lines and names once a tag's gone,
  and both names in a rename. The library collection staying out of reach
  through every collection endpoint, and a collection's change set being
  refused here. They run on SQLite and on Postgres
  (`ANNOTATION_STORE_TEST_POSTGRES`), which runs the real migration and the
  COPY that writes history
- messaging: `ASlideTag_IsSentAndReadBack_ButCantBeAdded`,
  `ASlideTag_NeedsItsSlides`
- image-viewer: `gallery/slideTags.test.ts` covers each slide's tags, the
  tags on picked slides, tidying and matching what's typed, the filter after
  a rename, merge or delete, slides the tiler doesn't have, when a sent tag
  shows as sent, history lines, and the calls: URLs, bodies, the change set
  header, and the store's messages. `gallery/galleryFilters.test.ts` covers
  filtering by tags and the Tags chips' counts. `messages/messages.test.ts`
  covers the attachment and reading what was sent

## Still to do

- **Live updates.** Tell the hub when tags change, so open galleries
  reload. Today a change shows after your own change or Refresh.
- **The address.** `?tags=` next to `?slide=`, so a link opens the filter.
- **Tags with a key** - `patient: 12`, `stain: H&E` - so the Filter sheet
  could have a section per key. Plain tags cover it for now.
- **A session over a tag** - see
  [todo section 13](todo.md#13-grouping-slides-in-the-gallery---tags-built).
