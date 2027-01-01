# Todo

Grouped by area, most important first, except 14 and 15, which are at the end
so links to the others still work. Version control is the dissertation's focus,
so it comes first and gets the most detail. Sizes are rough: small is an
afternoon, medium a few days, large a week or more.

## Done

- **Word filter on labels, notes, and group and session names** - stars wherever they're
  shown. Edit boxes, Copy and exports keep what was typed, and clinical words ("anal canal",
  "ABO group") are left alone, which Messages got wrong before. See the
  [README](../image-viewer/README.md#text-filter)
- **Collaboration, Messages and Collections along the top and bottom** - history, a timeline
  and the people list go across instead of one thin column, and going back and importing are
  side by side
- **Tried in Firefox** - 17 of the playback scenes, sessions with two people included. It
  found two bugs, both fixed: signing in failed on the dev server, and clicking the editor limit
  changed it instead of letting you type. See
  [accessibility.md](accessibility.md#browsers)
- **Panel text passes AA for contrast** - three colours changed, and a test keeps them there. The
  scale bar and slice number were black on dark grey, and follow the theme now. See
  [accessibility.md](accessibility.md#contrast)
- **Every Send button's been tried** - what's picked, a group of annotations and a whole
  collection have a playback scene, `sending`, with someone adding each
- **Navigation, the overview and viewed areas in 3D** - the Navigation panel moves
  the camera instead of the map hidden under it, the overview shows the slice facing
  you with an outline round what's on screen, and zooming in goes down to full detail.
  Viewed areas are kept for each slice of a z-stack, in 2D and 3D. See
  [viewed-areas.md](viewed-areas.md#on-a-z-stack)
- **Viewing a big count no longer freezes the page** - 450k dots blocked it for
  over 4s on View and again on Hide, now about 0.25s and nothing. Someone
  else's edit doesn't draw a viewed count again or move the map back to it
  either. See [rendering.md](rendering.md#big-counts-without-the-freeze---2026-12-22)
- **Smooth edges round the scan, as a preference** - off by default. On, the
  blocky steps where the scan meets the black are rounded off with a soft rim
  in the slide's background colour. It's in the user panel, kept as
  `smoothEdges`. See [tiler.md](breakdown/tiler.md#5-serving-one-tile)
- **The Saved lists show every group**, annotations and cell counts - folded, with its full count and 50
  a page of its own, so an older group isn't cut short or pages away. See
  [image-viewer.md](breakdown/image-viewer.md#11-the-saved-lists)
- **Hover an annotation for its details** - area and perimeter (length for a
  line), its group, and everything its Saved row shows, in a small box by the
  pointer. A click opens it on the Saved tab. See
  [image-viewer.md](breakdown/image-viewer.md#hovering-an-annotation)
- **Right-click menus** - on saved annotations and cell counts (Edit, Add to
  group, History, Send, Delete), everything else on the
  Annotations and Cell Count tabs, the Navigation panel, the overview, the
  Depth tab and the 3D view, adjustment sliders and presets, the invite link,
  people in a session and their names over the slide, groups,
  the Collections panel (put a change back from the History list, show only
  changes like it, copy what an import couldn't use), conversations, messages and things sent in them,
  your details and the wheel's slots on the User tab,
  gallery slides (tags, Select, Copy link) and ruler measurements,
  which can be zoomed to, copied or converted to an annotation named with their
  length. See
  [image-viewer.md](breakdown/image-viewer.md#right-click-menus)
- **Right-clicks everywhere** - the browser's menu no longer opens. Toolbar
  buttons, title bars, text boxes, highlighted text and the documentation page
  have menus, and so does every tab. See [right-clicks.md](right-clicks.md)
- **User panel** - its own button at the right end of the toolbar, always
  there. An Account tab with who you are, Switch user and Sign out (out of
  Collaboration), and a Wheel tab with the shortcut wheel's settings (out
  of Collaboration's Wheel tab)
- **Documentation page** - every `.md` file in the repo on one page of its own,
  with grouped contents, search and previous/next, from **Documentation** in the
  user panel. Guests can open it too. It's separate from the viewer, so the
  viewer loads no slower. See
  [image-viewer/README.md](../image-viewer/README.md#documentation-page)
- **Interactive demos** - the design work from along the way, running in the
  documentation page: the two pathologists sketch, the tab redesigns and the
  earlier panels. See
  [image-viewer/README.md](../image-viewer/README.md#interactive-demos)
- **The gaps in the docs** - how to [use the viewer](using-the-viewer.md) with
  every shortcut, [the whole system on one page](overview.md),
  [troubleshooting](troubleshooting.md), and what's known about
  [accessibility and browsers](accessibility.md)
- **Shortcut wheel** - right-click the slide for a ring of 8 shortcuts,
  like a game's emote wheel: a shape tool or a panel in each slot, empty
  allowed. Hold and let go, or click then click. Keyboard and screen
  reader reachable (menu key or Shift+F10, arrows, 1 to 8). Set in the
  **User** panel's **Wheel** tab, per person, and kept in annotation-store
  (`/preferences/{key}`) so it follows them to any browser. Right presses no longer reach
  OpenLayers, so they stop adding points to a polygon or lasso. See
  [shortcut-wheel.md](shortcut-wheel.md)
- **Slices drawn is one bar** - a handle at each end instead of two
  sliders, still keyboard reachable per handle
- **Our own WebGL layer** for saved annotations, now the default -
  arrowheads and circles as one instance each, buffers built once so the
  view moving never rebuilds them, two detail levels kept per chunk.
  Checked pixel for pixel against OpenLayers' layers and timed at 10k, 25k
  and 50k. OpenLayers' layer is `?renderer=webgl`, and what a browser
  without WebGL2 gets. See
  [rendering.md](rendering.md#our-own-webgl-layer---2026-12-09)
- **Telling sessions apart** - new sessions are named with when they
  started ("Bob Hughes's session, 17 Nov 14:05"), each row in the
  Collections tab says when it started or ended, and ended ones fold under
  **Ended (n)**. Ending one nothing happened in deletes it, so empty ones
  don't pile up. Reopen is filled so it doesn't look greyed out
- **Pagination** - annotations and cell counts, with first/last and a
  page number you can type (51k annotations is 1,021 pages)
- **Collab tab** - split into sub tabs, a lot less text
- **Viewport boxes per person** - click someone's chip to switch their box
  on or off, hover to see it picked out even when it's off. On by default
  in a small session, off in a large one. Your choice only, nobody else
  sees it, and it's kept past a reload (in the tab, per person signed in)
- **Small vs large sessions** - an edit link lets in the first `maxEditors`
  editors, the host included. The host picks the number when they start
  the session (1 to 50), starting from the viewer's `maxEditors` in
  [index.tsx](../image-viewer/src/index.tsx) - 6 if that isn't set. It's
  saved on the session and can't change after. Anyone joining after that comes in view
  only. It only limits joining - the host can still make anyone an editor.
  When an editor leaves or is made view only, the next person through the
  link can edit again. Rules in
  [SessionSize.cs](../annotation-store/Collections/SessionSize.cs)
- **Guests** - an invite link opened without an account offers to join as
  a guest under a typed name, view only. The hub mints a short-lived token
  (guest id, session id, expiry - no name), annotation-store lets it read
  that one session, and the name only lives in the hub's room. Names go
  through obscenity in the viewer. Guests can make an account to edit,
  from their own tab or when the host asks them. See
  [guests.md](guests.md)
- **Simulated people** - `scripts/simulate_session.py <invite link>` joins
  made up people to a session and has them move round live, for testing
  large sessions without other people (see the
  [scripts README](../scripts/README.md#simulated-people-in-a-session))
- **Stress testing** - [seed_stress.py](../scripts/README.md), OpenLayers vs
  WebGL numbers in [rendering.md](rendering.md), OpenTelemetry into the
  Grafana [dashboard](../dashboard/README.md)
- **Ruler** is shared live
- **Bulk changes over 20k** - deletes, recolours and new groups go in
  batches the store accepts (it took at most 20,000 ids, and a 21k delete
  failed silently)
- **Soft delete and change sets** (version control step 1, since replaced
  by the history log below) - annotations,
  groups, cell counts, image adjustments and collections are only hidden
  when deleted (`Deleted`, `DeletedIn`), never removed. Every write goes in
  a change set - who, what, when - and the viewer sends one
  `Change-Set-Id` with every batch, so a 21k delete is one change.
  `POST /changesets/{id}/restore` puts a change set's deletes back, any
  time, and the Select tab's Undo uses it - the delete is no longer held
  back for 8s. See
  [annotation-store.md](breakdown/annotation-store.md#11-history-and-change-sets)
- **History log** (version control step 2, the store half) - a `history`
  schema apart from the data, with what every change did to every row: a
  delete keeps the whole row, an edit the columns it changed, before and
  after. Written with every save in the same transaction, so nothing can
  change without it. The live tables only hold what's there now - soft
  delete's `Deleted` and `DeletedIn` are gone, and the migration moved every
  soft-deleted row into the history. Putting a change back now undoes what it
  changed too, so a deleted group comes back with what was in it. See
  [version-control.md](breakdown/version-control.md#4-the-history-area)
- **Collection history** (version control step 4, the collection half) -
  the Collections panel's History tab lists every change in the collection
  you're in: who, what, when. Editors can put back anything a change
  deleted, long after the Undo toast's gone, and everyone sees it come back
  live. The restore answers with the rows it put back, so nothing loads
  again. See
  [image-viewer.md](breakdown/image-viewer.md#history---putting-deletes-back)
- **One row's timeline and going back on it** (version control steps 4 and 5,
  the rest of them) - History on a Saved row lists everything that's happened
  to that annotation or count, each change from and to. Editors can put it how
  it was at any point, which undoes everything since, whoever did it, and is a
  change of its own. A page first says what would change. If someone's changed
  it since you opened it, it's turned down rather than undoing what you haven't
  seen. A deleted row can come back on its own too, from its name on the change
  that deleted it. See
  [version-control.md](breakdown/version-control.md#going-back-on-one-row)

- **Snapshots and putting a whole collection back** (version control steps 3
  and 5) - a change opened in the History tab can put the whole collection back
  to how it was just after it: rows added since are taken out, rows deleted
  since come back, and everything else goes back, whoever changed it. It's a
  change of its own, so it can be gone back on. A snapshot of what can change is
  taken every 5,000 entries, so working that out only has to undo what's since
  the nearest one. Everyone else's viewer loads the collection again. See
  [version-control.md](breakdown/version-control.md#putting-a-whole-collection-back)
- **Evaluation** (version control step 7) - conflicts, text merging, latency,
  history cost and rendering, all simulated. See [evaluation.md](evaluation.md)
- **Messaging** - its own [service](../messaging/README.md) with its own database:
  one to one conversations and a chat for the session you're in. The hub only says
  something's waiting, so a faked notice shows nobody anything. The viewer's Messages
  tool is an inbox, with a list that folds down to a rail. See [messaging.md](messaging.md)
- **Sending things** - **Send** on saved annotations and counts, both kinds of group,
  what's picked on the Select tab and collections. **Attach** sends the area you're
  looking at, or an invite to your session. What's sent is a copy, however big
- **Looking at what's sent** - a preview on each card and **View** on the map, in
  its own colours, without keeping anything. **Add to my collection** adds it as new rows
- **Where something came from** - adding something sent records who sent it, the
  message, the collection and which row each new one was copied from. History says
  "Added 2 annotations from Bob". This is a recorded parent for a copy between
  collections, for [personal vs session as branches](#things-to-decide-before-building)
- **Cell count groups** - the same as annotation groups, merging and first change
  wins included, and they go through history, put back, rollback and snapshots
- **Invites are messages** - Invite on the Users tab opens your conversation with them
  and sends it there, so they can be offline and nothing pops up. `InviteUser` is gone
  from the hub
- **Gallery** - every slide the tiler has, as cards or a filmstrip, docked or
  floating, and moving between them without a reload: one map, new tiles and
  view, annotations redrawn, panels left open. The address follows the slide.
  The tiler gives names, kinds, channels and a square thumbnail from the middle
  of the slide; annotation-store counts collections and live sessions per
  slide. Invites, sent things and the Users tab can go to another slide now.
  See [gallery.md](gallery.md)
- **Gallery for a big set** - tried on the 200-slide TCIA
  Hungarian-Colorectal-Screening set. Search by name, a Filter sheet like the
  Saved lists' (kind, z-stack, objective, channel, collections, people on it
  now), cards 24 to a page, a scrollbar along the bottom dock that can be
  reached, thumbnails that try again before falling back, and a tiler that
  lists 200 slides in 0.06s after a restart instead of 50s. See
  [gallery.md](gallery.md#finding-a-slide)
- **On the map tab** (phases 1 to 3 of [layers.md](layers.md#9-phases)) - the
  Collections panel opens on where you're working and how much of it is on the
  map, with a chip per person and per group to show or hide, and why anything's
  hidden. A dot on the Collections button says something's off the map. The
  Select tab is only picking now
- **Z-stacks** - a slide can be a volume, one slice per section. volume-prep
  converts and lines up serial sections (rigid), the tiler serves them, and the
  Depth tab steps through them. Two sets are in: 15 sections from EPFL and 47
  from Kartasalo, both mouse liver. See [zstack.md](zstack.md#9-phases)
- **3D view** - the same slices as a block in three.js: cut on X, Y or a
  diagonal, how many slices, opacity, true depth, a gap between slices. The gap
  between liver sections 9 and 10 shows as a break. A Z cut was built and taken
  out, as Slices drawn already did it
- **Annotating at a depth** - a shape is on the slice it was drawn on, a range
  or every slice, and its slices can change after saving, with conflicts checked
  under either policy. A count stays on the slice it was counted on. All of it
  goes through history, put back, rollback, snapshots and files. Moving
  between slices couldn't be put back at first - the columns that go back were
  listed by hand in four places, and slices weren't in any of them. A test now
  fails for a column that's in neither the list that goes back nor the one
  that's fixed. See
  [version-control.md](breakdown/version-control.md#slices-go-back-together)
- **Four gaps in the history closed** - renames, sharing, ending a session,
  members and links are logged (never a link's code). Two people in the same
  box each save only their own typing, so the history says who wrote what. A
  form left open can't put old text back after a put back, a timeline step or
  a whole collection rollback. Every row a change deleted can be found and
  opened. See
  [version-control.md](breakdown/version-control.md#labels-and-notes)
- **Working together in 3D** (all six phases) - the slice live, who's in 3D,
  other people's cameras, Follow and Present in 3D, look here, and markers. A
  marker is three clicks: a corner, the opposite corner, then how deep. See
  [volume-live.md](volume-live.md#5-phases)
- **Four viewers read** - Cytomine 2013, xOpat, PIMIP and CytoBrowser, in
  [background.md](background.md#read-and-noted). What came out of them is in
  [section 12](#12-ideas-from-the-reading)
- **Reopening a quiet session loads it again** - changes made while you were
  looking at it read only (by a script, say) had no room to come through, and
  Reopen kept the same collection id, so they didn't show until a reload. The
  collaboration playback scene saves one behind the viewer's back and checks
  it's there after Reopen
- **Cell count groups in GeoJSON files** - a count's group goes in the file as its
  `group`, with the file's `cellCountGroups` holding their notes, and comes back on
  import. The import preview lists them
- **Live things know the slice** - a count in progress is on the slice it
  started on, the host's for a shared count or comparison (`Slice` on their
  settings in the hub). Joining goes there, on another slice its dots are hidden
  and a click doesn't add to it, and it saves there. Someone's half-drawn shape,
  ruler or presented count only shows on its own slice. The depth playback scene
  tries a click off the slice
- **A save the store turns down is put back** - for everyone, not just you. A new
  annotation or count comes off again, a delete comes back, a colour, group or
  slices go back to what's stored, and a bulk delete that half went in is
  restored whole. A failed save doesn't stop the Saved list working any more.
  The collaboration playback scene turns one of Sam's saves down and checks it's
  gone off Jo's map. See
  [image-viewer.md](breakdown/image-viewer.md#10-saving---optimistic-writes)
- **Catching up without reloading** - after being disconnected, or when someone
  leaves just after a change, everyone loads the list again quietly, with open forms
  left open. Before, a viewer that closed before its save was answered left it on
  everyone else's screen, and anyone who reconnected never saw what they'd missed.
  With it: a bulk delete that fails and can't be put back offers **Try again**
  rather than losing them off the map, and someone made an editor more than 15
  minutes after joining can edit live. See
  [Catching up](breakdown/image-viewer.md#catching-up)
- **Playback videos** - `node record.js` in [playback](../playback/README.md) remakes
  them all, one for each tab and one of a whole case on the `kliver` sections, and
  each scene checks what it shows

## 1. Version control

All seven steps are done (see Done), the last one simulated only: every write
is in a change set that says who did what, and the history schema keeps what
each change did to every row, before and after. How it's built, across the
services, is in [version-control.md](breakdown/version-control.md). The Yjs
history for a label or notes box is dropped when the last person closes it.

### The steps, in order

Each one builds on the one before.

| #   | Step                                              | What it means here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Size   |
| --- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | ~~Soft delete~~                                   | Done, then replaced by step 2 - deleted rows are kept in the history now, not hidden in the live tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | medium |
| 2   | ~~History log~~                                   | Done in the store - `history.Entries`, one row per row a change touched, under its change set. This is the "user log" too - who did what is in it, so it doesn't need a store of its own. The History tab's detail page shows each changed field from and to (label, notes, colour as swatches, groups by name, "10 annotations" for a bulk recolour). One edit is one History row too - an open edit form sends one `Change-Set-Id` with every autosave, and the store folds repeat updates to a row in one change set into one entry, from how it was when the form opened to how it was when it closed | large  |
| 3   | ~~Periodic snapshots~~                            | Done - a snapshot of what can change, every 5,000 entries, so a whole collection can go back to any change. See [version-control.md](breakdown/version-control.md#putting-a-whole-collection-back)                                                                                                                                                                                                                                                                                                                                                                                                        | medium |
| 4   | ~~Viewing history~~                               | Done - the collection's timeline is the History tab, with put back, and each change shows what it changed, from and to. Every annotation and count has a timeline of its own, from History on its Saved row                                                                                                                                                                                                                                                                                                                                                                                               | medium |
| 5   | ~~Rollback~~                                      | Done at all three sizes - a change set (unless someone's changed it since), one row to any point on its timeline, and a whole collection to any change                                                                                                                                                                                                                                                                                                                                                                                                                                                    | medium |
| 6   | ~~Policy for two or more people editing at once~~ | Done - labels and notes merge (Yjs); colour, group, slices and a group's name and notes are last write wins or first come wins, picked per session; locking is for the write-up. Checked per field, from the value a save started from. See [version-control.md](breakdown/version-control.md#8-two-people-changing-the-same-thing)                                                                                                                                                                                                                                                                       | large  |
| 7   | ~~Evaluate it~~                                   | Measured - see [evaluation.md](evaluation.md). Everything's simulated, so real people are still to come                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | large  |

### Things to decide before building

- **Where the order comes from.** Decided: annotation-store's own.
  `history.Entries` has a counting `Id`, and timelines, restores, rollback and
  snapshots (`UpToEntry`) all go by it. There's no version number per item -
  conflicts are checked per field, from the value a save started from. The hub's
  `seq` resets when a room empties and isn't in the log (see
  [realtime-hub known gaps](breakdown/realtime-hub.md#12-known-gaps)).
- **Change sets, not just rows.** Done - every write is in one, and batches
  share one through the `Change-Set-Id` header. A Select tab recolour, a
  group merge and an import are each one change set, with an entry per row
  under it.
- **Who can put a change back.** Any editor can, for anyone's change - it's
  rollback, not undo. The other option is only the person who made it plus
  the host. It's one check each side if it changes: `canRestore` in the
  viewer's `collections/history/history.ts` and the Editor check on
  `POST /changesets/{id}/restore` in `History/ChangeSets.cs`.
- **Log the change, the state, or both.** Decided for step 2: the change,
  per row - the changed columns before and after for an edit, the whole row
  for a delete, nothing for a create. The live tables are the current state,
  so nothing needs replaying to read it. Snapshots (step 3) only matter for
  putting a whole collection back to a point in time.
- **Database support.** Decided: Postgres has no system-versioned
  (temporal) tables, so it's a `history` schema written by annotation-store
  in the same transaction as the change - from EF's change tracker on every
  save, not a trigger, which keeps who did it and the change set id without
  extra work. A separate history service with its own database was ruled
  out - see [version-control.md](breakdown/version-control.md#why-not-a-separate-service).
- **Who can put a whole collection back.** Any editor for now, the same as
  putting a change back, though it undoes far more. It's one check each side if
  it should be the host only: `canRollBack` in the viewer's
  `collections/history/rollback.ts` and the Editor check on
  `POST /changesets/{id}/rollback` in `History/CollectionRollback.cs`.
- **Soft delete knock-ons.** Gone with soft delete - deleted rows are in
  the history, and a deleted group comes back with what was in it.
- **Undo vs rollback.** Undo is "take back my last change" and only touches
  your own edits - the command pattern, or Yjs's `Y.UndoManager` for text.
  Rollback is "put this back how it was at 3pm" and touches everyone's. They
  need different UI and behave differently when someone else has edited the
  same thing since.
- **Catching up.** The hub doesn't replay ops someone missed - they load the
  whole list again. With a history log a client could ask for "everything
  since version N" instead - the same idea as a game sending the changes
  since the last state the client acknowledged.
- **Personal vs session as branches.** A personal collection and a session
  are close to branches. Copying your own annotations into a session is a
  merge. Worth a paragraph even if it isn't built.

### Policies for two people editing the same thing

| Policy                                                   | How it behaves                                                                            | Built with                                                                                                                                                                                                  | Games / tools parallel                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Last write wins (built - a session's "Last change wins") | Later save silently replaces the earlier one, and the store counts it                     | Nothing, plus the save's was so the store can count what it overwrote                                                                                                                                       | Simple state sync where the server takes the latest input |
| First come wins (built - "First change wins")            | Second save is refused with a 409, and they're shown what changed and by whom, and choose | Per field, not a row version: the save sends the value it started from, and it's refused if that's changed since and it would change it again. A row version would call a regroup and a recolour a conflict | Perforce refusing a submit until you sync and resolve     |
| Locking                                                  | Whoever starts editing holds it until they finish or time out                             | A lock per item on the hub, shown on the map                                                                                                                                                                | Locking an actor in Unreal's Multi-User Editing           |
| Merge                                                    | Both changes are kept                                                                     | Yjs (CRDT) - already used for labels and notes                                                                                                                                                              | Collaborative editors                                     |

Comparing at least two of these on the same field, with numbers, is the
strongest thing the evaluation can show.

### Known gaps still open

The full list is in
[version-control.md](breakdown/version-control.md#12-known-gaps). The ones that
matter most:

- **The hub trusts the viewer** - one that's been tampered with can show everyone
  else a change it never saves, until they load again. It can't change what's
  stored. Ordinary failures are caught, see
  [Catching up](breakdown/image-viewer.md#catching-up)

### Games parallels to write up

- Authoritative server: annotation-store has the final say, the hub relays
- Rollback netcode: roll back to a known state, apply changes in order
- Snapshots and deltas: periodic snapshots plus the changes since
- Unreal Multi-User Editing: transactions, locking, a shared session
- Perforce: changelists (change sets), refusing a submit until you sync and
  resolve (first come wins), exclusive checkout (locking, not built)
- Editor undo stacks: the command pattern

### Reading for [background.md](background.md)

All in there now with links, under [Reading](background.md#reading). None have been
read yet, so each still needs its notes under
[Read and noted](background.md#read-and-noted):

- Shapiro et al., _Conflict-free Replicated Data Types_ (2011) - the theory
  behind Yjs
- Ellis and Gibbs, _Concurrency Control in Groupware Systems_ (1989) -
  operational transformation, what Google Docs-style editors came from
- Kleppmann, _Designing Data-Intensive Applications_ - the chapters on
  replication and on transactions/lost updates
- Fowler, _Event Sourcing_ - logging changes vs saving state
- Glenn Fiedler's _Gaffer on Games_ articles and the GGPO rollback
  netcode write-ups - the games side

## 2. Evaluation

Measured, simulated - results and how far to trust them in
[evaluation.md](evaluation.md). Real people depend on ethics, so that's in
[section 11](#11-what-id-do-in-the-future).

- **Latency** - how long a change takes to reach everyone else. The hub
  already stamps each op with `serverTime`
- **Conflicts** - two people editing the same annotation or count at once:
  how often it happens, and how many changes each policy loses.
  `scripts/simulate_conflicts.py` runs it (see the
  [scripts README](../scripts/README.md#people-changing-the-same-thing)), and
  `annotation_store.conflicting_saves` counts it on the dashboard, with
  `annotation_store.text_saves_refused` for labels and notes
- **Yjs vs last write wins** for labels and notes
- **History cost** - how much the log grows per change, and how long a
  rollback of 1, 1k and 20k items takes
- **Canvas vs WebGL frame times** - done, and our own WebGL against
  OpenLayers', see [evaluation.md](evaluation.md#our-own-webgl-against-openlayers)
- Already there to build on: the hub's `/rooms/{roomId}/docs` endpoint (doc
  sizes), the Grafana [dashboard](../dashboard/README.md),
  `scripts/seed_stress.py`

## 3. Guest accounts - what's left

Guests are done (see Done). Still open:

- Letting guests in on one link but not another - every link lets them in
  now. A flag on `CollectionInvites` and a switch in the invite UI
- Is the default editor cap right? Hosts pick their own now, starting from
  index.tsx's `maxEditors` (6 at the moment) - what they pick, saved as
  `MaxEditors` on each session, is the data to measure it with

## 4. Viewport boxes - what's left

The per-person on/off is done (see Done). Still open:

- Switching boxes on or off from the Collaboration panel's Active tab too -
  it only previews on hover for now
- Games parallel for the write up: a minimap showing where your teammates
  are, and spectator views you pick from

## 5. Rendering

- Try our own WebGL layer on a desktop graphics card and a Mac (no Mac to hand yet) - so far
  it's only been timed on this laptop's Intel graphics, with a slow-CPU and
  a no-GPU tier projected from it. See
  [evaluation.md](evaluation.md#other-hardware)
- Tell people on a machine with no usable GPU (WebGL renderer reports
  SwiftShader) that the slide will be slow - the tiles alone are 3-9fps there
- Cell-count dots don't need it - OpenLayers already draws them as circles
  on the GPU, 60fps at 450k
- Explain WebGL's limits in the write up - the table in
  [rendering.md](rendering.md) is a start
- WebGPU - could take on part of the load in theory. A paragraph in the
  write up, not code

## 6. Still unfinished from before

- **Image adjustments** are only shared live in Present (a preset can be
  shared with a session, for people to apply themselves). Rotation goes with the
  host's view, so Follow and Present both share it. Neither is shared otherwise
- **Sessions are one slide each** - the Gallery moves between slides, but a
  session stays on one. Next is a session that moves with its people, the
  others asked whether to follow - a `CollectionSlides` join table, reads by
  slide, a "moved slide" hub message. Large. Written up in
  [gallery.md](gallery.md#whats-next---sessions-across-slides)
- **Azure** - separate apps, as Terraform in [infra/](../infra/README.md).
  Deployed with `python infra/deploy.py`, with the four slides and both
  z-stacks on a file share

## 7. Messaging - what's left

Built, and every Send button's been tried (see Done).

For the write up: a copy between collections keeps where it came from, which makes
it close to the merge in
[Personal vs session as branches](#things-to-decide-before-building).

## 8. Design

- Overhaul designs generally
- **On the map, phases 4 and 5** - other people's collections over yours, read
  only, then copying from one into yours. Phases 1 to 3 are done (see Done).
  Phase 5 is the one that touches annotation-store. See
  [layers.md](layers.md#9-phases)

## 9. Proofs of concept

Each is on a branch of its own and isn't planned to be merged. They're worth a paragraph
each in the write up, and a demo.

- **Cell detection** (`ai-models`) - CellViT++ on my own GPU, its outlines showing on the slide as
  it finds them, and runs of an area started from the viewer. Not merged as it costs too
  much to host for what it adds: about £490 a month for the cheapest GPU that fits, always
  on, or £6-11 if it's only started for work. The branch's `docs/azure.md` has the working
  - **The way it could go in** - import only, for the demo. Take out the connection to my GPU, put a
    few finished runs in a storage container and have the AI tab open those. No GPU, and
    all the runs so far are 1.6 GB, a few pence a month. What's in the way: the hub only keeps runs in
    memory and only takes them from the live relay, so opening a saved run needs building.
    The branch is also 119 files, and 26 of them have changed on master since
- **Hand tracking** (`projection-hand-tracking`) - drawing on a projected slide by
  pinching, through a webcam. Less likely to be merged than cell detection
- **Fruit fly** (`fruit-fly-data`) - a fruit fly's connectome standing in for a second
  pathologist, from before there were sessions. Less likely too, and the branch is only on GitHub

Also probably cut:

- **Language support** - is it worth the effort? Adds nothing to the version
  control argument

## 10. Questions to ask (supervisor / work)

- Can I use work's data?
- Can I use work's resources, e.g. Azure?
- Help from inside work, e.g. a UX review or a lab analyst trying it out
- Does doing this dissertation with a company need declaring?

## 11. What I'd do in the future

Not being done for this project - left for the write up as what comes next. See
[ethics.md](ethics.md).

- **Ethical approval** - whether NHS approval is needed, before any real data or
  real people. Testing with people depends on it, so the evaluation stays simulated.
  Notes and shapes may describe patient slides, a sent copy outlives losing access to
  the original, and guests' typed names could be real ones
- **Keeping history** - a purge rule. Nothing's purged now, so the log grows forever
- **Retention** - the log keeps user ids and names indefinitely, and messages are kept
  until someone deletes them. Both need a rule
- **Label and notes history, key by key** - the history says who changed a label or
  notes, from what to what, one entry an edit. What was typed in between and the Yjs
  history aren't kept once the box closes

## 12. Ideas from the reading

From the four viewers read so far - Cytomine 2013, xOpat, PIMIP and CytoBrowser,
written up in [background.md](background.md#read-and-noted).

- ~~**Hover an annotation for its details**~~ (Cytomine) - done, see Done
- ~~**A layer per person**~~ (Cytomine) - done, in a joint collection: People
  chips on the Collections panel's On the map tab. See [layers.md](layers.md).
  Other people's personal collections as layers on top of yours is still open
  (phase 4 there)
- **Annotation presets on each mouse button** (xOpat) - a preset is a shape
  plus a label and colour, and left and right click can each hold one, so two
  kinds of thing can be marked without going back to the panel. Right click
  opens the [shortcut wheel](shortcut-wheel.md) now, so it would need another
  button or a key held
- **Automatic outline** (xOpat) - double click and it outlines the joined-up
  area of a chosen layer from where you clicked, like a flood fill; Alt for
  placing points by hand; Shift to paint an area with a brush that becomes a
  polygon. It needs a layer to fill on (a model's output, or a threshold of
  the image), so it's later than the rest
- **Two views side by side** (xOpat) - see
  [rendering.md](rendering.md#ideas-from-xopat)
- **Plugins** (xOpat, CytoBrowser) - both make it easy to add a new tool
  without touching the core. The toolbar's panels are close already; worth a
  paragraph on whether the tools could be loaded as plugins
- **Stories** (xOpat's Presenter) - record views with notes and play them
  back. Present mode does it live; a recorded one would suit teaching
- **More slide formats** - see
  [tiler.md](breakdown/tiler.md#11-more-formats-and-more-than-one-tiler)
- **Annotation count on gallery cards** - see
  [gallery.md](gallery.md#in-other-viewers)
- **Annotations as GeoJSON** (CytoBrowser saves JSON) - already done here:
  collections import and export GeoJSON in slide pixels
  ([collectionGeoJson.ts](../image-viewer/src/components/collections/collectionGeoJson.ts))

## 13. Grouping slides in the gallery - tags built

**Built:** tags on slides that anyone signed in adds by hand, in the Filter
sheet, with the history log and put back - see [slide-tags.md](slide-tags.md).
Tried as named groups first and swapped for tags: a slide is in several
sets at once (patient _and_ stain _and_ diagnosis), which tags give for free,
and a group is just the slides with a tag. Anyone signed in can change any
tag, so the question below about permissions was settled that way. Sending
a tag in Messages is built too - it opens as the tag is now, or as it was
sent if no slide has it any more. Still open: live updates to an open
gallery, `?tags=` in the address, tags with a key, and sessions over a tag.
The manifest tags (option 2) haven't been started, and would land as tags.

The gallery is one flat list. With the TCIA set that's 200 slides, one per
patient, and a real study has several per patient - serial sections,
different stains, a biopsy and a resection - so the list stops being enough
before search and filters run out. Grouping is a big change, so these are notes
to decide from, not a plan.

**What a group is.** Patient, area (organ, site, block), stain, scan batch,
study arm. A slide is in several at once - patient 12 _and_ H&E _and_ colon -
so groups are tags with a key, not folders in a tree. A tree forces one way of
slicing the set, and whoever set it up picks it for everyone. A z-stack is
already a group of a kind: sections of one block lined up, opened as one slide.

**Where the tags come from**, cheapest first:

1. _The data folder_ - subfolders as groups (`colon/patient-012/slide.mrxs`).
   Nothing new to write, but it's one way of slicing again, and moving files
   breaks the slide ids annotation-store keys everything on
2. _A manifest next to the slides_ - a CSV or JSON of slide id to tags
   (`hcrc-012, patient=12, diagnosis=adenoma`). TCIA ships one for this
   collection already: a 3.93 KB clinical CSV (demographics and diagnosis) per
   patient. The tiler reads it with the slides and sends `tags` on each slide
   in `GET /slides` - a contract change, but an added field. No database
3. _Groups people make_ - in annotation-store, like annotation groups: named,
   shared, editable. Those are edits, so they'd need the history log and
   putting back like everything else, and permissions for who can change a
   shared group. The most work, and the only one that suits a set nobody
   catalogued

Probably 2 first, with 3 later if people need groups the files don't have.

**What it looks like.** The tags become Filter sheet sections on their own -
a Patient section, a Diagnosis section - which the sheet built for search and
filters already handles: chips with counts, any of these. A "Group by" picker
above the cards adds headers ("Patient 12 - 3 slides"), folding, and the pager
counting groups rather than slides so a group isn't split across pages. The
filmstrip gets a divider and the group's name between runs. A saved filter
("adenomas, x40") is a smart group, the way an asset browser's saved searches
are.

**What it touches.**

- Sessions across slides (see [gallery.md](gallery.md#whats-next---sessions-across-slides))
  - a group is the natural thing for a session to span: "review patient 12"
    rather than one slide. Worth deciding together, since both turn slides into
    sets
- The arrows step within a group, and the address could carry it
  (`?slide=hcrc-012&group=patient-12`)
- Ethics - patient ids are personal data. TCIA's are pseudonymised; an NHS
  number wouldn't be, so a manifest from real clinical data needs the same
  thought as [section 11](#11-what-id-do-in-the-future)

**Wanted - groups people make, sent and shared.** Option 3 above is wanted,
and what it leads to:

- ~~_Grouping slides by hand_~~ (built as tags - [slide-tags.md](slide-tags.md)), the same way annotations are grouped: pick slides
  in the gallery, put them in a named group, rename it, take slides out, merge
  two. One slide can be in several groups. Kept in annotation-store next to
  annotation groups, with the history log so a change can be put back
- ~~_Sending a group to someone_~~ (built as sending a tag - [slide-tags.md](slide-tags.md#sending-a-tag)) in Messages, like sending annotations or an
  annotation group now. Probably a new attachment kind that names the slides
  rather than copying them - slides are files, so there's nothing to copy -
  with an "Open" that opens the group in the gallery. Decide whether what
  they open is the group as it was sent or as it is now, and what they see
  of a slide they can't open
- _A session over a whole group_ instead of one slide: everyone in it can move
  between the group's slides, with annotations, counts, presence and the
  viewport boxes per slide. This is the "sessions across slides" work in
  [gallery.md](gallery.md#whats-next---sessions-across-slides) - a collection
  is keyed on one `SlideId` today, so it's a contract change in annotation-store,
  realtime-hub and the viewer. Follow the host's slide or move freely, and who
  can add or take slides out of the session's group, both need deciding

Size: grouping by hand with history, large. Sending a group, medium once groups
exist. Sessions over a group, large - the biggest of the three, and the one the
other two lead up to.

**Games parallel for the write up.** Engine asset browsers deal with the same
thing: thousands of assets, many ways to slice them. Unreal has folders plus
Collections (hand-made and dynamic, saved searches) and Unity has labels.
Both kept folders and added tags and saved searches on top, rather than making
one tree do everything.

**Size.** The manifest and tag filters: medium - the tiler reads a file and
sends a field, and the viewer gets new sections and a Group by. Groups people
make, with history: large.

## 14. Z-stacks and 3D - what's left

Built (see Done). Still open, with the rest in
[zstack.md](zstack.md#10-open-questions) and
[volume-live.md](volume-live.md#7-open-questions):

- **A shape's outline can't change after saving**, only its slices, and a
  count's slice can't change at all
- **Non-rigid registration** - rigid stops at a 43 um median on Kartasalo's
  liver and can't fix torn sections. Large
- **Follow in 2D while the host's in 3D** - the follower stays on the host's
  slice. Should their map go to where the host's camera is pointing too?
- **The cut under Follow** - following takes the host's cut, so you can't keep
  your own. Is that right?
- **How many cameras before it's noise** - past 6, only the host's and recent
  movers show. A guess, and it wants real people
- **Guests' cameras** go to everyone in the session, and nobody can stop sending their own
  view. See [ethics.md](ethics.md#whos-looking-at-what)
- **Marking in 3D live isn't in a playback video** - the workflow scene has the
  host presenting the block, but nobody marks on it
- **Frame rates on integrated graphics** - [zstack.md](zstack.md#9-phases)'s are
  from a desktop graphics card
- **Bigger data** - a true 3D set (PCa_Bx_3Dpathology) and mixed stains (HyReCo),
  phase 8 in [zstack.md](zstack.md#9-phases). Probably future work

## 15. Known bugs and gaps elsewhere

Each service's doc has its own list. These are the ones worth fixing or saying in
the write up, from the [viewer](breakdown/image-viewer.md#16-known-gaps),
[tiler](breakdown/tiler.md#9-known-gaps),
[annotation-store](breakdown/annotation-store.md#15-known-gaps) and
[hub](breakdown/realtime-hub.md#12-known-gaps):

- **The map loads every annotation** in a collection, not just what's in view
- **The tiler has no sign in** - fine for public slides only
- **No component tests** in the viewer
- **Not tried in Safari or with a screen reader** - Safari needs a Mac, and a screen reader
  needs a person listening to it. See
  [accessibility.md](accessibility.md#still-to-do)

## Suggested order

1. **Reading list** - read and note what's in [background.md](background.md),
   alongside the others
2. **Safari and the WebGL timing**, together, once there's a Mac
