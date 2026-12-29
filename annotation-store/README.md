# annotation-store

[![annotation-store](https://github.com/ewanhmack05/Diss-Project/actions/workflows/annotation-store.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/annotation-store.yml)

ASP.NET Core (.NET 10) + EF Core (Npgsql) backend for persisted annotations
and cell counts, one Postgres database shared by both via a single
`AnnotationDbContext`.

## Running

```bash
dotnet run --project annotation-store --urls http://localhost:5252
```

Localhost is enough even when sharing the viewer with other machines -
the viewer's dev server proxies to it (see the root README).

In `Development`, the app runs any pending EF Core migrations against the
configured database automatically on startup - no manual
`dotnet ef database update` needed for a normal day-to-day pull.
`Database__MigrateOnStartup=true` does the same in any environment - the
Docker image sets it.

Shapes are saved with coordinates to a tenth of a slide pixel
([GeoJsonRounding.cs](Annotations/GeoJsonRounding.cs)). Ones saved before
that can be rounded once, after which it exits rather than serving:

```bash
dotnet run --project annotation-store -- round-geojson
```

It writes straight to the rows, so nothing shows on the History tab, and
running it again finds nothing to do.

### Tests

```bash
dotnet test annotation-store/Tests
```

On in-memory SQLite, so nothing needs to be running. To run the same tests
on Postgres - the migrations, Npgsql's SQL, and the `[PostgresFact]` ones
that need requests at the same moment - point them at a server. Each test
class makes a database of its own and drops it afterwards:

```bash
ANNOTATION_STORE_TEST_POSTGRES="Host=localhost;Port=5432;Username=postgres;Password=..." dotnet test annotation-store/Tests
```

### In Docker

```bash
docker build -t diss-annotation-store annotation-store
```

It needs a Postgres and Keycloak, so it's easiest through the root
`docker-compose.yml`, which sets everything it takes:
`ConnectionStrings__AnnotationStore`, `Auth__MetadataAddress` (Keycloak's
address inside Docker) and `OTEL_EXPORTER_OTLP_ENDPOINT`. Listens on 8080
in the container.

## Sign-in and collections

Every endpoint needs a Keycloak access token (see [auth/](../auth)), checked
in `Auth/KeycloakAuth.cs` - settings under `Auth` in `appsettings.json`. The
user always comes from the token's `sub`, never from the request. The only
exceptions are guests, below, and `GET /invites/{code}/guest`, which needs no
sign-in at all.

There are two kinds of collection:

- **Personal** - made automatically, one per person per slide
  (`POST /collections/ensure`). Only ever theirs.
- **Session** - started by someone (the host) to work with others, who join
  through an invite link. Ending one makes it read-only and stops its links,
  but keeps it so people can look back at it.

A personal collection can be **shared** by its owner. Anyone signed in then
sees it in their list for that slide and can read everything in it, as a
viewer, without being a member.

| Endpoint                                    | Who                          | What                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /collections?slideId=`                 | anyone                       | Collections on the slide you're in - your own, then sessions still going, then ended ones, then other people's shared ones - with your role, the members, how many annotations and cell counts each has, and when one was last added                     |
| `GET /slides/summary`                       | anyone signed in, not guests | For the viewer's gallery - `[{ slideId, collections, liveSessions }]`, one row per slide, by `slideId`. `collections` is how many you could open there that have an annotation or cell count in them (empty ones aren't counted - `ensure` makes everyone one just for opening a slide). `liveSessions` is how many sessions you're in there that haven't ended, empty or not. A slide with neither isn't in it, so nothing at all is `[]` |
| `GET /collections/{id}`                     | members                      | Everything in it - annotations, cell counts, presets                                                                                                                                                                                                     |
| `GET /collections/{id}/export`              | members, or anyone if shared | Its annotations and cell counts (dots and ROI included), oldest first - what the viewer's GeoJSON export reads                                                                                                                                           |
| `GET /collections/{id}/membership`          | members                      | Your role, its kind and whether it's ended - what the realtime hub checks before letting you into a session's room                                                                                                                                       |
| `POST /collections/ensure`                  | anyone                       | Get or create your own for `{ slideId }`                                                                                                                                                                                                                 |
| `POST /sessions`                            | anyone                       | Start a session on `{ slideId, collectionName?, maxEditors?, editPolicy?, hostSeesViewed? }`, hosted by you. `hostSeesViewed` (off by default) lets you see [what everyone viewed](#viewed-areas). `editPolicy` is `lastWriteWins` (the default) or `firstComeWins` - see below. One at a time per slide - with one not ended, it's a 409 with that one instead |
| `PUT /collections/{id}`                     | owner                        | Rename                                                                                                                                                                                                                                                   |
| `PUT /collections/{id}/sharing`             | owner                        | Personal only - `{ shared }`. Lets anyone signed in view it, read-only                                                                                                                                                                                   |
| `POST /collections/{id}/import`             | editor, owner                | `{ annotations, cellCounts, groups?, source? }` from a GeoJSON import or something sent in a message, saved together or not at all, and stamped as you. `source` says where it came from - see [where a change came from](#where-a-change-came-from). Sent again with the same `Change-Set-Id`, it answers with what the first one did. 400 for a missing list or an id in it twice, 409 for rows that are already there, 413 over 512MB |
| `DELETE /collections/{id}`                  | owner                        | Delete, with everything in it                                                                                                                                                                                                                            |
| `POST /collections/{id}/end`                | host                         | End a session                                                                                                                                                                                                                                            |
| `PUT /collections/{id}/members/{userId}`    | host                         | Change someone's role - `{ displayName, role: "editor" \| "viewer" }`                                                                                                                                                                                    |
| `DELETE /collections/{id}/members/{userId}` | host, or that member         | Take someone out, or leave. An invite link they still have lets them back in, so the host can send `?stopLink=true` to stop the session's links with it                                                                                                 |
| `POST /collections/{id}/invites`            | host                         | New invite link - `{ role, hours }` (up to a week). Any earlier link stops                                                                                                                                                                               |
| `GET /collections/{id}/invites`             | host                         | The session's working link                                                                                                                                                                                                                               |
| `DELETE /collections/{id}/invites/{code}`   | host                         | Stop a link                                                                                                                                                                                                                                              |
| `GET /invites/{code}`                       | anyone with the code         | What it's for - session, host, role, who's in it, and whether it's `open`, `expired`, `stopped` or `ended`                                                                                                                                               |
| `POST /invites/{code}/accept`               | anyone with the code         | Join with the link's role. 410 if it's run out                                                                                                                                                                                                           |
| `GET /invites/{code}/guest`                 | anyone, no sign-in           | For joining as a guest - `{ collectionId, slideId, collectionName, hostName, status, expires }`. 404 for an unknown code                                                                                                                                 |

Annotations, cell counts and image adjustments check the same membership:
any member can read, `editor` and `owner` can add, change and delete. Not
being a member gets a 404, so it doesn't give away whether it exists. Nothing
in an ended session can change (409).

### Guests

Someone without an account can open an invite link as a guest, view only.
realtime-hub gives them a guest token (contract in
[docs/guests.md](../docs/guests.md)), checked here in `Auth/GuestAuth.cs`:
HS256, signed with `GuestTokens:SigningKey` (base64, 32 bytes, the same value
as the hub's), issuer `realtime-hub`, audience `diss-guest`, and it has to be
in date. Its `sub` is a `guest-` id and `guest_session` is the one session
it's for. There's no name in it, so the name a guest types never reaches this
service.

A guest token only works on these, and is a 401 everywhere else:

- `GET /collections?slideId=` - just their session, with `myRole: viewer`,
  if it's on that slide. Otherwise `[]`
- `GET /collections/{id}/membership` - `role: viewer` for their session
- `GET /annotations`, `/annotations/total`, `/annotations/facets`
- `GET /cellcounts`, `/cellcounts/total`, `/cellcounts/facets`,
  `/cellcounts/groups`, `/cellcounts/{id}`
- `GET /annotationgroups`
- `GET /imageadjustments`
- `GET /slidepresets?slideId=` - their session's slide, 404 for any other

On those a guest is a viewer of their own session (ended or not) and gets a
404 for anything else, a personal collection included, even a shared one.
Guests never get a row in `CollectionMembers` - nothing they can call writes
anything - so a session's member list is only ever people with accounts.

The key in `appsettings.Development.json` is a dev key. Outside Development it
won't start without one of your own (`GuestTokens__SigningKey`), with the same
value in realtime-hub. The root `docker-compose.yml` sets `AllowDevSecrets` to run
on the dev one. **Never set that on anything other people can reach.**

## Pointing it at your database

Copy `.env.example` to `.env` and fill in your real connection string:

```bash
cp annotation-store/.env.example annotation-store/.env
```

```
ConnectionStrings__AnnotationStore=Host=localhost;Port=5432;Database=annotationtest;Username=postgres;Password=<yours>;
```

`.env` is gitignored - it never gets committed, `.env.example` (no real
values) is the tracked template. `Program.cs` loads it via `DotNetEnv`
before the host reads configuration, into the same
`ConnectionStrings__AnnotationStore` env var ASP.NET Core's built-in
environment-variables config source already understands (double
underscore = nested config key). That's deliberate: if this ever runs
somewhere hosted, the exact same env var - set by whatever's hosting it,
no `.env` file involved - works with zero code changes. `dotnet ef` (when
you run it directly, e.g. adding a new migration) doesn't go through
`Program.cs`'s startup code, so it won't see `.env` - export the same env
var in your shell first if you need to run an `ef` command against a
non-default database.

Who it trusts to sign people in is under `Auth` in `appsettings.json`, the same in
messaging and realtime-hub: `MetadataAddress` (where Keycloak's signing keys are),
`Realm` (`diss`) and `Audience` (`diss-api`, which has to be in the token). As
environment variables they're `Auth__MetadataAddress` and so on.

The target database (`annotationtest` above, or whatever name you use)
doesn't need to exist yet - `Database.Migrate()` on startup creates the
database itself (as long as the connecting user has that privilege - true
by default for Postgres' `postgres` superuser) as well as the schema.

## API

Everything is per collection - reading needs you in it, writing needs
editor or owner - apart from [preferences](#preferences) and [your own
presets](#adjustment-presets), which are per person.

Every write to annotations, groups, cell counts, image adjustments, an
import, a collection delete or a change to its settings (name, sharing, ending,
members and links) goes in a **change set** - who did it, what, and when. Send a `Change-Set-Id` header (a GUID) to choose it, so several
requests count as one change - the viewer sends one id with every batch of a
bulk change. Leave it out and the write gets a change set of its own. The
response's `Change-Set-Id` header says which it went in. An id already used
by someone else, or in another collection, is a 400. A write that can't get
at the rows in time, or that the database stops because it and another are waiting
for each other, is a 503 with nothing saved, so send it again.

**Two people changing the same thing.** A session is `lastWriteWins` or
`firstComeWins` (`editPolicy`, picked by the host - personal collections are
always `lastWriteWins`). It's checked per field, for an annotation's colour
and group and a group's name and notes. A save sends the
value it started from (`wasColour`, `wasName`, `wasNotes`, or `wasColours` /
`wasGroups` by id for a bulk change). It's in the way of someone else's
change when the stored value isn't that any more and the save would change
it again: a 409 under `firstComeWins`, with `{ entity, id, current,
changedBy, changedAt, changed }` - the row now and the last change to those
fields - and saved anyway under `lastWriteWins`, with an `Overwrote: 1`
header. A field sent the same as its was isn't being changed, so it's left
as it is. No was, no check. Either way it's counted on the
`annotation_store.conflicting_saves` metric. See
[version-control.md](../docs/breakdown/version-control.md#8-two-people-changing-the-same-thing).

**Labels and notes** on annotations and cell counts are merged live in the
viewer, and each person saves only what they typed. They're checked in every
collection, whatever the policy: send `wasLabel` and `wasNotes`, and a save that
would change text that's been changed since is a 409 with `text: true` and
`current` (`{ id, label, notes }`), to work out again from what's there and send
again. One that's the same as its was is left as it is. Every answer about a
row's text has a `Text-At` header, when that was what's stored, in microseconds,
taken with the row locked - so the later one's newer, whatever order they arrive
in. Turned down ones are counted on `annotation_store.text_saves_refused`.

**History is kept apart from the data.** What every change did to each row
goes in the `history` schema (`History/`): a delete keeps the whole row, an
edit keeps just the columns it changed, before and after. The live tables
only ever hold what's there now - a delete takes the row out. The one
exception is a deleted collection, which stays in its table, hidden, since
it holds everything in it. Nothing in the history is purged.

- `GET /changesets?collectionId=&skip=&take=` - the collection's change
  sets, newest first: `{ id, collectionId, userId, userName, what, created,
deleted, source }`, `source` being where it came from or null, and `deleted` being how many rows it deleted that are still
  deleted - and haven't been put back and deleted again by something later,
  which makes them that change's. Anyone who can read the collection, guests
  included. Narrowed with the Saved lists' names (`ChangeSetFilter` in
  `History/ChangeSetFilter.cs`):
  - `createdBy` - who made it, Keycloak ids, repeat for more than one
  - `kind` - `add`, `change`, `delete`, `merge`, `import`, `restore` or
    `people` (sharing, ending, members and links), repeat for more than one.
    Change is anything that isn't one of the others. Anything else is a 400
  - `from` / `to` - when, `from` included and `to` not
  - `order=oldest` turns it round
- `GET /changesets/facets?collectionId=` - `{ authors, kinds }`: who's made
  changes and how many, and how many of each kind, for the filter popout
- `GET /changesets/{id}/changes` - what one change set did, for the
  History tab's detail page: `{ changes, created, deleted, deletedNames,
groups, deletedRows }`. `changes` is every column it changed, grouped - `{ entity,
column, before, after, count, names }`, so a recolour of 48 annotations
  from red to blue is one, with the first 5 rows' names (null for one
  that's gone since). `deletedNames` names the first 5 rows it deleted,
  `deletedRows` is the same 5 as `{ entity, id, name }` so one can be opened,
  and `groups` names every group a `GroupId` in `changes` points at, gone ones
  included. Only reads the update entries and the names out of the deletes,
  never a deleted row's whole copy. Someone joining or leaving is their `Role`
  from or to null, under their name. A link's code is never in it. Same access
  as the list
- `GET /changesets/{id}/deleted?search=&skip=&take=` - everything it deleted, in
  order: `{ total, rows }`, each row as in `deletedRows` and `total` how many
  match. Rows that are back are still listed. Same access
- `GET /cellcountgroups?collectionId=` lists a collection's groups of cell counts with how many are
  in each, `POST /cellcountgroups` makes one from `{ collectionId, name, cellCountIds? }`, and `PUT`
  and `DELETE /cellcountgroups/{id}` change `{ name?, notes? }` or remove it, leaving its counts.
  `PUT /cellcounts/group` with `{ collectionId, ids, groupId }` moves counts in, or out with no
  `groupId`. `POST /cellcountgroups/{id}/merge` with `{ intoId }` moves everything in it across and
  removes it. The same as annotation groups, first change wins included: `wasName`, `wasNotes` and
  `wasGroups` say what a save started from. `group=` narrows `GET /cellcounts`, as it does annotations
- `GET /changesets/{id}/changes` also has `copiedFrom` for something sent in a
  message - `[{ entity, from, to }]`, which row each new one was copied from
- `GET /changesets/total?collectionId=` - how many change sets the
  collection has, for the viewer's History pager. Same access as the list
- `POST /changesets/{id}/restore` - puts it back how it was before that
  change, as a change of its own: every row it deleted comes back, and every
  column it changed on a row that's still here goes back - but only where
  nobody's changed it again since. So a deleted or merged group comes back
  with what was in it, and a later edit is never undone. Any editor, for
  anyone's change set - except a deleted collection, which only its owner
  can bring back (and not while they've a newer personal one for that slide -
  409). Answers `{ counts, annotations, groups, cellCounts,
imageAdjustments, changedAnnotations, changedCellCounts, changedGroups,
changedCellCountGroups, textWas }`: `counts` is `{ annotations,
groups, cellCounts, imageAdjustments, collection }`, how many of each came
  back, the lists are the rows that came back as the reads give them -
  groups with their member `count`, cell counts as the Saved list has them
  (no `dots`) - and `changedAnnotations` and `changedCellCounts` are ones
  that were already there and went back how they were, and the same for the
  groups. `textWas` is `{ id, label, notes }` for each annotation and count whose
  text it changed, as it said before this, null for one that didn't change.
  Restoring again answers zeros and empty lists. A change that's only settings
  can't be put back (409)
- `GET /annotations/{id}/history?collectionId=&skip=&take=`, and the same on
  `/cellcounts/{id}/history` - one row's timeline, newest first: `{ versions,
total, latest, groups }`. Each version is `{ id, changeSetId, userId,
userName, what, created, op, changes }`, `op` being `create`, `update` or
  `delete`, and `changes` the columns an update changed, in the same shape as
  above. A delete's whole copy is never sent. `latest` is the newest entry.
  Same access as the change set list, guests too
- `GET /annotations/{id}/history/{entryId}`, and on `/cellcounts` - what going
  back to that entry would do, changing nothing: `{ gone, changes, groups,
groupGone, latest, seen }`. `gone` means it's deleted now, so `changes` is what
  it'd come back as. `groupGone` names the group it was in, if that's gone
  since. 409 if the history doesn't say how it was. Same access
- `POST /annotations/{id}/history/{entryId}/restore?latest=&seen=`, and on
  `/cellcounts` - puts the row how it was just after that entry, undoing every
  change to it since, whoever made them. On a delete entry, that's how it was
  when it was deleted. A row that's deleted comes back, a count with its dots
  and region of interest. Its own change set (`restore annotation`,
  `restore cell count`), so it can be gone back on as well. Answers the same as
  a change set's restore. If it's already so, zeros and no change set.
  `latest` is the newest entry the person saw: if there's a newer one it's a
  409 and nothing changes, whatever the session's edit policy. `seen` is a hash
  of the row as the preview showed it, and a 409 the same way if it's different
  now - an autosave folded into the newest entry changes the row without making a
  newer one. Either left out isn't checked. Editors only (403 for a viewer, 404 for someone not in it or an
  entry that isn't this row's, 409 for an ended session)
- `GET /changesets/{id}/rollback` - what putting the whole collection back to
  just after that change would do, changing nothing: `{ annotations, groups,
cellCounts, latest, seen, entriesWalked, fromSnapshot }`. The first three are `{
back, changed, gone }`, how many of each kind come back, go back how they
  were and are taken out. `latest` is the collection's newest entry.
  `entriesWalked` and `fromSnapshot` say what it took to work out, and
  `snapshots=false` works it out without a snapshot, for timing the two. Same
  access as the change set list, guests too. 409 if the change recorded nothing
- `POST /changesets/{id}/rollback?latest=&seen=` - does it, as its own change set
  (`restore collection`), in one transaction. Answers the same counts, not the
  rows - there can be too many, so the viewer loads them again. Image adjustments
  stay as they are. If it's already so, zeros and no change set. `latest` is the
  newest entry the person saw: if there's a newer one it's a 409 and nothing
  changes, whatever the session's edit policy. `seen` is the same check on what's
  in the collection, as above. Either left out isn't checked. Editors
  only (403 for a viewer, 404 for someone not in it, 409 for an ended session)

- `GET /annotations?collectionId=` (gzipped if the browser takes it, like
  every JSON answer here) - every annotation in the collection,
  newest first. What the map loads
- `GET /annotations?collectionId=&skip=&take=&search=` plus filters - one
  page of them, for the viewer's Saved list. All optional; `take` is 1-500.
  `search` matches label, notes or shape, ignoring case. The filters (see
  `SavedFilter` in `Paging/Paging.cs`):
  - `createdBy` - Keycloak user ids, repeat for more than one
  - `shape` - `rectangle`, `line`..., repeat for more than one
  - `colour` - hex, ignoring case, repeat for more than one
  - `otherThan` - any colour but these, alongside `colour` - the viewer's
    Custom sends its palette here
  - `hasNotes` - `true` or `false`
  - `group` - group ids, or `none` for ones not in a group, repeat for
    more than one
  - `from` / `to` - when it was saved, `from` included and `to` not
- `GET /annotations/total?collectionId=&search=` plus filters - how many
  there are, or how many match - for the page count
- `GET /annotations/facets?collectionId=` - what there is to filter by:
  `authors` (`{ id, name, count }` by name - rows from before sign-in aren't
  included) and `colours` (`{ colour, count }`, most used first)
- `POST /annotations` - create one (body: `Annotation` minus `id`/`created`,
  both are assigned server-side if omitted). `sliceFrom` / `sliceTo` are the
  slices of a volume it's on, inclusive, for a 3D marker: both left out (or
  null) means every slice, otherwise both set with `0 <= sliceFrom <= sliceTo`,
  or it's a 400. `PUT` doesn't touch them - `PUT /annotations/{id}/slices` moves them. The import
  checks each annotation the same way. So that every viewer can draw what's
  saved, these are 400s too, here, on a count and in an import (`SaveChecks`):
  a label over 200 characters, notes over 10,000, a colour that isn't hex, a
  `shape` the viewer doesn't have, and `geoJson` that isn't a Polygon or a
  LineString. So are a null or a null character in any of its text. An id with
  history in another collection is a 409, as going back on that history would change
  this row. The same id with the same shape, from the same person, is a 200 with
  the saved one, so a lost answer can be sent again. Any other id that's in use is
  a 409. `POST /cellcounts` does the same by its dots
- `PUT /annotations/{id}` - update `label`/`notes`/`colour`, with
  `wasLabel`, `wasNotes` and `wasColour` to check them (see above)
- `PUT /annotations/{id}/slices` - move it to other slices of a volume:
  `{ sliceFrom, sliceTo, was }`, both null for every slice, `was` the range
  the change started from (`{ sliceFrom, sliceTo }`). Under first come wins
  a `was` that's no longer there is a 409 naming who moved it and which end;
  under last write wins it goes through with an `Overwrote` header. A range that's
  half set, below 0 or backwards is a 400. Moving it to where it is records
  nothing. Its own endpoint so it isn't caught up in the label and notes
  saving as they're typed
- `DELETE /annotations/{id}` - delete (the row goes to the history - see above)
- `PUT /annotations/bulk` - many at once, from the viewer's Select tab:
  `{ collectionId, ids, colour?, setGroup, groupId?, wasColours?, wasGroups? }`.
  `colour` recolours them all; `setGroup` moves them all into `groupId`, or
  out of any group when it's null. Ids not in the collection are skipped -
  `{ count }` says how many changed. Under `firstComeWins` the ones in the
  way of someone else's change are left alone and listed in `conflicts`, as
  they are now; under `lastWriteWins`, `overwrote` says how many replaced
  someone's. Up to 20,000 ids
- `POST /annotations/bulk-delete` - `{ collectionId, ids }`, same rules
- `GET /annotationgroups?collectionId=` - the collection's groups, by name,
  each with how many annotations are in it
- `POST /annotationgroups` - `{ collectionId, name, annotationIds? }` - a new
  group, with those annotations put straight in it
- `PUT /annotationgroups/{id}` - `{ name?, notes?, wasName?, wasNotes? }` -
  either or both, checked like an annotation's colour
- `POST /annotationgroups/{id}/merge` - `{ intoId }` - moves everything into
  that group and deletes this one, in one transaction. Notes are joined.
  The delete says where it went, so an annotation put back later that was
  in it lands in `intoId`
- `DELETE /annotationgroups/{id}` - delete it. Its annotations stay,
  ungrouped. Putting it back puts them back in it

A group (`Annotations/AnnotationGroup.cs`) is a named set of annotations in
one collection, one level deep - an annotation's `GroupId` is the one it's
in, if any, and always one in the same collection (a 400 otherwise). Groups
go out in a GeoJSON export by name, with their notes, and an import puts
annotations into the collection's group of that name, making it if there
isn't one and adding the file's notes for it.

**Slide tags** (`SlideTags/`) are tags on slides for the gallery's Filter
sheet, not in any collection. Anyone signed in can see and change all of
them, and every change is in the history and can be put back with
`POST /slidetags/history/{id}/restore`. Their change sets hang off one
hidden collection (`Kind = Library`) that nobody can reach as a collection.
Endpoints and rules are in [docs/slide-tags.md](../docs/slide-tags.md).

- `GET /cellcounts?collectionId=&skip=&take=&search=` plus filters - same
  as annotations, but `withRoi` (`true`/`false`) instead of `shape` and
  `colour`; `search` matches label or notes. Without the dots (`dots` is null) - each
  count has `colourCounts` and `placedByCounts` instead, worked out when
  it's saved and kept on the row (`CellCounts/CellCountSummary.cs`). Counts
  from before that get them the first time they're listed
- `GET /cellcounts/total?collectionId=&search=` plus filters - same as annotations
- `GET /cellcounts/groups?collectionId=&search=` plus filters - how many match
  in each group, `[{ groupId, count }]`, with `groupId` null for the ones in
  no group. Groups with no match are left out
- `GET /cellcounts/facets?collectionId=` - same as annotations, with
  `colours` always empty
- `GET /cellcounts/{id}` - one count, dots and ROI box included
- `POST /cellcounts` - create one (body: `CellCount` minus `id`/`created`,
  both are assigned server-side if omitted). Takes up to 80 MiB, room for a
  million dots - everything else has Kestrel's 30 MB default
- `PUT /cellcounts/{id}` - update `label`/`notes`/`withAnnotation`/`withRoi`/
  `count`/`dotSize`, with `wasLabel` and `wasNotes` to check the text
- `DELETE /cellcounts/{id}` - delete. Its ROI box is left as it is, so it
  comes back with a restore

Bad `skip`/`take` is a 400. Paging is newest first with the id breaking
ties, so no row turns up on two pages.

### Adjustment presets

`{ imageAdjustmentId, adjustmentName, adjustments, created, userId }`, with
`adjustments` the sliders as JSON text. Your own are on every slide, with no
history, and one with a `slideId` is on that image for everyone:

- `GET /userpresets` - yours, by name, without the ones on an image. A guest
  gets a 401
- `GET /slidepresets?slideId=` - everyone's on that image, guests too. `userId`
  is empty on anyone else's
- `POST /userpresets` - body `{ adjustmentName, adjustments, imageAdjustmentId?, slideId? }`.
  201. A name up to 200 characters and a JSON object up to 4096, or a 400. An id
  that's in use is a 409. Undoing a delete is this with the old id
- `PUT /userpresets/{id}` - the name and adjustments. 404 if it isn't yours
- `DELETE /userpresets/{id}` - 204, or 404 if it isn't yours

Shared with a session, with `collectionId` and `slideId` too, and in its history:

- `GET /imageadjustments?collectionId=` - anyone in it, guests too
- `POST /imageadjustments`, `PUT` and `DELETE /imageadjustments/{id}` - editors.
  A personal collection is a 400, and so is a name or settings over a preset's
  limits. Not checked for someone else's change first, so the last one saved stays

### Viewed areas

Which parts of a slide you've viewed, for the shroud on the viewer's overview
(see [docs/viewed-areas.md](../docs/viewed-areas.md)). Not per collection and
not in any change set. A guest gets a 401. It's yours only, unless you join a
session started with `hostSeesViewed` - the invite's preview says so first.

- `GET /viewedareas?slideId=&rule=&slice=` - `{ slideId, rule, columns, rows, runs,
  started, updated, slice }`. `slice` is from 0, and 0 when it's left out. `runs`
  is start, length pairs of the cells viewed, counted row by row from the top
  left. Empty, with null dates, when nothing's saved
- `POST /viewedareas` - `{ slideId, rule, columns, rows, runs, slice }`, adding those
  cells to what's there. 204. Nothing's ever taken away, so sending the same
  thing twice is fine and two tabs can't undo each other. A run off the slide,
  or a grid that isn't the size of the one saved, is a 400. So are runs out of
  order or over each other, and a new row for someone with 5,000 already
- `GET /collections/{id}/viewedareas?rule=` - `[{ userId, columns, rows, runs,
  started, updated, slice }]`, for the host of a session with `hostSeesViewed`. Everyone
  in it who's viewed any of its slide, from before they joined too, with one for
  each slice of a z-stack they've viewed. 403 for
  anyone else in it, or if it wasn't started that way - it can't be turned on
  later. Still there once it's ended, but not for anyone who's left

`rule` is what the viewer counted as viewed (`x8 for 250ms, 1024 cells`). Each has its own
record, and so does each slice.

### Preferences

A person's own viewer settings, so they follow them to any browser. Not
per collection, and not in any change set - nothing to put back.
Signed-in people only: a guest gets a 401, and the viewer keeps a guest's
in the tab instead.

- `GET /preferences/{key}` - `{ key, value, updated }`, yours. `value` is
  null when you've never set it, so the viewer uses its defaults
- `PUT /preferences/{key}` - body `{ value }`, any JSON up to 4096
  characters. Replaces what's there. A missing or null `value` is a 400 -
  use DELETE
- `DELETE /preferences/{key}` - back to the defaults. 204 whether or not
  there was one

Only keys the store knows (`Keys` in `Preferences/UserPreferences.cs`) -
anything else is a 404, so it can't be used to keep anything at all.
`shortcut-wheel` is the viewer's 8 wheel slots as ids
(`["shape:polygon", "panel:gallery", null, ...]`), `galleryView` is
`"cards"` or `"filmstrip"`, `messagesView` is `"compact"` or `"expanded"`,
`theme` is `"dark"`, `"light"` or `"system"`, and `smoothEdges` is `"off"` or
`"on"`. Whose it is always comes from the token, never the request.

## Sending a collection

A whole collection goes in a [message](../messaging/README.md) as a point in its history, not
a copy of its rows. The viewer does this first, then sends the message saying it's in the
store.

- `POST /collections/{id}/send` - `{ messageId, toUserId }` or `{ messageId, toSessionId }`.
  Anyone who can read the collection can send it. To a session, you have to be in it. Answers
  `{ id, name, slideId, upToEntry, annotations, cellCounts, bytes }`, 201. The same again is a
  200 with the same version, or a 409 if the collection's changed since, or the id was used for
  something else. 400 if there's nothing in it, 503 if saves held it up for 30
  seconds.
- `GET /sent/{id}` - `{ annotations, cellCounts }`, exactly as it was when it was sent. For
  whoever sent it, whoever it's to, or anyone in the session it's to for as long as they're in
  it. A 404 for anyone else. It gets them into nothing else in the collection.
- `POST /sent/{id}/add` - `{ collectionId }`. Copies it into a collection you can edit, as new
  rows of yours in groups of the same names, all of it or none, in one `add from message`
  change. The same people as above. Answers `{ annotations, cellCounts }`, how many. Sent again
  with the same `Change-Set-Id`, it answers with what the first one did. 400 if that collection's
  for another slide.

None of it's for guests. How it's worked out is in
[version-control.md](../docs/breakdown/version-control.md#sending-a-version), and
`annotation_store.sent_version_duration` times sending and adding.

## Where a change came from

Adding something sent in a [message](../messaging/README.md) is an import with a `source`:

```ts
interface ImportSource {
	messageId: string;
	fromUserId: string;
	fromName: string;
	kind: string; // annotations, group, cellCount or collection
	name: string; // what the sender called it
	collectionId: string | null; // what it was copied from
	slideId: string | null;
	rows?: { entity: "annotation" | "cellCount"; from: string; to: string }[];
}
```

That's for annotations, groups and counts, which are copied into the message. A whole
collection is sent as a version of it, and the store writes the same thing itself - see
[Sending a collection](#sending-a-collection).

Its change set's `what` is then `add from message`, and it counts as an `add` in the History
filter. The rows are new, with new ids and you as their author, and the original author is in
the source. It's what the viewer read from the message, since messages are another service's,
so all that's checked here is that it says who and what, each up to 300 characters, and that
`rows` are rows in this import. Anything else is a 400. You still have to be able to edit the
collection. See [docs/messaging.md](../docs/messaging.md#where-it-came-from).

## Schema

Everything is in one Postgres database. The tables in the `public` schema only
hold what's there now, and the `history` schema holds everything that happened.
Only this service reads or writes either - everyone else goes through the API.

Everything hangs off `Collections`, so removing a collection's row would remove
everything in it, history included (a cascading foreign key). The API never does
that - deleting a collection only sets `Deleted`, which hides it, so its owner can
bring it back.

Each line on the diagram is a foreign key, and says which column points at which:
`Annotations(GroupId) -> AnnotationGroups(Id)`.

Some things point outside the database, so they aren't foreign keys:

- **`SlideId`** is the tiler's id for a slide file.
- **`UserId`, `CreatedById`** and similar are Keycloak ids, from the token. Names
  are copied in when the row's written, so a list doesn't have to ask Keycloak.
  Someone who changes their name has every copy changed to the new one on their
  next request - see `KnownNames`. Guests are view only, so they're never
  in these.
- **`history.Entries.EntityId`** is the row it's about, which may be gone.

`Set by` says where a value comes from: `client` is in the request, `server` is
the store, and anything the store sets is ignored if a client sends it. See
[How the history works](../docs/breakdown/version-control.md) for the `history`
schema in full.

Written by `python scripts/db_docs.py` from the migrations and
[schema-notes.json](schema-notes.json), so change the notes there, not here. A test
fails if this falls behind the schema.

<!-- schema:start - written by scripts/db_docs.py, don't edit by hand -->

<!-- prettier-ignore-start -->

```mermaid
erDiagram

    AnnotationGroups {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        Name text "not null"
        Notes text "not null"
        Created timestamp_with_time_zone "not null"
    }

    Annotations {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        GroupId uuid FK "null"
        LineThickness integer "not null"
        Colour text "not null"
        CreatedById text "not null"
        CreatedByName text "not null"
        GeoJson text "not null"
        Label text "not null"
        LineStyle text "not null"
        Notes text "not null"
        Shape text "not null"
        SlideId text "not null"
        Created timestamp_with_time_zone "not null"
        SliceFrom integer "null"
        SliceTo integer "null"
    }

    CellCountGroups {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        Name text "not null"
        Notes text "not null"
        Created timestamp_with_time_zone "not null"
    }

    CellCounts {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        GroupId uuid FK "null"
        WithAnnotation boolean "not null"
        WithRoi boolean "not null"
        Count integer "not null"
        DotSize integer "not null"
        CreatedById text "not null"
        CreatedByName text "not null"
        Dots text "not null"
        Label text "not null"
        Notes text "not null"
        SlideId text "not null"
        Created timestamp_with_time_zone "not null"
        LocationX double_precision "null"
        LocationY double_precision "null"
        Slice integer "null"
        ColourCountsJson text "null"
        PlacedByCountsJson text "null"
    }

    CollectionInvites {
        Code text PK "not null"
        CollectionId uuid FK "not null"
        CreatedById text "not null"
        Role text "not null"
        Created timestamp_with_time_zone "not null"
        Expires timestamp_with_time_zone "not null"
        Stopped timestamp_with_time_zone "null"
    }

    CollectionMembers {
        CollectionId uuid PK, FK "not null"
        UserId text PK "not null"
        DisplayName text "not null"
        Role text "not null"
        Added timestamp_with_time_zone "not null"
    }

    Collections {
        CollectionId uuid PK "not null"
        HostSeesViewed boolean "not null"
        Shared boolean "not null"
        MaxEditors integer "not null"
        CollectionName text "not null"
        EditPolicy text "not null"
        Kind text "not null"
        SlideId text "not null"
        UserId text "not null"
        Created timestamp_with_time_zone "not null"
        Deleted timestamp_with_time_zone "null"
        Ended timestamp_with_time_zone "null"
    }

    "history.ChangeSets" {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        UserId text "not null"
        UserName text "not null"
        What text "not null"
        Created timestamp_with_time_zone "not null"
        Source jsonb "null"
        SourceRows jsonb "null"
        LastAdded timestamp_with_time_zone "null"
    }

    "history.Entries" {
        Id bigint PK "not null"
        ChangeSetId uuid FK "not null"
        Entity text "not null"
        Op text "not null"
        CollectionId uuid "not null"
        EntityId uuid "not null"
        After jsonb "null"
        Before jsonb "null"
    }

    "history.SentVersions" {
        Id uuid PK "not null"
        CollectionId uuid FK "not null"
        Bytes bigint "not null"
        UpToEntry bigint "not null"
        Annotations integer "not null"
        CellCounts integer "not null"
        FromName text "not null"
        FromUserId text "not null"
        Name text "not null"
        SlideId text "not null"
        Created timestamp_with_time_zone "not null"
        ToUserId text "null"
        ToSessionId uuid "null"
    }

    "history.Snapshots" {
        Id bigint PK "not null"
        CollectionId uuid FK "not null"
        UpToEntry bigint "not null"
        Rows jsonb "not null"
        Created timestamp_with_time_zone "not null"
    }

    ImageAdjustments {
        ImageAdjustmentId uuid PK "not null"
        CollectionId uuid FK "not null"
        AdjustmentName text "not null"
        Adjustments text "not null"
        SlideId text "not null"
        UserId text "not null"
        Created timestamp_with_time_zone "not null"
    }

    KnownNames {
        UserId text PK "not null"
        Name text "not null"
        Seen timestamp_with_time_zone "not null"
    }

    RegionsOfInterest {
        Id uuid PK "not null"
        CellCountId uuid FK "not null"
        GeoJson text "not null"
        Created timestamp_with_time_zone "not null"
    }

    SlideTags {
        Id uuid PK "not null"
        AddedById text "not null"
        AddedByName text "not null"
        SlideId text "not null"
        Tag text "not null"
        Added timestamp_with_time_zone "not null"
    }

    UserPreferences {
        UserId text PK "not null"
        Key text PK "not null"
        Value text "not null"
        Updated timestamp_with_time_zone "not null"
    }

    UserPresets {
        ImageAdjustmentId uuid PK "not null"
        AdjustmentName text "not null"
        Adjustments text "not null"
        UserId text "not null"
        Created timestamp_with_time_zone "not null"
        SlideId text "null"
    }

    ViewedAreas {
        UserId text PK "not null"
        SlideId text PK "not null"
        Rule text PK "not null"
        Slice integer PK "not null"
        Cells bytea "not null"
        Columns integer "not null"
        Rows integer "not null"
        Started timestamp_with_time_zone "not null"
        Updated timestamp_with_time_zone "not null"
    }

    AnnotationGroups |o--o{ Annotations : "Annotations(GroupId) -> AnnotationGroups(Id)"
    CellCountGroups |o--o{ CellCounts : "CellCounts(GroupId) -> CellCountGroups(Id)"
    CellCounts ||--o| RegionsOfInterest : "RegionsOfInterest(CellCountId) -> CellCounts(Id)"
    Collections ||--o{ AnnotationGroups : "AnnotationGroups(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ Annotations : "Annotations(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ CellCountGroups : "CellCountGroups(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ CellCounts : "CellCounts(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ CollectionInvites : "CollectionInvites(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ CollectionMembers : "CollectionMembers(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ "history.ChangeSets" : "history.ChangeSets(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ "history.SentVersions" : "history.SentVersions(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ "history.Snapshots" : "history.Snapshots(CollectionId) -> Collections(CollectionId)"
    Collections ||--o{ ImageAdjustments : "ImageAdjustments(CollectionId) -> Collections(CollectionId)"
    "history.ChangeSets" ||--o{ "history.Entries" : "history.Entries(ChangeSetId) -> history.ChangeSets(Id)"
```

### Reading the diagram and tables

The diagram puts underscores in a type with spaces, since it can't draw them otherwise.

| Type | What it is |
|---|---|
| `uuid` | A 128-bit random id, like `33afa424-ed8b-4489-ab20-ee917f31880c`. Used for most ids, since the viewer can make one itself before saving |
| `bigint` | A 64-bit whole number. Used where ids count up, so their order means something |
| `integer` | A 32-bit whole number |
| `double precision` | A 64-bit decimal number |
| `boolean` | True or false |
| `bytea` | Raw bytes |
| `text` | A string of any length. Can also hold JSON that's only stored and handed back |
| `jsonb` | JSON that Postgres has parsed and checked, so the database can read inside it |
| `timestamp with time zone` | A moment in time, kept in UTC. Postgres also calls it `timestamptz` |

| Term | What it means |
|---|---|
| PK | Primary key - what identifies a row. Two together means the pair is what's unique |
| FK | Foreign key - a column pointing at another table's row. The database won't let it point at one that isn't there |
| PK, FK | Both - part of what identifies the row, and pointing at another table |
| not null / null | Whether a column has to have a value, or can be empty |
| Index | A lookup kept by the database, so finding rows by that column doesn't read the whole table |
| Unique index | An index that also refuses two rows with the same value |
| Set by | Where a value comes from: `client` is in the request, `server` is the service itself, `host` or `owner` is that person choosing it through the API |

| Line end | How many rows of the table it's next to |
|---|---|
| Two bars | Exactly one |
| A bar and a circle | Zero or one |
| A circle and three prongs | Zero or more |

### Collections

A workspace for one slide, and what everything else hangs off. `Kind` says which sort: `Personal` is one person's own for that slide, made the first time they open it, and `Session` is one people work in together. Deleting one only sets `Deleted`, since it holds everything in it, and its owner can bring it back.

**To make one:** `POST /collections/ensure` with `slideId` gets your personal one, making it if needed. `POST /sessions` with `slideId` starts a session, and can take its name, `maxEditors`, `editPolicy` and `hostSeesViewed`.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `CollectionId` | uuid | PK | server | The id everything in it points at |
| `HostSeesViewed` | boolean |  | host | Sessions only. On, the host can see what everyone in it has viewed. Fixed when it starts |
| `Shared` | boolean |  | owner | Personal only. On, anyone signed in can look at it, read only |
| `MaxEditors` | integer |  | host | Sessions only. How many editors an edit link lets in before anyone else joins view only |
| `CollectionName` | text |  | client or server | What it's called in the Collections panel. Sent when a session starts, otherwise made from your name. Can be renamed |
| `EditPolicy` | text |  | host | `LastWriteWins` or `FirstComeWins` - what happens when two people change the same thing. A personal one stays `LastWriteWins` |
| `Kind` | text |  | server | `Personal`, `Session`, or `Library` for the one hidden collection slide tags' history hangs off |
| `SlideId` | text |  | client | The tiler's id for the slide. Not a foreign key - slides are files, not rows |
| `UserId` | text |  | server | The owner's Keycloak id, from their token. For a session, the host. They're in `CollectionMembers` as well |
| `Created` | timestamp with time zone |  | server |  |
| `Deleted` | timestamp with time zone, null |  | server | Set when it's deleted, so it's hidden. Never sent or taken over JSON |
| `Ended` | timestamp with time zone, null |  | host | Sessions only. Once set it's read only for everyone and its links stop working |

- Unique index on `SlideId, UserId` where `"Kind" = 'Personal' AND "Deleted" IS NULL`

### CollectionMembers

Who's in a collection and as what. One row per person per collection, and what every access check reads.

**To make one:** Accepting an invite with `POST /invites/{code}/accept` adds you. The owner gets a row when the collection's made.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `CollectionId` | uuid | PK, FK | server | Half of the key |
| `UserId` | text | PK | server | Their Keycloak id. The other half of the key |
| `DisplayName` | text |  | server | Their name, from their token, so the panel can list people without asking Keycloak. Kept up to date - see `KnownNames` |
| `Role` | text |  | server, host can change | `Viewer`, `Editor` or `Owner` |
| `Added` | timestamp with time zone |  | server |  |

- Index on `UserId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### CollectionInvites

A link or code that lets someone into a collection, as a set role, until it runs out or is stopped.

**To make one:** `POST /collections/{id}/invites` with the `role` and how many hours it lasts. The store makes the code.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Code` | text | PK | server | What's in the link, and the key |
| `CollectionId` | uuid | FK | server | From the URL |
| `CreatedById` | text |  | server | Who made it, from their token |
| `Role` | text |  | client | What joining with it makes you. An edit link past `MaxEditors` lets you in view only |
| `Created` | timestamp with time zone |  | server |  |
| `Expires` | timestamp with time zone |  | server | Now plus the hours asked for, up to a week |
| `Stopped` | timestamp with time zone, null |  | server | Set when it's stopped early, so it stops working |

- Index on `CollectionId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### AnnotationGroups

A named set of annotations in one collection. One level only, and an annotation is in at most one. Deleting a group leaves what's in it, just ungrouped.

**To make one:** `POST /annotationgroups` with `collectionId` and `name`, and optionally the annotation `ids` to put in it. Editors only.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | server |  |
| `CollectionId` | uuid | FK | client | Which collection it's in |
| `Name` | text |  | client | Up to 64 characters |
| `Notes` | text |  | client | Up to 10,000 characters |
| `Created` | timestamp with time zone |  | server |  |

- Index on `CollectionId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### Annotations

One shape someone drew on a slide. The shape itself is fixed once saved - only the label, notes, colour, group and slices can change. Going back through history only ever touches those.

**To make one:** `POST /annotations` with `collectionId`, `label`, `colour`, `shape`, `lineStyle`, `lineThickness` and `geoJson`. Editors only. `notes` and `groupId` are optional, and the group has to be in the same collection. `sliceFrom` and `sliceTo` are optional, but go together. `id` is optional too - the viewer sends its own, so it can draw the shape before the save comes back.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client or server | Made by the store if it's left out |
| `CollectionId` | uuid | FK | client | Which collection it's in |
| `GroupId` | uuid, null | FK | client | The group it's in, if any. Can change. Goes to null if the group's deleted |
| `LineThickness` | integer |  | client | In pixels |
| `Colour` | text |  | client | Hex. Can change |
| `CreatedById` | text |  | server | Who drew it, from their token |
| `CreatedByName` | text |  | server | Their name, from their token. Kept up to date - see `KnownNames` |
| `GeoJson` | text |  | client | The drawn feature, in slide pixels, coordinates rounded to a tenth on save. Fixed once saved |
| `Label` | text |  | client | Can change. Merged live with Yjs while it's being edited |
| `LineStyle` | text |  | client | `solid` or `dashed` |
| `Notes` | text |  | client | Can change. Merged live with Yjs while it's being edited |
| `Shape` | text |  | client | `line`, `freehand`, `polygon`, `arrow`, `rectangle` or `circle`. The viewer can't show anything else, and the store doesn't check |
| `SlideId` | text |  | server | Copied from the collection, never taken from the client |
| `Created` | timestamp with time zone |  | server |  |
| `SliceFrom` | integer, null |  | client | The first slice of a volume it's on, from 0. Null with `SliceTo` means every slice, as every 2D one is. Changed through `PUT /annotations/{id}/slices` |
| `SliceTo` | integer, null |  | client | The last slice it's on, so a marker on one slice has both the same. Not checked against how many slices the slide has. Changed with `SliceFrom` |

- Index on `CollectionId`
- Index on `GroupId`
- Index on `SlideId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it
- `GroupId` points at `AnnotationGroups.Id`. Goes to null if that's deleted

### CellCountGroups

A named set of cell counts in one collection, the same as `AnnotationGroups` is for annotations. One level, and a count is in at most one.

**To make one:** `POST /cellcountgroups` with `collectionId`, `name` and optionally `cellCountIds`. An import can make them too, matched by name.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | server |  |
| `CollectionId` | uuid | FK | client | The collection it's in |
| `Name` | text |  | client | Up to 64 characters |
| `Notes` | text |  | client | Up to 10,000 characters |
| `Created` | timestamp with time zone |  | server |  |

- Index on `CollectionId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### SlideTags

A tag on a slide, for the gallery's Filter sheet - one row per tag per slide. Not in any collection: everyone signed in sees and changes all of them. Their history hangs off the one `Library` collection, since change sets need a collection. See docs/slide-tags.md.

**To make one:** `POST /slidetags/add` with `slideIds` and `tags`. Renaming changes `Tag` on each row, and taking a tag off or deleting it removes rows.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | server |  |
| `AddedById` | text |  | server | Keycloak `sub` of who added it |
| `AddedByName` | text |  | server | Their name then |
| `SlideId` | text |  | client | The tiler's id for the slide, up to 200 characters. Not checked against the tiler |
| `Tag` | text |  | client | Up to 64 characters, spaces squashed. Spelt the way it was first typed, whatever case it's added in |
| `Added` | timestamp with time zone |  | server |  |

- Index on `Tag`
- Unique index on `SlideId, Tag`

### CellCounts

A manual count of cells, such as mitotic figures: every dot placed, and the tally. The dots can run to tens of megabytes, so the Saved list gets `ColourCountsJson` and `PlacedByCountsJson` instead, and only `GET /cellcounts/{id}` sends the dots.

**To make one:** `POST /cellcounts` with `collectionId`, `label`, `dots` and `count`, and `regionOfInterest` if it was counted in a box. Editors only. Up to 80MB, about a million dots.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client or server | Made by the store if it's left out |
| `CollectionId` | uuid | FK | client | Which collection it's in |
| `GroupId` | uuid, null | FK | client | The group it's in, if any. Set with `PUT /cellcounts/group`, not by saving the count. Deleting the group empties this |
| `WithAnnotation` | boolean |  | client | Whether clicks placed dots, or only counted |
| `WithRoi` | boolean |  | client | Whether it was counted inside a region of interest |
| `Count` | integer |  | client | The tally. Can be more than the dots, since a click with `WithAnnotation` off counts without placing one |
| `DotSize` | integer |  | client | Marker size on the map |
| `CreatedById` | text |  | server | Who saved it, the host for a shared count |
| `CreatedByName` | text |  | server | Their name, from their token. Kept up to date - see `KnownNames` |
| `Dots` | text |  | client | JSON array of `{x, y, colour}`, in slide pixels, with `placedBy` on a shared count. Fixed once saved |
| `Label` | text |  | client | Can change |
| `Notes` | text |  | client | Can change |
| `SlideId` | text |  | server | Copied from the collection |
| `Created` | timestamp with time zone |  | server |  |
| `LocationX` | double precision, null |  | client | Where it was counted, for going back there. Null for a count with no location |
| `LocationY` | double precision, null |  | client | See `LocationX` |
| `Slice` | integer, null |  | client | The slice of a volume it was counted on, from 0. Null on a flat slide and on counts from before volumes. Fixed once saved |
| `ColourCountsJson` | text, null |  | server | How many dots of each colour, worked out from `Dots`. Null on rows older than this column until they're first listed. Not a change anyone made, so not in the history |
| `PlacedByCountsJson` | text, null |  | server | How many dots each person placed, the same way as `ColourCountsJson` |

- Index on `CollectionId`
- Index on `GroupId`
- Index on `SlideId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it
- `GroupId` points at `CellCountGroups.Id`. Goes to null if that's deleted

### RegionsOfInterest

The box a cell count was taken inside. At most one per count, and it's fixed once saved. It goes when its count goes, and comes back with it.

**To make one:** Sent inside the cell count, as `regionOfInterest` with `geoJson`. There's no endpoint of its own.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client or server |  |
| `CellCountId` | uuid | FK | server | Its count. The unique index is what makes it one to one |
| `GeoJson` | text |  | client | The box, rounded the same way as an annotation's |
| `Created` | timestamp with time zone |  | server | The same as its count's |

- Unique index on `CellCountId`
- `CellCountId` points at `CellCounts.Id`. Deleted with it

### ImageAdjustments

A preset of brightness, contrast, gamma and colour shared with a session, for anyone in it to apply. A copy, so whoever shared it can change their own (`UserPresets`) without changing it. Putting a whole collection back leaves them alone.

**To make one:** `POST /imageadjustments` with `collectionId`, `adjustmentName` and `adjustments`. Sessions only, and editors only. `PUT /imageadjustments/{id}` changes its `adjustmentName` and `adjustments`, `DELETE /imageadjustments/{id}` removes it (editors too), and `GET /imageadjustments?collectionId=` lists a collection's, for anyone in it, guests too.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `ImageAdjustmentId` | uuid | PK | client or server | Made by the store if it's left out |
| `CollectionId` | uuid | FK | client | Which collection it's in |
| `AdjustmentName` | text |  | client | What it's called in the list |
| `Adjustments` | text |  | client | The settings, as JSON text |
| `SlideId` | text |  | server | Copied from the collection |
| `UserId` | text |  | server | Who saved it, from their token |
| `Created` | timestamp with time zone |  | server |  |

- Index on `CollectionId`
- Index on `SlideId`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### KnownNames

The name each person was last seen under, from their token. When someone turns up under a new one - they changed it in Keycloak - every `CreatedByName`, `DisplayName` and `UserName` with their id is changed to it, straight in the database so it isn't a change in the history, and a shape put back from the history gets it too. See `Auth/NameCatchUp.cs`.

**To make one:** Any request, the first time someone's seen or the first time under a new name.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `UserId` | text | PK | server | Their Keycloak id, from their token |
| `Name` | text |  | server | The name they were last seen under |
| `Seen` | timestamp with time zone |  | server | When that name was first seen |

### UserPreferences

One of a person's own viewer settings, like the shortcut wheel's slots, so it follows them to any browser. Not in any collection, so it has no history, and only its owner can read it. Guests don't have any.

**To make one:** `PUT /preferences/{key}` with `{ value }`, for yourself. `DELETE /preferences/{key}` takes it away, back to the viewer's defaults.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `UserId` | text | PK | server | Whose it is, from their token - never sent by the client |
| `Key` | text | PK | client | Which setting, from the URL. Only ones the store knows - `shortcut-wheel` for now |
| `Value` | text |  | client | The setting as JSON, up to 4096 characters. What's in it is the viewer's business |
| `Updated` | timestamp with time zone |  | server | When it was last saved |

### UserPresets

One of a person's own adjustment presets, there on every slide, or on one image for everyone if it has a `SlideId`. Only they can change it, and only they can read it if it isn't on an image. Not in any collection and has no history. Before the `UserPresets` migration these were in `ImageAdjustments`, in the person's collection for one slide.

**To make one:** `POST /userpresets` with `adjustmentName` and `adjustments`, for yourself. `PUT /userpresets/{id}` changes them, `DELETE /userpresets/{id}` removes it, `GET /userpresets` lists yours, and `GET /slidepresets?slideId=` lists everyone's on an image. Guests don't have any.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `ImageAdjustmentId` | uuid | PK | client or server | Made by the store if it's left out |
| `AdjustmentName` | text |  | client | What it's called in the list, up to 200 characters |
| `Adjustments` | text |  | client | The settings, a JSON object as text, up to 4096 characters |
| `UserId` | text |  | server | Whose it is, from their token - never sent by the client |
| `Created` | timestamp with time zone |  | server |  |
| `SlideId` | text, null |  | client | The image it's saved to, for anyone who opens it. Null for one that's just theirs |

- Index on `SlideId`
- Index on `UserId`

### ViewedAreas

Which parts of a slide one person has viewed, for the shroud on the viewer's overview, a row for each slice of a z-stack. The slide is a grid of cells, row by row from the top. Not in any collection and has no history, as it only ever grows and changes every few seconds. Only its owner can read it, and guests don't have any. See `docs/viewed-areas.md`.

**To make one:** `POST /viewedareas` with the cells newly viewed, for yourself. It adds to the row, or makes it. Nothing takes cells away.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `UserId` | text | PK | server | Whose it is, from their token - never sent by the client |
| `SlideId` | text | PK | client | The tiler's id for the slide. Not a foreign key - slides are files, not rows |
| `Rule` | text | PK | client | What the viewer counted as viewed, such as `x8 for 250ms, 1024 cells`. Each rule has a row of its own, since they can't be compared |
| `Slice` | integer | PK | client | Which slice of a z-stack, from 0. A flat slide only has 0 |
| `Cells` | bytea |  | server | A bit per cell, 1 once it's been viewed, lowest bit of each byte first. Sent and read as runs of cells, not bits |
| `Columns` | integer |  | client | Cells across the slide. Fixed once the row's made |
| `Rows` | integer |  | client | Cells down the slide. Fixed once the row's made |
| `Started` | timestamp with time zone |  | server | When the first of it was saved |
| `Updated` | timestamp with time zone |  | server | When it was last added to |

### history.ChangeSets

One change someone made, like a commit - a single save, or a 21,000 row delete sent in batches under one id. Nothing can change a versioned row outside one.

**To make one:** Made by any write. Send a `Change-Set-Id` header to choose the id, so several requests count as one change. Left out, the write gets its own. An id already used by someone else or in another collection is a 400.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client or server | From the `Change-Set-Id` header, or made by the store |
| `CollectionId` | uuid | FK | server | The collection it changed |
| `UserId` | text |  | server | Who made it, from their token |
| `UserName` | text |  | server | Their name, from their token. Kept up to date - see `KnownNames` |
| `What` | text |  | server | What the first request in it did, such as `delete annotations` or `restore collection` |
| `Created` | timestamp with time zone |  | server |  |
| `Source` | jsonb, null |  | client | Where it came from, when it's something sent in a message: who sent it, the message, the collection and how many of each it added. `What` is then `add from message` |
| `SourceRows` | jsonb, null |  | client | Which row each new one was copied from. Apart from `Source` since it's two ids a row, and the History list reads `Source` for every line |
| `LastAdded` | timestamp with time zone, null |  | server | When it was last added to, as a form saves into one change set for as long as it's open. Null if it was all one request |

- Index on `CollectionId, Created`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### history.Entries

What one change did to one row, and the only place anything that was there is kept. A delete keeps the whole row in `Before`. An update keeps only the columns it changed, before and after. A create keeps nothing, since the live row has it, or a later delete's `Before` will. Column names are as they are in the table, so `Before` is the same as Postgres' `to_jsonb` of the row.

**To make one:** Never by hand. `HistoryLog` writes them with every save, in the same transaction, from what EF is about to change. Bulk changes go through `AnnotationBulk`, which writes its own with one `COPY`.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | bigint | PK | server | Identity, so it's the order they were written in. Handed out before a save commits, so a higher one can be visible before a lower one |
| `ChangeSetId` | uuid | FK | server | The change it's part of |
| `Entity` | text |  | server | `annotation`, `group`, `cellCountGroup`, `cellCount`, `regionOfInterest`, `imageAdjustment`, `collection`, `member` or `invite` |
| `Op` | text |  | server | `Create`, `Update` or `Delete` |
| `CollectionId` | uuid |  | server | Copied from the change set, for reading one row's history. Not a foreign key of its own |
| `EntityId` | uuid |  | server | The row it's about. Not a foreign key, since that row may be gone. A member's or link's is a hash, never a link's code |
| `After` | jsonb, null |  | server | An update: the same columns, as they became. A group's delete in a merge: `{ "MergedInto": id }`. Someone joining or a link made: what they are |
| `Before` | jsonb, null |  | server | A delete: the whole row, or just who it was for someone leaving. An update: the columns it changed, as they were |

- Index on `ChangeSetId`
- Index on `EntityId`
- Index on `CollectionId, Entity, EntityId`
- `ChangeSetId` points at `history.ChangeSets.Id`. Deleted with it

### history.Snapshots

What can change in a whole collection at one moment, so putting it back doesn't have to undo everything since. Shapes and dots are left out, since they never change: for 20,000 annotations it's 820KB against 25MB of whole rows. Only a shortcut - going back works without one.

**To make one:** Never by hand. `SnapshotService` checks every 30 seconds for collections with 5,000 entries since their last one.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | bigint | PK | server |  |
| `CollectionId` | uuid | FK | server | The collection it's of |
| `UpToEntry` | bigint |  | server | The last entry that's in it. Not a foreign key |
| `Rows` | jsonb |  | server | Kind of row to row id to column to value |
| `Created` | timestamp with time zone |  | server |  |

- Index on `CollectionId, UpToEntry`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

### history.SentVersions

A whole collection sent in a message: a point in its history and who may open it, not a copy. It opens as it was then whatever's done to the collection after, deleting it included, and nothing's folded into an entry at or before it. Who it's to can open this and nothing else in the collection.

**To make one:** `POST /collections/{id}/send`, just before the message itself.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client | The message's id, so sending again after a dropped connection is the same one |
| `CollectionId` | uuid | FK | client | The collection it's a version of |
| `Bytes` | bigint |  | server | About how much there is to open, for the card |
| `UpToEntry` | bigint |  | server | The last entry that's in it. 0 for a collection with nothing in its history. Not a foreign key |
| `Annotations` | integer |  | server | How many are in it |
| `CellCounts` | integer |  | server | How many are in it |
| `FromName` | text |  | server | Their name, from their token. Kept up to date - see `KnownNames` |
| `FromUserId` | text |  | server | Who sent it, from their token |
| `Name` | text |  | server | What the collection was called then |
| `SlideId` | text |  | server | Which slide it's for |
| `Created` | timestamp with time zone |  | server |  |
| `ToUserId` | text, null |  | client | Who it's to. Null if it's to a session |
| `ToSessionId` | uuid, null |  | client | The session it's to, for whoever's in it at the time. Null if it's to one person. Not a foreign key |

- Index on `CollectionId, UpToEntry`
- `CollectionId` points at `Collections.CollectionId`. Deleted with it

<!-- prettier-ignore-end -->

<!-- schema:end -->
