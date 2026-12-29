# Code sweep

27 December 2026, on `master` at `97bd122`. Read only: nothing was fixed. It covers all the
first-party code, looking for security holes, bugs and anything that could fail.

All of it was fixed on 28 December 2026, apart from part of [M20](#m20-upload-limits-are-bigger-than-the-containers-memory), and each one says how. What's written under them is how it was.
Three figures still need running again before they're quoted: [M27](#m27-the-map-benchmarks-median-of-two-runs-is-the-lower-one), [M28](#m28-the-viewport-updates-that-never-arrived-were-probably-cut-off-by-the-script) and [M30](#m30-registered-sections-are-slightly-off-when-theyve-been-turned).

## Summary

The server's permission checks are mostly solid: every annotation-store endpoint checks your role
from the token, guests are held to one session, and invite codes can't be guessed. The problems are
in four places:

1. **The dev server.** The installed Vite has a published remote code execution hole, and
   `npm run dev` listens on the whole network - see [C1](#c1-the-dev-server-can-be-made-to-run-anyones-code).
2. **Bad data isn't checked anywhere.** One malformed sketch from a guest, or one malformed saved
   row, turns the viewer blank for everyone ([H1](#h1-a-guest-can-turn-everyones-viewer-blank), [H2](#h2-one-bad-saved-row-blanks-a-collection-for-everyone-who-opens-it)). A message can carry the bad row.
3. **History has edge cases where it's wrong.** These matter most for the dissertation: the
   "it's changed since you opened it" check can be missed ([H5](#h5-its-changed-since-you-opened-it-misses-autosaves)), history can be used to write
   into a session you've lost access to ([H4](#h4-history-can-be-used-to-change-a-session-you-no-longer-have-access-to)), and a rollback can land on a value that was
   never saved as final ([M1](#m1-a-rollback-from-a-snapshot-can-land-on-half-typed-text)).
4. **Work is lost when something fails.** Closing an untouched form cuts long notes ([H3](#h3-closing-an-edit-form-cuts-long-labels-and-notes-even-if-you-typed-nothing)), and a
   finished count, a shared count and a message can all go missing after a dropped connection
   ([M8](#m8-a-short-disconnect-can-wipe-a-shared-count), [M9](#m9-a-finished-count-or-shape-is-lost-if-its-save-fails), [M15](#m15-a-message-can-be-marked-read-without-being-shown)).

Some numbers in [evaluation.md](evaluation.md) also need correcting or running again
([M26](#m26-the-two-edit-policies-conflict-rates-arent-worked-out-the-same-way), [M27](#m27-the-map-benchmarks-median-of-two-runs-is-the-lower-one), [M28](#m28-the-viewport-updates-that-never-arrived-were-probably-cut-off-by-the-script), [M30](#m30-registered-sections-are-slightly-off-when-theyve-been-turned)).

| Severity | Count |
| -------- | ----- |
| Critical | 1     |
| High     | 7     |
| Medium   | 31    |
| Low      | 32    |

**What the severities mean**

- **Critical** - someone on the network can take over the machine.
- **High** - data loss or a crash for everyone, or access someone shouldn't have, through a path that's
  realistic now.
- **Medium** - real, but needs bad timing, a fault, or a modified client. Or a wrong result.
- **Low** - small, rare or mostly tidying up.

Worst first. The Medium ones are grouped by area, worst first in each.

**What the statuses mean**

- **Reproduced** - run and seen, in a copy of the code outside the repo.
- **Confirmed** - followed through the code, callers included, but not run.
- **Suspected** - likely, with what would settle it.
- **Known** - already in the docs. Listed only if the docs miss part of it.

### What to fix first

1. [C1](#c1-the-dev-server-can-be-made-to-run-anyones-code) - update Vite. Minutes.
2. [H3](#h3-closing-an-edit-form-cuts-long-labels-and-notes-even-if-you-typed-nothing) - stop closing a form from cutting text. Small, and it loses data in normal use.
3. [H1](#h1-a-guest-can-turn-everyones-viewer-blank) and [H2](#h2-one-bad-saved-row-blanks-a-collection-for-everyone-who-opens-it) - check data on the way in, skip bad rows, add an error boundary.
4. [H5](#h5-its-changed-since-you-opened-it-misses-autosaves), [H4](#h4-history-can-be-used-to-change-a-session-you-no-longer-have-access-to) and [M1](#m1-a-rollback-from-a-snapshot-can-land-on-half-typed-text) - the history fixes, with tests.
5. [H6](#h6-if-joining-a-room-fails-once-the-viewer-stays-offline-until-you-reload) - the reconnect loop.
6. [M26](#m26-the-two-edit-policies-conflict-rates-arent-worked-out-the-same-way) - the corrected conflict figures. The data's already committed, so nothing needs running again.

## Critical

### C1. The dev server can be made to run anyone's code

- **Fixed 28 December 2026.** Vite is at 8.4.6. `npm run dev` still passes `--host`, since that's how it's shared, and the README now says to use `npm run dev:http` on a network you don't trust.
- **Where:** `image-viewer/package-lock.json:2665` (Vite 8.2.2), `image-viewer/package.json:7`
  (`vite --host`)
- **Status:** Confirmed from the advisory, the lock file and the installed version. No attack was tried.
- **What's wrong:** [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), rated critical.
  One HTTP request to a Vite dev server that's exposed to the network can read any file and run code on
  the machine. It affects 8.2.0 to 8.2.4 when `--host` is used, which is what `npm run dev` does and
  what the README says to use for sharing over the LAN or VPN (`README.md:150-155`).
- **Scenario:** You run `npm run dev` on shared Wi-Fi or the VPN. Anyone who can reach port 5173 runs
  code as you, without signing in.
- **Fix:** Update Vite to 8.2.5 or later (`npm audit fix` finds it, inside the current `^8.2.2` range).
  Until then use `npm run dev:http`, which only listens on localhost, or `npm start`, which serves
  the build with `vite preview` (the advisory only names the dev server). After that, only pass `--host`
  when you mean to share.

## High

### H1. A guest can turn everyone's viewer blank

- **Fixed 28 December 2026.** The hub turns down a viewport or sketch that can't be drawn, view only can only send the ruler, the viewer reads what arrives the same way, and an error boundary holds the map and the 3D block.
- **Where:** `realtime-hub/Slides/SlideHub.cs:115` (`UpdateViewport`) and `:126` (`UpdateSketch`);
  `image-viewer/src/components/realtime/sketch.ts:39`, `image-viewer/src/components/MapNode.tsx:838` and `:862`
- **Status:** The hub half is reproduced: a guest sent a sketch with `data: null` and a viewport with
  no `center` or `extent`, and the hub passed both on and gave them to the next person to join. The map
  library throwing on that data is reproduced too. The blank page itself is confirmed by reading.
- **What's wrong:** The hub checks a sketch has data but not what's in it, and doesn't check a
  viewport's `center` or `extent`. It doesn't check whether you can edit either. The viewer reads both
  inside React effects, and there's no error boundary anywhere in `image-viewer/src`, so one throw
  takes the whole page down.
- **Scenario:** Someone with an invite link and no account calls the hub directly with a null sketch.
  Every viewer in the session goes blank and unsaved counts are lost. The hub keeps the sketch, so
  reloading crashes again until that person leaves. The normal viewer never sends this, so it takes a
  modified client.
- **Fix:** In the hub, check viewports are finite numbers of the right length, check each sketch tool's
  shape, and only take annotation, count and marker sketches from people who can edit. In the viewer,
  skip a person whose data can't be read (`messages/sentArea.ts` already checks areas sent in messages this way),
  and put an error boundary round the map and the 3D view.

### H2. One bad saved row blanks a collection for everyone who opens it

- **Fixed 28 December 2026.** annotation-store turns down rows a viewer couldn't draw on every way in, and the viewer leaves out any already saved and says how many.
- **Where:** `annotation-store/Program.cs:182` and `:344`,
  `annotation-store/Collections/CollectionEndpoints.cs:369`;
  `image-viewer/src/components/open-layers/GeoJSON.ts:15`, `image-viewer/src/components/open-layers/Styles.ts:197`,
  `image-viewer/src/components/open-layers/annotationFeatures.ts:18`. From a message:
  `image-viewer/src/components/messages/useSentThings.ts:132`
- **Status:** Reproduced in parts: the store saved an annotation with `geoJson: "not json"` and a 10 million
  character label. An attachment with an unreadable shape showed a normal preview without it, was imported with
  a 200, and made the map code throw. The page going blank is confirmed by reading.
- **What's wrong:** The store checks slices and the group, but not `geoJson`, `colour`, `shape`, `dots` or
  any lengths. Not looking inside shapes is deliberate
  ([annotation-store.md](breakdown/annotation-store.md)), but what a bad one does to the viewer isn't
  mentioned. As in [H1](#h1-a-guest-can-turn-everyones-viewer-blank), nothing catches the throw.
- **Scenario:** Someone signed in, using a modified client, sends you a few annotations in a message, one with an
  unreadable shape. The preview looks fine, since it leaves out what it can't read. You press "Add to my collection", which copies
  the rows as they came. Your own collection for that slide is now a blank page every time you open it, and you
  can't delete the row from the viewer. Any account can message any other. In a session, an editor's script can do
  the same to everyone by posting the row directly.
- **Fix:** Check on POST, PUT and import: GeoJSON that parses to a supported geometry, a hex colour, a known
  shape, dots with finite x and y, and length limits. In the viewer, skip a bad row and say so.
  `messages/sentArea.ts` already checks colours, numbers and shapes this way for previews, so use the same checks
  for the map and before adding.

### H3. Closing an edit form cuts long labels and notes, even if you typed nothing

- **Fixed 28 December 2026.** Closing an untouched form keeps text that was already over the limit.
- **Where:** `image-viewer/src/components/realtime/ownText.ts:96-107` (`toSave`),
  `image-viewer/src/components/realtime/textSaves.ts:77-81` (`close`). Long text gets in at
  `image-viewer/src/components/collections/collectionGeoJson.ts:241`
- **Status:** Reproduced by running `ownText.ts` alone: 1,000 characters of stored notes, untouched,
  come back as 256 to save, and a 100 character label as 64.
- **What's wrong:** `toSave` applies the form's limits (64 for a label, 256 for notes) to the whole
  stored text. Import allows labels up to 200 and notes of any length, so stored text over the limit always
  looks changed, and closing the form saves the cut version.
- **Scenario:** You import a file with a long note on a region, click Edit to read it, then Done. The note
  is now 256 characters, for everyone, and history says you edited it. The old text can still be got back
  from the item's history.
- **Fix:** If nothing of yours changed, return what's stored. Apply the limit to typing, never to what was
  already there. Agree one limit for import, the form and the store. Add a test that opens and closes a form
  over the limit.

### H4. History can be used to change a session you no longer have access to

- **Fixed 28 December 2026.** History is only read and applied within the collection it's from, and an id used in another collection can't be used again.
- **Where:** `annotation-store/History/ItemHistory.cs:268-270`,
  `annotation-store/History/ChangeSets.cs:421-426`
- **Status:** Reproduced on SQLite. An editor changed a row in a session after it had ended: a normal edit
  gave 409, but the restore gave 200 and changed the row.
- **What's wrong:** Restore checks your role on the history entry's collection, but then finds the live row by id
  alone. Clients pick their own ids, so the same id can have history in two collections.
- **Scenario:**
  1. Mallory, an editor in session S, deletes annotation X.
  2. They create X in their own collection, edit it and delete it, then put X back in S.
  3. The host removes Mallory, or ends S.
  4. Mallory restores their own collection's entry for X. The row in S changes. The preview also shows them
     what's in it now.

  Someone who only knows a deleted row's id can also block it from coming back, by creating a row with that id:
  the restore skips it without saying so.
- **Fix:** Filter every live lookup by the entry's collection. Refuse to create a row whose id has history in
  another collection. Say when a row couldn't be put back.

### H5. "It's changed since you opened it" misses autosaves

- **Fixed 28 December 2026.** The previews give a hash of what they showed, and going back is a 409 if it's different. An autosave landing while a rollback runs is still [M3](#m3-an-autosave-during-a-rollback-can-be-overwritten).
- **Where:** `annotation-store/History/HistoryLog.cs:211-240` (`FoldRepeatsAsync`),
  `annotation-store/History/CollectionRollback.cs:262`, `annotation-store/History/ItemHistory.cs:135`
- **Status:** Reproduced for both the collection rollback and the single item restore: each gave 200 and undid
  text nobody had been shown, where it should give 409.
- **What's wrong:** Repeat saves from one open form are folded into the entry that's already there, so its id
  doesn't change. The check only compares the newest entry's id, so it sees nothing new. The folding is
  documented ([version-control.md](breakdown/version-control.md), "One edit is one change"), but this isn't,
  and section 12's "Going back catches it with the 409" isn't true for it.
- **Scenario:** Bob is typing notes and one autosave has gone in. Alice opens the rollback preview. Bob types
  another paragraph, which autosaves. Alice confirms, gets no warning, and Bob's paragraph is undone. The
  rollback's own history entry does record what it replaced.
- **Fix:** Give each entry a revision that goes up when it's folded into, and compare that as well as the id. Add
  a test for each endpoint.

### H6. If joining a room fails once, the viewer stays offline until you reload

- **Fixed 28 December 2026.** Failing to get into the room drops the connection and tries again, for both connections, and the hub says it couldn't check rather than no.
- **Where:** `image-viewer/src/context/RealtimeContext.tsx:260-277`, and the same in
  `image-viewer/src/context/PresenceContext.tsx:121-133`
- **Status:** Confirmed, including in the SignalR library's source, which refuses to start a connection
  that isn't disconnected.
- **What's wrong:** `start()` connects, then joins. If the join fails, it tries `start()` again without
  stopping the connection, so every retry fails straight away. The hub also treats any error from
  annotation-store as "not in that session" (`realtime-hub/Slides/SessionAccess.cs:41`), so a short outage
  there is enough. [realtime-hub.md](breakdown/realtime-hub.md) section 10 says the retry loop gets over this.
- **Scenario:** The services restart and the hub is up before annotation-store. The join fails. You carry on
  editing and it saves, but nobody sees it live and you don't see them, however long you wait.
- **Fix:** Stop the connection before retrying, and use one retry timer. In the hub, tell "couldn't check" apart
  from "not a member". Add a test where the first join fails.

### H7. Sharing the viewer on a network also shares the Keycloak admin console

- **Fixed 28 December 2026.** Only the `diss` realm's sign-in goes through the viewer, the compose ports only listen on this machine, and the admin password can come from `KEYCLOAK_ADMIN_PASSWORD`. The dev people's passwords are the same as they were, and the Azure site's admin console is still public behind its random one.
- **Where:** `image-viewer/vite.config.ts:29`, `auth/docker-compose.yml:24-25` and `:37`,
  `auth/realm/diss-realm.json:79-99`, `docker-compose.yml:45`, `:80`, `:100` and `:115`
- **Status:** Confirmed from the config. Whether a firewall blocks the direct ports wasn't checked, but the
  route through 5173 is the one that's meant to be open.
- **What's wrong:** The viewer passes everything under `/auth` to Keycloak, including `/auth/admin`, which still
  has its dev admin login. The dev users have well-known passwords too. The compose files also publish
  every service on all interfaces, though the README says only 5173 needs reaching. The dev logins themselves
  are documented. That sharing the viewer exposes them isn't.
- **Scenario:** You share `https://<your IP>:5173` for a demo. Someone opens `/auth/admin`, signs in with the dev
  login and can become anyone.
- **Fix:** Don't proxy `/auth/admin` or the `master` realm. Bind the compose ports to `127.0.0.1`. Take the admin
  password from the environment. The Azure setup already replaces these logins.

## Medium

### Version control and live editing

#### M1. A rollback from a snapshot can land on half-typed text

- **Fixed 28 December 2026.** Nothing folds into an entry a snapshot covers, and the migration clears the old snapshots, since any of them could have half-typed text in. A test does the same rollback with and without one.
- **Where:** `annotation-store/History/CollectionRollback.cs:133-141`, `annotation-store/History/Snapshots.cs:61-75`,
  `annotation-store/History/HistoryLog.cs:211-240`
- **Status:** Reproduced. With a snapshot taken between two autosaves, the rollback set the label to `he`. Worked
  out without the snapshot, the same rollback correctly changed nothing.
- **What's wrong:** A snapshot is a copy of the rows at one moment. Later autosaves from the same form then rewrite, or
  remove, an entry the snapshot already counts. Rolling back from that snapshot uses the half-typed value.
- **Scenario:** A big import makes a snapshot due while someone's typing a label. Later the collection's rolled back
  to a point just before the snapshot. The label becomes what was typed so far, in no version anyone finished.
  It's rare, since snapshots are 5,000 entries apart, but nothing shows it's happened.
- **Fix:** Don't fold into an entry a snapshot covers - add a new one. Add a test that works out the same rollback
  with and without snapshots after a fold across one.

#### M2. Undo after changing collection goes to the wrong people

- **Fixed 28 December 2026.** An action remembers the collection it started in, and tells the room only while that one's still open (`realtime/useOpenCollection.ts`).
- **Where:** `image-viewer/src/context/AnnotationStoreContext.tsx:328-339` and `:499-521`,
  `image-viewer/src/context/CellCountStoreContext.tsx:242`,
  `image-viewer/src/components/collections/history/CollectionRollbackPanel.tsx:62-77`
- **Status:** Confirmed.
- **What's wrong:** Undo, and putting back a failed save, finish after a wait, then update whichever collection is open
  by then and tell whichever room you're in. The messages don't say which collection they're for.
- **Scenario:** You delete shapes in session A, move to session B and press Undo. The store puts them back in A
  correctly, but everyone in B sees them appear on their map, and people in A don't.
- **Fix:** Remember the collection when the action starts and skip the local change and the message if it's
  different. Put the collection id on ops so other viewers can ignore them. `useGoBackItem.ts` already checks.

#### M3. An autosave during a rollback can be overwritten

- **Fixed 28 December 2026.** Every write holds the collection's row first and a rollback waits to have it to itself (`HistoryLog.BeginAsync`). Tested on Postgres, with one held part way through.
- **Where:** `annotation-store/History/CollectionRollback.cs:257-271`
- **Status:** Confirmed by reading. Needs a run on Postgres to see it. **Partly known:**
  [version-control.md](breakdown/version-control.md) section 12 says an open form can still save a row "the rollback
  didn't touch".
- **What's wrong:** The rollback locks the collection's row, which only holds back new change sets. A form's second
  save reuses its change set, so it isn't held back, and it can also hit a row the rollback is about to change.
- **Scenario:** A 20,000 item rollback takes about a minute. Bob's form saves after the plan's worked out and before
  it's applied. The rollback writes over it, and its history says it replaced the older text.
- **Fix:** Take the same lock on the collection in every write, or lock the rows and check them again before applying.

#### M4. A rollback and an ordinary save can deadlock

- **Fixed 28 December 2026.** Same lock, always taken first, so two writes can't each hold what the other wants. If the database still stops one it's a 503 and nothing's saved, not a retry.
- **Where:** `annotation-store/History/CollectionRollback.cs:261`, `annotation-store/Program.cs:208` and `:370`
- **Status:** Confirmed from the order of the locks. Not run, since it needs Postgres.
- **What's wrong:** An edit locks the row, then adds a change set, which needs the collection's row. A rollback locks the
  collection's row, then the rows. Each can end up waiting for the other. Postgres stops one of them, and nothing
  catches that error.
- **Scenario:** Someone's first save of an edit lands as a rollback starts. One of the two fails with a bare 500.
- **Fix:** Always lock in the same order, collection first. Retry once on a deadlock error.

#### M5. A delete can lose an edit made at the same moment

- **Fixed 28 December 2026.** Same lock, and the rows are read again once it's held.
- **Where:** `annotation-store/History/AnnotationBulk.cs:14-49`, `annotation-store/Program.cs:272` and `:396`,
  `annotation-store/History/ChangeSets.cs:509`, `annotation-store/Annotations/AnnotationGroupEndpoints.cs:131`,
  `annotation-store/CellCounts/CellCountGroupEndpoints.cs:111`
- **Status:** Confirmed by reading. Needs a run on Postgres to see it.
- **What's wrong:** These read the rows without a lock, then change them, so an edit saved in between isn't in the copy
  history keeps. Restoring a change set has the same gap, which breaks its own rule that a later edit is never
  undone. Merging groups can lose a notes edit the same way.
- **Scenario:** Alice deletes 20,000 shapes while Bob's note on one is saving. Undo brings it back with Bob's old note,
  and his new one isn't in history.
- **Fix:** Lock the rows, in id order, before reading them. `EditConflicts.LockAnnotationsAsync` already does it.

#### M6. Someone removed from a session stays in its live room

- **Fixed 28 December 2026.** The hub asks the store about everyone in a room every minute, and closes the connection of anyone who's been taken out. The viewer sends each new token, so it's never checked with an old one.
- **Where:** `realtime-hub/Slides/SlideHub.cs:187-198`, `realtime-hub/Program.cs:100`
- **Status:** Reproduced: with the store saying they weren't a member, someone's edit still reached the others. The code
  comment says leaving is left to the client. The docs' "the hub trusts the viewer" doesn't cover removal.
- **What's wrong:** The hub only checks a role again when that person's own viewer asks, and if they're no longer a
  member it does nothing. The connection also isn't closed when its token runs out, so ending a session,
  deactivating an account or a guest's pass expiring doesn't close it either.
- **Scenario:** The host removes someone using a modified client. They keep seeing every change, cursor and text box,
  and can keep sending edits that show on everyone's map. The store refuses to save them.
- **Fix:** Take the connection out of the room when the role comes back empty. Turn on SignalR's
  `CloseOnAuthenticationExpiration` for the hub. Check again every so often, or have annotation-store tell the hub.

#### M7. Changes made while you're joining are missed

- **Fixed 28 December 2026.** The hub joins the room before it answers, and the viewer keeps anything that arrives before the answer. Changes are numbered, so one that goes missing is noticed and the list loaded again (`OpOrder` in `realtime/catchUp.ts`).
- **Where:** `image-viewer/src/context/RealtimeContext.tsx:243` and `:252`, `realtime-hub/Slides/SlideHub.cs:101-102`
- **Status:** Confirmed. **Partly known:** [realtime-hub.md](breakdown/realtime-hub.md#12-known-gaps) says missed changes
  aren't sent again and the viewer reloads when it may have missed some. It doesn't when joining, which isn't mentioned.
- **What's wrong:** There are two gaps. The viewer loads the list and joins the room at the same time, and only loads again
  if it had been disconnected. The hub also takes its picture of the room before adding you to the group that hears
  changes. Changes are numbered, but the viewer never looks at the numbers, so it can't tell it missed one.
- **Scenario:** You open a session just as someone saves a shape. It isn't in your list or sent to you, so you don't see
  it until something else causes a reload. Two people joining together can miss each other.
- **Fix:** Load the list again after every join. In the hub, join the group first, as `OpenDoc` already does. Use the
  number to spot a gap.

#### M8. A short disconnect can wipe a shared count

- **Fixed 28 December 2026.** The hub keeps a count for 5 minutes after everyone's dropped out, and each viewer offers the dots it has to save if its own connection goes.
- **Where:** `image-viewer/src/context/SharedCountContext.tsx:101-112`, `image-viewer/src/context/RealtimeContext.tsx:225-232`,
  `realtime-hub/Slides/SharedCounts.cs:145-160`
- **Status:** Confirmed. Not in the docs, which say "Leaving keeps your dots".
- **What's wrong:** Losing the connection clears the shared count, and the viewer takes that as the host finishing it. The
  hub drops the count once nobody's joined to it.
- **Scenario:** You're the last one counting, with 300 dots down, and the Wi-Fi drops for a few seconds. The count's gone
  from your screen and the hub, including dots from people who left earlier.
- **Fix:** On a disconnect, offer the dots as an ordinary count to save, as comparisons already do. Have the hub keep an
  empty shared count for a few minutes.

#### M9. A finished count or shape is lost if its save fails

- **Fixed 28 December 2026.** A failed one stays in a message until you pick **Try again**, **Save to my own collection** or **Discard** (`realtime/unsaved.ts`). Reloading the page still loses it.
- **Where:** `image-viewer/src/components/cell-count/CellCounter/AddCellCountForm.tsx:25-45`,
  `image-viewer/src/components/annotation/FreeForm/AddAnnotationForm.tsx:26-43`,
  `image-viewer/src/context/CellCountStoreContext.tsx:255-287`
- **Status:** Confirmed. Taking a failed save off the map is deliberate, but losing the work isn't mentioned.
- **What's wrong:** The form clears the count as soon as you press Save, whatever happens next.
- **Scenario:** You count 400 cells and press Save as the Wi-Fi drops, or just after the host makes you view only. A message
  appears and the 400 dots are gone.
- **Fix:** Keep it until the save's confirmed, or open the form again with it. If you're now view only, offer to save it to
  your own collection.

#### M10. If renewing your sign-in fails once, the page reloads and unsaved work goes

- **Fixed 28 December 2026.** It tries again for as long as the sign-in lasts, then shows a bar with **Sign in again** and leaves the page alone.
- **Where:** `image-viewer/src/context/AuthContext.tsx:113` and `:169-171`
- **Status:** Confirmed by reading the sign-in library. The laptop sleep case is suspected - sleeping one past 15 minutes
  would settle it.
- **What's wrong:** The token's renewed once, about a minute before it runs out, and not again after a network error. When it
  runs out, the page goes to Keycloak. Nothing warns about unsaved work. If that redirect fails too, the error's
  swallowed and every save fails until you reload.
- **Scenario:** Keycloak's unreachable for a few seconds at the wrong moment. A minute later the page navigates away in the
  middle of a count.
- **Fix:** Try again a few times, then show a "Sign in again" button rather than leaving the page.

#### M11. A slow list of collections can throw you out of your session

- **Fixed 28 December 2026.** Answers are numbered, and an older one, or one for another slide, is ignored (`collections/latestAnswer.ts`).
- **Where:** `image-viewer/src/context/CollectionContext.tsx:247-300`
- **Status:** Confirmed by reading. It's a race, so it depends on timing.
- **What's wrong:** Nothing stops an older answer landing after a newer one, or an answer for the slide you've just left.
  If the session you're in isn't in it, the viewer decides you've been removed.
- **Scenario:** You accept an invite while an earlier refresh is still going. The old list arrives last, you're told you're
  no longer in that session, and what you draw next goes in your own collection.
- **Fix:** Number the requests and ignore all but the newest, as `MessagingContext` does, and ignore other slides' answers.

#### M12. The old slide stays on screen under the new slide's annotations

- **Fixed 28 December 2026.** The map's covered, and the tools can't reach it, until the new slide's details are in.
- **Where:** `image-viewer/src/components/MapNode.tsx:381-415`
- **Status:** Confirmed.
- **What's wrong:** Changing slide switches the collection straight away, but the picture only changes when the tiler
  answers. Nothing says it's loading, and the tools still work.
- **Scenario:** On Azure the tiler can take one to three minutes to start ([azure.md](azure.md)). For that long slide 002's
  annotations show over slide 001, and anything you draw is saved to 002 in the wrong place.
- **Fix:** Cover the map and turn off the tools until the new slide's details are in.

#### M13. View-only people can put text in other people's edit forms

- **Fixed 28 December 2026.** Only an editor can start a document, up to 20 each and 1MB typed into one. Updates still aren't tidied up as they build: the 1MB is the limit instead.
- **Where:** `realtime-hub/Slides/SlideHub.cs:293`, `realtime-hub/Slides/SlideRooms.cs:242-261`,
  `image-viewer/src/components/realtime/useSharedFields.ts:90`
- **Status:** Reproduced in the hub: a guest opened a form's document first, and an editor was given the guest's bytes. Viewers
  opening documents to watch is deliberate. Starting them isn't mentioned.
- **What's wrong:** Whoever opens a form's shared text first supplies what's in it, and that isn't limited to editors. There's
  no cap on how many documents someone can start, at up to 64KB each. The hub has 0.5GB on Azure.
- **Scenario:** A modified guest client opens an annotation's document before anyone edits it, with junk. Live editing silently
  stops working for that form. With valid text, an editor could save words the guest wrote. A loop that opens thousands
  runs the hub out of memory, and every room goes with it.
- **Fix:** Only editors can start a document. Cap documents per person, and tidy up updates as they build up. The last part
  (documents growing) is a known gap.

#### M14. In first change wins sessions, you can conflict with yourself

- **Fixed 28 December 2026.** Bulk changes wait their turn with single ones, and read the old value when they're sent.
- **Where:** `image-viewer/src/context/AnnotationStoreContext.tsx:403-468`,
  `image-viewer/src/context/AnnotationGroupContext.tsx:154-197`, `annotation-store/Conflicts/EditConflicts.cs:102`
- **Status:** Confirmed by reading. Depends on timing.
- **What's wrong:** Bulk changes and group notes can send a second change before the first one's answer is taken in, so they
  say the old value was there. The store has no exception for your own change.
- **Scenario:** You recolour some shapes red, then blue straight after. The second is refused as a conflict with your own red.
  In a last change wins session it's counted as a conflict instead, which adds to the figure used for the evaluation.
- **Fix:** Queue bulk changes and read the old value when each is sent, as single edits already do.

#### M15. A message can be marked read without being shown

- **Fixed 28 December 2026.** The newest messages load whenever unread goes up, and it's marked read up to the last one shown, not up to now.
- **Where:** `image-viewer/src/components/messages/ConversationView.tsx:103-114`, `messaging/Conversations/Endpoints.cs:110`
- **Status:** Confirmed.
- **What's wrong:** After the connection comes back, the conversation list reloads, but the open chat doesn't. The unread count goes
  up, and the open chat marks it read. The server also marks everything read up to now, not up to what you've seen.
- **Scenario:** You've a chat with Bob open and the hub drops. Bob writes. The hub comes back, the badge clears, and his message
  isn't in the chat until you open it again.
- **Fix:** Load the newest messages whenever unread goes up, then mark read up to the last one shown.

#### M16. A form's last save can fail while the screen says it worked

- **Fixed 28 December 2026.** The stored text goes back on the screen, with **Try again** and **Discard** for what you typed.
- **Where:** `image-viewer/src/context/AnnotationStoreContext.tsx:603-608`, `image-viewer/src/context/CellCountStoreContext.tsx:369-373`
- **Status:** Confirmed.
- **What's wrong:** A failed text save leaves the typed text showing because "its next save tries again". When the form's closing there
  isn't a next save.
- **Scenario:** You type notes and close the form as the network drops. A message says it couldn't update, but the notes still show.
  They're gone after a reload.
- **Fix:** Add a "Try again" button for a failed closing save, or put the stored text back.

#### M17. Opening a panel before the first slide loads hides its shapes

- **Fixed 28 December 2026.** Those effects run again once the map's there, and after each slide.
- **Where:** `image-viewer/src/components/MapNode.tsx:910-954`
- **Status:** Confirmed.
- **What's wrong:** Showing and hiding layers runs when a panel opens. If the map isn't built yet, nothing happens, and it isn't run
  again once it is.
- **Scenario:** With a slow tiler, you open Annotations while the slide loads. Saved shapes, and what you draw, stay invisible until
  you close and open the panel.
- **Fix:** Add `mapVersion` to those effects.

#### M18. A shown count group goes blank after a rollback

- **Fixed 28 December 2026.** The pages being fetched are forgotten on a reload and asked for again (`cell-count-map/groupPages.ts`).
- **Where:** `image-viewer/src/context/CellCountStoreContext.tsx:133-141` and `:471-510`
- **Status:** Confirmed.
- **What's wrong:** A reload clears the counts, but the group's pages are remembered as already loaded.
- **Scenario:** A group's eye is on and someone rolls the collection back. Its dots go, with the eye still on, until you turn it off
  and on.
- **Fix:** Clear `pagingRef` on a reload and add `reloads` to the effect.

### Services and security

#### M19. One request can keep the store busy for hours

- **Fixed 28 December 2026.** Runs out of order or over each other are a 400, and one person can have 5,000 rows.
- **Where:** `annotation-store/ViewedAreas/ViewedAreas.cs:123-146`
- **Status:** Reproduced and measured: 200 overlapping runs took 6.8 seconds. A 4MB body holds about 380,000, which would be around
  three and a half hours.
- **What's wrong:** Each run of cells is checked by itself, but runs can overlap, so the same 16.7 million cells can be set again and
  again. Closing the connection doesn't stop it. The rule and slide names are also free text, so there's no limit on rows.
- **Scenario:** Any signed-in person, or a buggy client, sends a few of these and nobody can save. The hosted store has half a CPU.
- **Fix:** Refuse runs that overlap or aren't in order, which caps it at one pass. Limit rows per person.

#### M20. Upload limits are bigger than the containers' memory

- **Partly fixed, the rest accepted 29 December 2026.** One big one is saved at a time and takes less memory. The limits were lowered to 64MB and 32MB, then put back to 512MB, as Azure is only for testing and a computer has the room. On Azure's memory one that doesn't fit now fails by itself with a 500, and the service stayed up at 120MB for both.
- **Where:** `annotation-store/Collections/CollectionEndpoints.cs:156`, `messaging/Conversations/Endpoints.cs:38`,
  `infra/apps.tf:77` and `:82`
- **Status:** Confirmed from the numbers. Not load tested.
- **What's wrong:** Import and messages both take 512MB. annotation-store has 1GB and messaging 0.5GB, and both hold the whole request
  in memory more than once.
- **Scenario:** One signed-in person sends a 400MB attachment. Messaging runs out of memory and restarts, for everyone.
- **Fix:** Set the limits from the biggest real collection, well under the container's size, or give them more memory. Consider a
  limit per person.

#### M21. Guests leave a row in the database

- **Fixed 28 December 2026.** Guests are skipped, and the migration deletes the rows they'd left.
- **Where:** `annotation-store/Auth/NameCatchUp.cs:25-70`, `annotation-store/Program.cs:100`
- **Status:** Reproduced: one guest read left one `KnownNames` row.
- **What's wrong:** [guests.md](guests.md) says "Nothing a guest does can write a row". The name catch-up runs for guests as well. It
  saves their random guest id, never the name they typed, so the ethics rule itself still holds. The rows are never
  removed, and nor is the copy in memory.
- **Scenario:** Every guest visit adds a permanent row and runs four pointless updates over the big tables.
- **Fix:** Skip guests in `SeenAsync`, delete the `guest-` rows, and add a test.

#### M22. One unreadable slide empties the gallery

- **Fixed 28 December 2026.** It's left out with a warning in the log, and the rest show.
- **Where:** `tiler/Program.cs:61-67`, `tiler/Slides/SlideCatalog.cs:196-211`
- **Status:** Confirmed.
- **What's wrong:** The slide list reads every slide's details and lets any error through. The warm-up at start does catch it per slide.
- **Scenario:** One `.mrxs` in 200 is cut short by a failed copy. `GET /slides` gives a 500 and the gallery shows nothing.
- **Fix:** Log it and leave that slide out, as is done for Git LFS pointers.

#### M23. The Grafana dashboard is open to the network

- **Fixed 28 December 2026.** The ports only listen on this machine, and the image has a fixed version.
- **Where:** `dashboard/docker-compose.yml:6-11`
- **Status:** Suspected. The ports and the `latest` tag are confirmed. That this image lets anyone in as an admin without signing in is
  from memory of the image. Opening port 3000 in a private window would settle it.
  **Partly known:** [dashboard.md](breakdown/dashboard.md) lists the `latest` tag, but not the open ports.
- **What's wrong:** Ports 3000, 4317 and 4318 are published on every interface, with no sign-in set up. The logs hold user ids and session
  ids.
- **Scenario:** Someone on the same network opens port 3000 and reads who was in which session, or sends made-up measurements that end
  up in the evaluation.
- **Fix:** Bind the ports to `127.0.0.1` and pin the image version.

#### M24. A deployment that forgets its secrets runs on the public ones

- **Fixed 28 December 2026.** The dev secrets are in `appsettings.Development.json`. Anywhere else both services refuse to start on them unless `AllowDevSecrets` is set.
- **Where:** `annotation-store/appsettings.json:15`, `realtime-hub/appsettings.json:17-22`, `docker-compose.yml:41` and `:97`,
  `auth/realm/diss-realm.json:48` and `:62`
- **Status:** Confirmed. **Known:** the docs say to replace the guest key before deploying. What isn't said is that nothing stops you
  forgetting. The Azure Terraform does replace them, and has a test for it.
- **What's wrong:** The dev guest signing key and Keycloak client secrets are in the repo, and the services start on them without a word.
- **Scenario:** Someone deploys the compose file somewhere else. Anyone who's read the repo can make a guest token for any session whose
  id they know, or sign in as the client that can turn accounts off.
- **Fix:** Refuse to start outside Development with the committed values. Move them to `appsettings.Development.json`.

#### M25. Nothing checks for vulnerable dependencies

- **Fixed 28 December 2026.** `audit.yml` checks npm, NuGet and pip weekly and whenever packages change, and Dependabot opens the updates. All of them are clear.
- **Where:** `.github/workflows/`, `image-viewer/package-lock.json:1361` and `:2872`
- **Status:** Confirmed by running the audits - see [Checks run](#checks-run).
- **What's wrong:** No workflow runs an audit and there's no Dependabot config, which is how [C1](#c1-the-dev-server-can-be-made-to-run-anyones-code) went unnoticed. Besides Vite,
  `npm audit` lists Vitest's mocker (moderate, tests only) and `ws` 7.5.13 (high). `ws` comes with SignalR and is only used under
  Node, not in the browser, so it hardly matters here.
- **Scenario:** The next hole like C1 also goes unnoticed.
- **Fix:** Add `npm audit` and `dotnet list package --vulnerable` to CI on a schedule, or turn on Dependabot.

### Evaluation figures and scripts

These don't break the app, but the first three and [M30](#m30-registered-sections-are-slightly-off-when-theyve-been-turned) affect numbers the write-up quotes.

#### M26. The two edit policies' conflict rates aren't worked out the same way

- **Fixed 28 December 2026.** Both policies are out of first tries, worked out again from the saved runs, and a test checks the tables against the data.
- **Where:** `scripts/simulate_conflicts.py:207`, `scripts/eval_conflicts.py:80`, quoted in `docs/evaluation.md:56-75`
- **Status:** Reproduced from the committed data in `docs/evaluation-data/`.
- **What's wrong:** In first change wins, pressing "use mine" counts as another save. Those retries almost never collide, so they water
  the rate down. Last change wins has none.

  | People, notice delay | First change wins, quoted | First change wins, per first try | Last change wins |
  | -------------------- | ------------------------- | -------------------------------- | ---------------- |
  | 12, 5s               | 53.5%                     | 73.7%                            | 73.0%            |
  | 12, 2s               | 47.3%                     | 60.4%                            | 67.4%            |
  | 6, 5s                | 47.0%                     | 62.8%                            | 66.1%            |
  | 12, 5s, hosted       | 55.8%                     | 74.0%                            | 77.1%            |
  | 6, 5s, hosted        | 47.8%                     | 64.7%                            | 65.6%            |

- **Scenario:** A reader takes from the table that first change wins collides less. Worked out the same way, they're about the same,
  as you'd expect.
- **Fix:** Count first tries and retries apart, and correct the tables. Refused retries are
  `(refused - kept_theirs - used_mine) / 2`, so nothing has to be run again. "The other 6 were turned down again" (`docs/evaluation.md:81`) should be 3.

#### M27. The map benchmark's "median" of two runs is the lower one

- **Fixed 28 December 2026.** It averages the middle two, and saves every run and the worst one. The benchmark hasn't been run again, so the write-up says which figures are the lower of two.
- **Where:** `scripts/map_bench_headless.mjs:192-195`, quoted from `docs/evaluation.md:243`
- **Status:** Confirmed.
- **What's wrong:** With an even number of runs it takes the lower middle one. Of two runs, that's the lowest. Frame rates come out a
  little low, but worst frames and long tasks come out better than they were. Only that one figure is saved, so it can't be
  worked out again.
- **Scenario:** "No long tasks at all with ours" only shows that one of the two runs had none.
- **Fix:** Average the middle two, save every run, use the worst for a "none at all" claim, and run it again. The big gaps between
  renderers should hold, since both are affected.

#### M28. The viewport updates that "never arrived" were probably cut off by the script

- **Fixed 28 December 2026.** People start at different moments and it waits 2 seconds before disconnecting. It hasn't been run again on Azure, so the write-up says what the old figure can't tell you.
- **Where:** `scripts/eval_latency.mjs:97-105` and `:121-122`, quoted at `docs/evaluation.md:422-428`
- **Status:** That everyone sends at the same moment is confirmed. That the script caused the loss is suspected: waiting two seconds
  before disconnecting, and running 50 people hosted again, would settle it.
- **What's wrong:** Everyone's timer starts together, so 50 people send in one burst. The script then disconnects right after stopping
  the timers. One burst is 2,450 deliveries and 2,362 went missing, so it looks like the last burst.
- **Scenario:** The write-up says the hosted hub loses updates at 50 people when it may lose none.
- **Fix:** Start the timers at random offsets, and wait before disconnecting.

#### M29. The hosted admin password goes on a command line

- **Fixed 28 December 2026.** It goes in the environment, and a failure prints only what the run said. If a hosted run ever failed and printed its command, change that password.
- **Where:** `scripts/eval_conflicts.py:119` and `:142`
- **Status:** Confirmed. A test (`scripts/test_eval_conflicts.py:84`) expects it.
- **What's wrong:** Each run is started with the Keycloak admin password as an argument, so any process list shows it. If a run fails, the
  error prints the whole command, password included, and hides the real reason.
- **Scenario:** One of 54 hosted runs drops its connection, and the live admin password is in your terminal and any saved log.
- **Fix:** Pass it in an environment variable, and catch the error and print only what the run said. If a hosted run has ever failed this
  way, change that password.

#### M30. Registered sections are slightly off when they've been turned

- **Fixed 28 December 2026.** The half pixel's in, with a test on a turned picture. The landmarks haven't been scored again.
- **Where:** `volume-prep/register_sections.py:122-127` (`to_full_res`)
- **Status:** The formula being wrong is confirmed. How much it changes the quoted results is suspected: scoring again with
  `landmark_error.py` would settle it.
- **What's wrong:** Scaling a transform from the small copy to full size leaves out the half pixel between a small pixel's centre and its
  corner. There's no error if a section wasn't turned, and it grows with the angle and the scale: about 0.8 um at 16 degrees on the
  EPFL liver, 7.7 um at 45 degrees and 20 um at 180 degrees on Kartasalo's at 1/32.
- **Scenario:** The quoted medians are 29 to 46 um, so part of that could be this rather than the registration.
- **Fix:** Add `(I - A)(d - 1) / 2` to the shift, add a test with a turned image, then score again.

#### M31. The "empty everything" script doesn't run

- **Fixed 28 December 2026.** Every table's in it, and a test fails if one's missing.
- **Where:** `scripts/sql/reset_all.sql:2`
- **Status:** Confirmed from the schema. Not run.
- **What's wrong:** It leaves out `CellCountGroups` and `history."Snapshots"`, which point at `Collections`, so Postgres refuses the whole
  thing. It also misses `UserPresets`, `ViewedAreas`, `SlideTags`, `UserPreferences` and `KnownNames`.
- **Scenario:** You follow the playback README to start clean, and it fails. Nothing's lost.
- **Fix:** Add the tables, and a test that checks the list against the schema.

## Low

**All fixed 28 December 2026**, with what's in the last column unless it's one of these:

- **L4** - a lock rather than an index, since older data can have two sessions going.
- **L5** - said in the docs. The last one saved stays, under either policy.
- **L10** - both. The viewer sends changed text under a new id, and messaging answers 409 if one's reused.
- **L12** - 300 calls at once and 100 a second, and 1MB of sketches for one person's together.
- **L13** - the viewer puts them in order, and loads the list again if it can't.
- **L15** - said in the [ethics doc](ethics.md#whos-looking-at-what). It still shows everyone.
- **L18** - warned about at start, and the id's encoded everywhere. A link to one still can't work.

All confirmed by reading unless it says otherwise.

| #   | Where | What's wrong and when | Fix |
| --- | ----- | --------------------- | --- |
| L1  | `annotation-store/Program.cs:182` | Reproduced: posting an annotation with an id that's already saved, or a null label, gives a 500 rather than a 400 or 409. A retry after a lost answer hits this | Return the saved row if it's yours and the same, otherwise 409 |
| L2  | `annotation-store/Collections/CollectionEndpoints.cs:369` | Reproduced: an import with two rows sharing an id, or with no `annotations`, gives a 500. A retry after a lost answer fails too, and can leave an empty "import" change behind | Check the ids and lists first. Send a `Change-Set-Id` so a retry is recognised |
| L3  | `annotation-store/Collections/CollectionEndpoints.cs:531` | Taking someone out doesn't stop the link they joined by, so they can open it again and be back | Say so when removing someone, and offer to stop the link |
| L4  | `annotation-store/Collections/CollectionEndpoints.cs:319` | "One session at a time" per slide is only checked in code, so two requests together can make two | A unique index on open sessions |
| L5  | `annotation-store/Program.cs:370` and `:431` | Count settings (dot size, with ROI) and image adjustments are overwritten with no conflict check, even in first change wins sessions | Check them like colour, or say in the docs they're left out |
| L6  | `annotation-store/History/ChangeSets.cs:537` | Restore groups rows by text joined with a bar, so a label with `\|Notes=` in it can match another row and get its values | Use JSON for the key, as the rollback does |
| L7  | `annotation-store/History/HistoryLog.cs:211` | A change set keeps the time of its first save, so a form left open for an hour shows its last edit an hour early | Store when it was last added to as well |
| L8  | `annotation-store/Program.cs:414` and `:431` | Session presets have no length limits, though personal ones do | Use the same checks |
| L9  | `messaging/Conversations/Endpoints.cs:149-174` | Nobody checks the person you're writing to exists. A very long id gives a 500 from the index, and a null character in a message does too | Limit the length, check the id, and refuse null characters |
| L10 | `messaging/Conversations/Endpoints.cs:156-160` | If a send is saved but the answer's lost, changing the text and sending again returns the first version and your change disappears | A new id once the text changes, or 409 if it's different |
| L11 | `messaging/Conversations/Endpoints.cs:57` | Deleting a chat both people have hidden can race with a new message, which is deleted with it | Lock the conversation first |
| L12 | `realtime-hub/Slides/SlideHub.cs:115-138` | No limit on how often anyone, guests included, can call the hub. Each person can hold eight sketches of up to 1MB, sent to everyone who joins | A limit per connection, and a smaller sketch size |
| L13 | `realtime-hub/Slides/SlideRooms.cs:377` | Changes are numbered under a lock but sent after it, so two could arrive in the wrong order and one screen could keep the older one. Suspected: two people changing one colour in a tight loop would settle it | Ignore an update with a lower number for the same row |
| L14 | `realtime-hub/Program.cs:26` | The call to check membership has the default 100 second timeout, so a stuck annotation-store hangs joins | Set about 10 seconds, as the Keycloak call has |
| L15 | `realtime-hub/Presence/PresenceHub.cs:30` | Everyone signed in can see which slide and session everyone else is in. The comment says a session id isn't secret, but the ethics doc doesn't mention it | Say so in the ethics doc, or only show it to people in that session |
| L16 | `tiler/Slides/SlideHandlePool.cs:186` | Tile requests hold a thread while they wait for a slide handle, and carry on after the browser's cancelled them. A fast pan by a few people queues work nobody wants | Check for a cancelled request before reading |
| L17 | `tiler/Program.cs:123` | Tiles are kept for a day by address, so registering a volume again shows old tiles mixed with new ones | Put a version in the address |
| L18 | `tiler/Slides/SlideCatalog.cs:94` | Any file name can be a slide id, but links only allow letters, numbers, `_`, `.` and `-`. `Case 12.mrxs` opens from the gallery, then a reload goes to another slide | Warn about the name at start. Encode the id in `MapNode.tsx:390` |
| L19 | `image-viewer/src/components/MapNode.tsx:636-641` | No Retry button if a slide fails to load, and any error building the map says the tile server can't be reached. **Partly known** in [azure.md](azure.md) | Add Retry, and report the real error |
| L20 | `image-viewer/src/components/messages/AreaPreview.tsx:97` | Previews load tiles without `crossOrigin` and the map loads the same ones with it, so on Azure the browser may reuse a copy the map can't. Suspected: open a preview, then its slide, on the hosted site | Set `crossOrigin` on the previews |
| L21 | `image-viewer/src/index.tsx:35-39` | Every event and its contents go to the browser console, in the hosted build as well | Take it out, or only in dev |
| L22 | `image-viewer/src/context/AuthContext.tsx:130-139` | "Try again" after a failed sign-in can't work: the used code is still in the address, so it fails the same way | Take the code out of the address on failure |
| L23 | `image-viewer/src/context/CollectionContext.tsx:307` | The session you were in is remembered per tab, not per person, so after Switch user the next person can be told they've been removed | Add the user's id to the key |
| L24 | `image-viewer/src/context/SharedCountContext.tsx:100-110` | Cancelling a shared count while placing its box leaves a flag set, so the next one you're in doesn't close when it's finished and its dots can be saved twice | Clear the flag on any change of stage |
| L25 | `image-viewer/src/components/cell-count/Saved/CountGroups.tsx:44` | Count group notes are wiped if their save fails, or if you keep typing during it | Only reset after a save that worked |
| L26 | `image-viewer/src/components/collections/collectionGeoJson.ts:336` | A file where every shape is above the slide's top edge is imported mirrored. Empty groups don't survive export and import | Mark which way up it is in the export, and write out empty groups |
| L27 | `image-viewer/src/context/RealtimeContext.tsx:281-284` | Everyone reloads the collections list each time anyone joins, guests included. After a hub restart with 50 people that's about 2,500 requests | Wait and do it once, and skip guests |
| L28 | `.github/workflows/auth.yml:30-42` | Only one of the auth scripts is linted, and the realm check leaves out `account-deactivation` | Lint them all and add the client |
| L29 | `.github/workflows/scripts.yml:48` | The Node tests in `scripts/`, which cover quoted results, never run in CI | Install Node there and run `node --test` |
| L30 | `scripts/teardown_users.py:102-169` | Turning test users off first means a later `--delete` can't sign in as them, so they stay in sessions for good. Covering everyone by default is **known** | Turn them on first, or refuse |
| L31 | `volume-prep/register_sections.py:559`, `volume-prep/convert_sections.py:382` | The registration file is written before the pictures, so a failed run leaves them not matching. Two input files with the same number silently replace each other | Write the file last, and refuse duplicates |
| L32 | `scripts/time_api.py:53`, `scripts/sql/delete_stress_test.sql`, `scripts/run_all.py:602` | The "95%" of ten calls is just the slowest. The stress test clean-up leaves its groups and snapshots. `--stop-docker` also stops services that were already running | Label it, clear them, and only stop what it started |

## Known or deliberate

Already in the docs, checked against the code, and not counted above:

- **The tiler has no sign-in.** Fine for public slides only - [tiler.md](breakdown/tiler.md#9-known-gaps).
- **Any origin is allowed locally.** The hosted setup sets the viewer's address.
- **One copy of the hub**, with everything in memory - a restart empties every room.
- **The hub doesn't check edits against the store.** [M6](#m6-someone-removed-from-a-session-stays-in-its-live-room) is what that leaves open.
- **History, snapshots, messages and names are never cleared.** [todo.md](todo.md) section 11.
- **A restore can't be put back.** Any editor can put back anyone's change.
- **Guests see members' Keycloak ids** - [guests.md](guests.md#known-gaps).
- **The map loads every annotation**, and there are no component tests.
- **Azure shortcuts:** one database login shared by every service, passwords in the local Terraform state,
  a public Keycloak admin console, deploy jobs turned off, and nearly every database connection
  accounted for. Noted in `infra/` and [azure.md](azure.md).

**Docs that were out of date or wrong**, all put right on 28 December 2026

- [realtime-hub.md](breakdown/realtime-hub.md#12-known-gaps) and [tiler.md](breakdown/tiler.md#9-known-gaps) say the allowed origins
  need setting before deploying. That's done.
- [realtime-hub.md](breakdown/realtime-hub.md#12-known-gaps) says every guest behind a proxy shares one rate limit. The hub now reads
  the real address from a proxy on the same machine. Other proxies still share one.
- [guests.md](guests.md) says guests can't write a row ([M21](#m21-guests-leave-a-row-in-the-database)).
- [version-control.md](breakdown/version-control.md) section 12 says going back always catches a change you haven't seen
  ([H5](#h5-its-changed-since-you-opened-it-misses-autosaves)), and that a save during a rollback only reaches rows it didn't touch ([M3](#m3-an-autosave-during-a-rollback-can-be-overwritten)).

## Checked and sound

- Every annotation-store endpoint checks your role from the token, and a collection you're not in is a 404. History is the one exception
  found ([H4](#h4-history-can-be-used-to-change-a-session-you-no-longer-have-access-to)).
- Guest tokens work for one session and only on marked endpoints. Messaging and presence refuse them.
- Invite codes are 72 random bits and never go in history. Accepting one is locked, so the editor limit holds.
- All raw SQL takes values as parameters. No injection found.
- No way out of the tiler's data folder: ids are looked up in a list, and a volume can only name files in its own folder.
- No script injection found: messages, names and tags show as plain text, the docs page has raw HTML off, and demos are sandboxed.
- Single edits lock the row before checking for a conflict.
- The migrations move data before dropping columns.
- No live secrets found in the tracked files. The dev ones are in [M24](#m24-a-deployment-that-forgets-its-secrets-runs-on-the-public-ones).

## Coverage

**Read:** `annotation-store/`, `realtime-hub/`, `messaging/`, `tiler/`, `auth/`, `infra/`, `dashboard/`, `scripts/`, `playback/`,
`volume-prep/`, `image-viewer/`, both compose files and every workflow, plus how the services fit together (tokens, ports, proxy, limits).

**Only skimmed**

- CSS, `image-viewer/public/demos` (apart from its runner), and most test files, which were searched rather than read.
- EF's generated migration files. The migrations' own SQL was read.
- The dashboard's panels: their queries were listed, not checked.
- `playback/` was being edited at the same time, so this is about the committed version.

**Not covered**

- Nothing was run in a browser, against Postgres, or against the hosted site, because the local services were in use. So the races
  ([M3](#m3-an-autosave-during-a-rollback-can-be-overwritten), [M4](#m4-a-rollback-and-an-ordinary-save-can-deadlock), [M5](#m5-a-delete-can-lose-an-edit-made-at-the-same-moment), [M11](#m11-a-slow-list-of-collections-can-throw-you-out-of-your-session), [M14](#m14-in-first-change-wins-sessions-you-can-conflict-with-yourself)) and the blank page in [H1](#h1-a-guest-can-turn-everyones-viewer-blank) and [H2](#h2-one-bad-saved-row-blanks-a-collection-for-everyone-who-opens-it) are from the code.
- No load testing.
- The Azure account itself: only the Terraform was read.
- `volume-prep`'s Python packages weren't audited.
- Git history was only searched for secret-looking file names, not contents.

<a id="checks-run"></a>

### Checks run

All on copies outside the repo. Nothing was installed or built in it, and no service or database was touched.

| Check | Result |
| ----- | ------ |
| `npm audit` on `image-viewer`'s lock file | 1 critical, 1 high, 2 moderate ([C1](#c1-the-dev-server-can-be-made-to-run-anyones-code), [M25](#m25-nothing-checks-for-vulnerable-dependencies)) |
| `npm audit` on `playback`'s lock file | None |
| `dotnet list package --vulnerable --include-transitive`, all four services | None |
| Throwaway tests on annotation-store, SQLite | Reproduced H4, H5 (both endpoints), M1 (two cases), M19, M21, L1 and L2, and the store half of H2 |
| Throwaway tests on realtime-hub, in memory | Reproduced M6 and M13, and the hub half of H1 |
| `ownText.ts` run alone in Node | Reproduced H3 |
| The map library given bad GeoJSON | Throws, as H1 and H2 say |
| A message attachment with a bad shape, through the viewer's own code in Node and an import on SQLite | Hidden in the preview, saved, then the map code throws (H2) |
| Callers of the code in H1, H2, H3 and H5 looked up in the code graph | Found the message route in H2. The graph is from 4 December, so what it showed was checked in the current code |
| Project notes and earlier versions of the docs compared with today's | Two findings changed to partly known (M7, M23) |
| Conflict rates worked out again from `docs/evaluation-data/` | M26's table |
| Search of tracked files for keys, tokens and passwords | Only the dev values in M24, and the dev users' password in the realm file and scripts |

The project's own test suites weren't run, since no code changed.
