# realtime-hub breakdown

The realtime hub is a small .NET service that lets several people look at
and annotate the same slide at the same time. It doesn't store anything
permanently. Its job is to pass live changes between everyone viewing a
slide, and to remember just enough so someone who joins late can catch up.

.NET 10 · ASP.NET Core SignalR · Yjs (CRDT) · in memory · port 5180

The contract (every method, event and message shape) is in
[realtime-hub/README.md](../../realtime-hub/README.md). This page explains
how it all fits together.

## Contents

1. [Where it sits](#1-where-it-sits)
2. [Files](#2-files)
3. [One room per session](#3-one-room-per-session)
4. [Seven kinds of traffic](#4-seven-kinds-of-traffic)
5. [Joining a session](#5-joining-a-session)
6. [Drawing an annotation](#6-drawing-an-annotation)
7. [Two people typing in the same box](#7-two-people-typing-in-the-same-box)
8. [Comparison count](#8-comparison-count)
9. [Shared count](#9-shared-count)
10. [Viewer side](#10-viewer-side)
11. [Limits and validation](#11-limits-and-validation)
12. [Known gaps](#12-known-gaps)
13. [Glossary](#13-glossary)

## 1. Where it sits

The viewer (React + OpenLayers) talks to these for a session. Keycloak and
messaging are in [the overview](../overview.md#1-the-pieces):

- **tiler** - serves image tiles. Stateless, cached, nothing to do with
  realtime.
- **annotation-store** - the REST API backed by Postgres. The source of
  truth: every annotation and cell count is saved here.
- **realtime-hub** - holds an open WebSocket to every viewer and relays live
  changes. If it goes down the viewer still works, you just stop seeing
  other people live.

```mermaid
flowchart LR
  A["Viewer A"]
  B["Viewer B"]
  H["realtime-hub<br/>SignalR, in memory"]
  S[("annotation-store<br/>REST + Postgres")]
  T["tiler<br/>image tiles"]
  A <-- "WebSocket /hubs/slides" --> H
  B <-- "WebSocket /hubs/slides" --> H
  A -- "save (HTTP)" --> S
  B -- "save (HTTP)" --> S
  T -. "tiles" .-> A
  T -. "tiles" .-> B
```

Arrows show which way the data goes.

The hub never saves anything to annotation-store. It only asks it who's in
a session and whether an invite is open (for guests). Each viewer saves its
own changes over HTTP as normal, and also tells the hub so everyone else
sees the change straight away. That keeps the hub simple, and it doesn't
break when annotation-store's data model changes.

## 2. Files

| File                                                                                                                                                                                      | What it does                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Program.cs](../../realtime-hub/Program.cs)                                                                                                                                               | Startup. Registers SignalR at `/hubs/slides`, raises the max message size to 1MB, allows any origin (CORS) for when it's called directly rather than through the viewer's proxy, wires up OpenTelemetry, and adds five read-only HTTP endpoints for debugging. |
| [Slides/SlideHub.cs](../../realtime-hub/Slides/SlideHub.cs), [SlideHub.SharedCount.cs](../../realtime-hub/Slides/SlideHub.SharedCount.cs)                                                 | The hub. Every method a browser can call lives here (`JoinSession`, `UpdateViewport`, `OpenDoc` ...). Validates input, updates the room state, then broadcasts to the right group.                                                                             |
| [Slides/SlideRooms.cs](../../realtime-hub/Slides/SlideRooms.cs), [SharedCounts.cs](../../realtime-hub/Slides/SharedCounts.cs)                                                             | The in-memory state: which connections are in which slide, their viewports and sketches, the op counter, the shared text docs, the comparison count and the shared count. Everything goes through one lock, so it's thread safe.                               |
| [Slides/Messages.cs](../../realtime-hub/Slides/Messages.cs)                                                                                                                               | The wire format. A C# record for every message shape, plus a JSON setting so enums go over the wire as `"create"` rather than `0`.                                                                                                                             |
| [Auth/GuestTokens.cs](../../realtime-hub/Auth/GuestTokens.cs), [GuestEndpoints.cs](../../realtime-hub/Auth/GuestEndpoints.cs), [GuestInvites.cs](../../realtime-hub/Auth/GuestInvites.cs) | Guests from an invite link. Mints and checks guest tokens, `POST /guests` and its rate limit, and asking annotation-store about an invite.                                                                                                                     |
| [Slides/GuestName.cs](../../realtime-hub/Slides/GuestName.cs)                                                                                                                             | Tidies and checks the name a guest types, with the same rules as the viewer.                                                                                                                                                                                   |
| [Slides/RoomChecks.cs](../../realtime-hub/Slides/RoomChecks.cs), [CallLimit.cs](../../realtime-hub/Slides/CallLimit.cs)                                                                   | Asks the store every minute whether everyone in a room should still be there, and limits how often one connection can call.                                                                                                                                    |
| [Tests/SlideHubTests.cs](../../realtime-hub/Tests/SlideHubTests.cs), [GuestTests.cs](../../realtime-hub/Tests/GuestTests.cs)                                                              | Integration tests. They boot the real app in memory and connect real SignalR clients to it. Guest tokens are minted and checked by the real code.                                                                                                              |

On the viewer side the matching code is
[RealtimeContext.tsx](../../image-viewer/src/context/RealtimeContext.tsx)
(the connection) and
[components/realtime/](../../image-viewer/src/components/realtime) (message
types, sketches and shared text fields).

## 3. One room per session

A **room** is one session - a collection people work in together, started
by a host and joined through invite links (see
[thought-process.md](../thought-process.md#collections)). The room's id is
the session's collection id. Working alone, the viewer doesn't connect at
all. A room is made when the first person joins and thrown away when the
last person leaves.
Nothing survives a restart, which is fine because clients reconnect and
rejoin on their own.

Inside the hub a room is:

```
Room
 ├─ Participants   connectionId → Participant (name, colour, viewport, sketch)
 ├─ Docs           docId → SharedDoc (list of Yjs updates, list of editors)
 ├─ Seq            counter, goes up by 1 for every annotation op
 ├─ Comparison     the comparison count running in this room, if any
 └─ SharedCount    the shared count running in this room, if any
```

Rules that fall out of this:

- **A participant is a connection, not a user.** The same person in two
  tabs shows up twice. A connection can only be in one room at a time -
  joining another moves it.
- **Each participant gets a colour** from a fixed palette of 10. The hub
  picks the first one nobody in the room has, and wraps round past 10
  people.
- **SignalR groups do the broadcasting.** Each room is a group called
  `room:{roomId}`, and each open text doc is its own smaller group
  `doc:{roomId}:{docId}`, so typing in one annotation's notes only goes to
  the people who have that annotation open.
- **Nothing is echoed back.** Every broadcast uses `OthersInGroup`, so the
  sender never gets its own message. The exceptions are
  `ComparisonChanged` and `SharedCountChanged` (see sections
  [8](#8-comparison-count) and [9](#9-shared-count)).

## 4. Seven kinds of traffic

Not all live data is the same. Some of it is throwaway (where your screen is
looking), some of it is an actual change to saved data. Each kind is handled
differently on purpose.

| Kind              | Example                                              | Hub method                                                                     | Kept on hub?                   | Conflicts                                   |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------------- |
| **Presence**      | "Alice Moore joined"                                 | `JoinSession`, `LeaveSession`                                                  | Yes, while connected           | None needed                                 |
| **Viewport**      | The box on the map showing where someone is looking  | `UpdateViewport`                                                               | Latest only                    | Latest wins. Max 10 a second                |
| **Sketch**        | A shape someone is part way through drawing          | `UpdateSketch`                                                                 | Latest only, cleared on finish | Latest wins. Never saved                    |
| **Annotation op** | Create, update or delete an annotation or cell count | `SendAnnotationOp`                                                             | No, just stamped with a number | Last write wins, ordered by `seq`           |
| **Shared doc**    | Two people typing in the same label or notes box     | `OpenDoc`, `SendDocUpdate`, `CloseDoc`                                         | Yes, while anyone has it open  | Merged character by character with Yjs      |
| **Comparison**    | Everyone counting the same region, then comparing    | `StartComparison`, `JoinComparison`, `SubmitComparison`, `LeaveComparison`     | Yes, until everyone's left it  | Hub owns the state, one at a time per room  |
| **Shared count**  | Everyone adding to one count at once                 | `StartSharedCount`, `AddSharedDot`, `RemoveSharedDot`, `FinishSharedCount` ... | Yes, until it's finished       | Each dot has one owner, so nothing to merge |

Why two conflict strategies? Two people dragging the same polygon at the
same moment is rare, so last write wins is enough for shapes and colours.
Free text is where people really do collide - if two people type into the
notes box, last write wins would silently throw one person's words away. So
text uses a CRDT (Yjs), which merges both. Comparing the two is planned for
the evaluation (see [libraries.md](../libraries.md)).

Events the hub sends to browsers:

| Event                                 | Sent when                                                             |
| ------------------------------------- | --------------------------------------------------------------------- |
| `UserJoined`                          | Someone joins your session's room                                     |
| `UserLeft`                            | Someone leaves, switches session or drops                             |
| `ViewportUpdated`                     | Someone else pans, zooms or rotates                                   |
| `SketchUpdated`                       | Someone else draws, or finishes (`sketch: null`)                      |
| `AnnotationOp`                        | Someone else creates, changes or deletes an annotation or cell count  |
| `DocUpdated`                          | Another editor types in a text doc you have open                      |
| `DocEditorsChanged`                   | Someone opens or closes a doc you have open (the "also editing" list) |
| `ComparisonChanged`                   | Anything about the room's comparison count changes                    |
| `SharedCountChanged`                  | Someone starts, joins or leaves the shared count, or it ends          |
| `SharedDotAdded` / `SharedDotRemoved` | Someone else adds or takes back a shared count dot                    |

## 5. Joining a session

```mermaid
sequenceDiagram
  participant B as Viewer B (new)
  participant H as realtime-hub
  participant A as Viewer A (already there)
  participant S as annotation-store
  B->>H: connect WebSocket /hubs/slides
  B->>H: JoinSession(roomId) - who B is comes from their token
  H->>S: GET /collections/{roomId}/membership (B's token)
  Note over H: in it and still going?<br/>leave any old room first<br/>create room if needed<br/>pick a free colour
  H-->>A: UserJoined(B)
  H-->>B: JoinResult { me, others, seq }
  Note over B: others has A's current viewport<br/>and sketch, so B sees them straight away
  B->>H: UpdateViewport(B's view)
  H-->>A: ViewportUpdated
```

1. The viewer opens a SignalR connection to `/hubs/slides`. SignalR uses
   WebSockets and falls back to other transports if it has to.
2. It calls `JoinSession` with the session's collection id. The connection
   already carries the user's Keycloak token (as `?access_token=`), and the
   hub takes their id and name from it rather than from anything the browser
   says. It asks annotation-store, with that same token, whether they're in
   the session and it's still going - annotation-store owns who's in what,
   so the hub keeps no list of its own (`Slides/SessionAccess.cs`).
3. The hub adds the connection to the room and the SignalR group, tells
   everyone else `UserJoined`, and returns a `JoinResult`: you, everyone
   already there (with their last viewport and sketch), and the room's
   current `seq`.
4. When the connection closes (tab closed, Wi-Fi drops), SignalR calls
   `OnDisconnectedAsync`. The hub removes the participant, closes any text
   docs they had open, and tells the room `UserLeft`.
5. Every minute while they're there, the hub asks the store about them again
   (`Slides/RoomChecks.cs`). Someone taken out of the session, or whose account's
   been turned off, has their connection closed. Before, it was left to their own
   viewer to leave, and one that didn't kept hearing everything until it closed.

### Guests

Someone without an account can join from the session's invite link (the
contract is [guests.md](../guests.md)). Their viewer swaps the invite code
for a guest token with `POST /guests`, which asks annotation-store whether
the invite is still open. The token is just a random guest id and the
session id, signed by the hub, and lasts until the invite runs out or 4
hours, whichever is sooner. At most 60 a minute from one address.

They connect to `/hubs/slides` with that token and call
`JoinAsGuest(roomId, name)` instead of `JoinSession`. The hub only lets
them into the session in the token, checks the name again (the viewer
already has), and always joins them as view only, with `guest: true` on
their participant so the host's list doesn't offer to change their role.

The name they type is never saved. It isn't in the token, annotation-store
never sees it, and it only lives in the room's memory while they're
connected. Logs only have the guest id, since logs go to Grafana and stay
there. A test runs a guest through joining and the usual calls and checks
their name isn't in anything logged.

## 6. Drawing an annotation

```mermaid
sequenceDiagram
  participant A as Viewer A (drawing)
  participant H as realtime-hub
  participant B as Viewer B
  participant S as annotation-store
  loop while the mouse moves (max 10/sec)
    A->>H: UpdateSketch({ tool: "annotation", data })
    H-->>B: SketchUpdated (B sees the line grow)
  end
  A->>H: UpdateSketch(null)
  H-->>B: SketchUpdated(null)
  A->>H: SendAnnotationOp({ kind: create, id, data })
  A->>S: POST /annotations
  Note over H: stamp with seq + serverTime
  H-->>B: AnnotationOp(stamped)
  H-->>A: returns stamped op
  Note over B: applyOp adds it to B's list
```

**Sketches** are the in-progress line. Before sending, the viewer simplifies
the geometry to half a screen pixel - a long freehand stroke can have
thousands of points nobody could tell apart. The hub keeps only the latest
sketch per person, so a late joiner sees a half-drawn shape too. Finishing
sends `null` straight away (skipping the throttle) so the sketch and the
saved shape are never on screen together. On a z-stack the viewer only draws
someone's sketch on the slice their viewport says they're on, or for a
presented count, the slice in its own data. The hub never looks at that.

It does check a sketch or viewport is one that can be drawn
([SketchChecks.cs](../../realtime-hub/Slides/SketchChecks.cs)), since it goes to
everyone else's map, and to late joiners after that. The viewer reads what
arrives the same careful way
([readPeople.ts](../../image-viewer/src/components/realtime/readPeople.ts)), so
bad data leaves one shape out rather than the whole page. View only can send the
ruler, and no other sketch.

**Ops** are the real change. The hub checks the op has an id (and data,
unless it's a delete), then stamps it:

```
StampedOp { seq: 42, serverTime, connectionId, userId, op: { kind, entity, id, data } }
```

`entity` is `annotation`, `cellCount`, `annotationGroup` (a group made,
renamed, merged or deleted) or `collection` (a nudge that the session
changed, its shared presets did, it was put back, or that whoever sent it missed telling people something). A bulk change from the viewer's Groups tab is one op
per annotation.

`seq` goes up by one for every op in the room. It lets a client spot a gap
(a missed op) and put two edits to the same thing in order. `data` is passed
through without being read, so the hub doesn't care what an annotation looks
like inside. On the receiving side `applyOp` in
[realtime.ts](../../image-viewer/src/components/realtime/realtime.ts) adds,
merges or removes the item, and ignores a create for an id it already has.

The op usually goes before the save, so having one doesn't mean it's stored. If
the save's turned down, A sends another that puts it back. If either gets lost,
or A goes before the answer, the others load the list again - see
[Catching up](image-viewer.md#catching-up).

## 7. Two people typing in the same box

An annotation's label and notes (and a cell count's label and notes) are
shared text fields. Each field is a `Y.Text` inside a Yjs doc. Every
keystroke makes a small binary _update_. Yjs guarantees that if everyone
ends up with the same set of updates, in any order, they all end up with the
same text. That's what makes it a CRDT.

The hub doesn't understand Yjs at all. It stores each doc as a plain list of
byte arrays and relays new ones. The doc id looks like
`annotation:{guid}`.

### Life of a shared doc

1. **Open.** Opening the edit form builds a local Yjs doc from the saved
   values and calls `OpenDoc(docId, seed)`, where the seed is that whole doc
   encoded as one update.
2. **Seeding.** If nobody has the doc open, the hub makes it with your seed
   as the first update and replies `seeded: true`. If someone already has it
   open, your seed is ignored and you get back every update so far to catch
   up from. Someone view only can't seed one, or they'd be choosing what text
   the next editor starts from. They're told there's nothing yet, and open it
   again when an editor has.
3. **Typing.** Each local change goes out via `SendDocUpdate`. The hub
   appends it to the list and relays it to the doc's group as `DocUpdated`.
   The receiver applies it with `Y.applyUpdate`.
4. **Closing.** When the last editor closes the form, leaves or drops, the
   doc is deleted from memory. The next person to open it seeds it fresh
   from the saved values.

### Edge cases handled

- **Join group before snapshot.** `OpenDoc` adds you to the SignalR group
  _before_ taking the snapshot of updates. An update landing in between
  reaches you twice, which Yjs ignores. The other way round could lose it.
- **Updates during open.** While the `OpenDoc` call is in flight, any
  `DocUpdated` that arrives is buffered and applied after the snapshot.
- **Seed text appearing twice.** Two separately seeded docs with the same
  starting text would merge into "Label Label". Each doc on the hub gets a
  fresh `instanceId` when it's made. On reconnect the viewer compares it with
  the one it had:
  - same id - same history, so merge both ways
  - different id - the hub's copy started from someone else's seed, so the
    viewer throws its local doc away, takes the hub's, and replays only the
    fields you typed in while offline on top
- **Typing as someone else's edit lands.** `showInBox` in
  [sharedFields.ts](../../image-viewer/src/components/realtime/sharedFields.ts)
  puts their edit in the box straight away, and `transformIndex` works out where
  your cursor moves to. It doesn't wait for React to re-render the box, as it
  used to - a key pressed in between was compared with text the box didn't have
  yet, so their letters were taken out as if you'd deleted them, and your cursor
  jumped. [evaluation.md](../evaluation.md#in-the-viewer) has how often.
- **Saving.** There's no Save button. The form autosaves to annotation-store
  a second after typing stops, every save in one change set. Each person saves
  only what they typed, so the history says who wrote what, and annotation-store
  turns down a save that started from text that's changed since. An op about
  text carries when it was stored and which characters it's made of, inside
  `data`, which the hub passes on without reading. See
  [version-control.md](version-control.md#labels-and-notes).
- **Old text put back** goes into the doc like any other update, with a mark in a
  map of its own, so nobody's form takes it for something they typed.

`GET /rooms/{roomId}/docs` shows each open doc's editor count, number of
updates and total bytes, for measuring doc growth during evaluation.

## 8. Comparison count

A comparison count is for checking how consistent people are. Everyone
counts the cells in the same box on their own, and once they've all handed
in, the dots are laid over each other so you can see where people agreed and
who missed what.

```mermaid
sequenceDiagram
  participant A as Viewer A (host)
  participant H as realtime-hub
  participant B as Viewer B
  Note over A: places the ROI box, confirms
  A->>H: StartComparison({ roiGeoJson, dotSize, matchRadius })
  H-->>A: ComparisonChanged (A counting, B invited)
  H-->>B: ComparisonChanged (A counting, B invited)
  B->>H: JoinComparison(id)
  H-->>A: ComparisonChanged (both counting)
  H-->>B: ComparisonChanged (both counting)
  Note over B: same box, already confirmed
  A->>H: SubmitComparison(id, dots)
  H-->>B: ComparisonChanged (A handed in, dots hidden)
  B->>H: SubmitComparison(id, dots)
  Note over H: nobody counting, 2 handed in, so reveal
  H-->>A: ComparisonChanged (revealed, everyone's dots)
  H-->>B: ComparisonChanged (revealed, everyone's dots)
```

Unlike everything else, the hub actually owns this state rather than just
relaying it. Each counter is `invited`, `counting` or `submitted`, and the
hub decides what happens next:

- **Blind until the reveal.** Every `ComparisonChanged` goes out with
  everyone's dots stripped until it's revealed, so there's no way to copy -
  not even by watching the network traffic.
- **Reveal.** Once nobody is still counting and at least two have handed
  in. Anyone still sitting on an invite then misses out, so one person
  ignoring it doesn't hold everyone up.
- **Dropped** if it can never get to two (everyone declined or left), or
  once everyone has closed the results. Starting a new one also replaces a
  revealed one.
- **Late joiners** to the slide are invited to a running one. Leaving the
  slide or dropping counts as leaving the comparison.
- **Sent to everyone, sender included.** `ComparisonChanged` is the one
  broadcast that goes back to the caller too, so the viewer has a single
  place where its copy gets set rather than patching it from each reply.

The host picks the match radius (6µm, or 12 pixels on slides with no
microns-per-pixel) when starting, so everyone's results use the same one.

**Matching** happens in the viewer, in
[compare.ts](../../image-viewer/src/components/cell-count/comparison/compare.ts).
It goes one counter at a time: each of their dots joins the nearest cell
within the radius that they haven't already got a dot on (nearest pairs
first), and anything left over starts a new cell. That gives, per person,
their count, how many cells someone else found that they didn't (missed),
and how many only they found. Agreement is the share of cells everyone
found. It's greedy rather than a perfect matching, but it's deterministic,
so everyone sees the same numbers.

On the map, everyone's dots are shown in their presence colour, and each
cell not everyone found gets a dashed red ring. Afterwards each person can
save their own count as a normal cell count, or throw it away.

## 9. Shared count

The other way round from a comparison: several people add to one count at
the same time, usually each taking their own part of the slide, and
everyone sees every dot as it lands.

```mermaid
sequenceDiagram
  participant A as Viewer A (host)
  participant H as realtime-hub
  participant B as Viewer B
  A->>H: StartSharedCount({ roiGeoJson?, dotSize, matchRadius })
  H-->>A: SharedCountChanged (A joined, B invited)
  H-->>B: SharedCountChanged (A joined, B invited)
  B->>H: JoinSharedCount(id)
  H-->>A: SharedCountChanged (both joined)
  H-->>B: SharedCountChanged (both joined)
  loop every click
    A->>H: AddSharedDot(id, { id, x, y, colour })
    H-->>B: SharedDotAdded
  end
  A->>H: FinishSharedCount(id)
  H-->>A: SharedCountChanged(null)
  H-->>B: SharedCountChanged(null)
  Note over A: save form with everyone's dots
```

- **Dots are the only traffic that matters.** Each click sends one small
  `AddSharedDot`, and it goes to everyone but the sender, who has already
  drawn it. Joining, leaving and finishing send the whole count. A late
  joiner gets the whole thing too, in `JoinResult`.
- **No conflicts to merge.** Every dot belongs to whoever placed it, and you
  can only take back your own (that's what undo does). The dot id is made
  by the client, so redo puts back the same dot. That's why this doesn't
  need a CRDT.
- **The ROI is optional.** The host's own region of interest setting
  decides it. With one, everyone counts inside the host's box. Without,
  it's the whole slide.
- **Colours still mean what you pick.** Each dot keeps the colour its
  person chose, so colours can still be categories. Who placed it shows as
  a ring in their presence colour.
- **Double counts.** Where two people's dots are closer than the match
  radius, that's probably one cell counted from both sides of where they
  split the work, so both get a red ring and the panel says how many.
  `findDoubleCounts` in
  [sharedCount.ts](../../image-viewer/src/components/cell-count/shared/sharedCount.ts)
  buckets dots into a grid the size of the radius, so each dot only checks
  its neighbours.
- **Leaving keeps your dots.** You stay listed as `left` so they keep a
  name. If the host leaves, hosting passes to whoever joined first.
- **Finishing** is host only and ends it for everyone. The host's save form
  gets every dot, and it's saved as one normal cell count - everyone else
  sees it arrive in their Saved list like any other. Each dot is saved
  with `placedBy` (user id and name) so the saved count still shows who
  counted what. That's why contributors carry a `userId` - a connection id
  means nothing once everyone's gone. It lives inside the dots JSON, which
  annotation-store never reads, so it needed no migration.

## 10. Viewer side

[RealtimeContext.tsx](../../image-viewer/src/context/RealtimeContext.tsx)
owns the one SignalR connection and hands everything to the rest of the
viewer through React context.

- **Optional.** No hub URL configured means the viewer runs without
  realtime.
- **Reconnect.** SignalR's automatic reconnect handles short drops. A
  reconnect is a new connection id to the hub, so the viewer calls
  `JoinSession` again, re-sends its last viewport and sketch, and
  [catches up](image-viewer.md#catching-up) on what it missed. If automatic
  reconnect gives up, a retry loop takes over, starting at 2s and doubling up
  to 30s. Only the first failure shows a toast. Connecting but not getting into
  the room counts as failing, so it drops the connection and goes round again
  ([keepConnected.ts](../../image-viewer/src/components/realtime/keepConnected.ts),
  used for the Users tab's connection as well).
- **The store being down isn't "no".** If annotation-store can't say what
  someone's role is, the hub says it couldn't check, not that they aren't in the
  session.
- **Everyone dropping out of a shared count.** The hub keeps its dots for 5
  minutes, so the first one back carries on with it as the host. The hub itself
  restarting still loses them, so each viewer also offers what it has to save.
- **A change of role.** The viewer calls `RefreshRole(accessToken)` with its
  token now, and again each time it gets a new one, and the hub asks annotation-store with that one, once it's checked
  it's the same person's. The one it connected with only lasts 15 minutes, so
  before this anyone made an editor later on had every op refused.
- **Rate limits.** Viewport and sketch sends are throttled to one per 100ms.
  The throttle always sends the last value in a burst, so others see you
  stop exactly where you stopped.
- **Colour changes** on an annotation go out every 200ms while you drag the
  picker, so others see it change live.

## 11. Limits and validation

| Limit                  | Value                                                                 | Why                                                                         |
| ---------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Max SignalR message    | 1MB                                                                   | The 32KB default silently dropped long freehand annotations                 |
| Calls                  | 300 at once, then 100 a second, on each connection                    | One client can't take the hub's time from everyone. Not `SendAnnotationOp`  |
| Sketches               | 1MB for one person's together, 1,024 characters from view only        | Anyone joining is sent all of them. View only has a ruler, which is short   |
| Docs                   | 20 open each, 1MB typed into one                                      | Kept in memory until it's closed                                            |
| Max doc update or seed | 64KB                                                                  | Label and notes are short. Stops one client filling the hub's memory        |
| Max doc id length      | 128 chars                                                             | Same reason                                                                 |
| Required fields        | roomId, op id, op data (not delete), sketch tool/data                 | A bad call throws a `HubException` back to the caller only, never to others |
| Must join first        | Every method except `JoinSession`                                     | "Join a session first"                                                      |
| Must open doc first    | `SendDocUpdate`                                                       | "Open the doc first"                                                        |
| View only              | No `SendAnnotationOp` or `SendDocUpdate`. `OpenDoc` only to watch     | Before, the hub passed on ops and text edits from anyone in the room        |
| Guest name             | 2 to 24 characters, letters, marks, numbers, space `. _ ' -`, NFC     | Same rules as the viewer, in case something else calls the hub              |
| `POST /guests`         | 60 a minute per address                                               | It's open to anyone, so this stops floods. Codes are too long to guess      |
| Comparison ROI         | 16K chars                                                             | Only ever a box                                                             |
| Comparison dots        | 10,000, finite x and y                                                | Far more than anyone clicks by hand                                         |
| Shared count dots      | 10,000, finite x and y, a colour and a unique id                      | Same reason                                                                 |
| Comparison state       | Join from invited, submit from counting, one running per room         | The reason comes back as a `HubException`                                   |
| Shared count state     | Add/remove once joined, remove only your own, finish host only        | Same                                                                        |

**Debug endpoints:** `GET /rooms` (slide → number of people),
`GET /rooms/{roomId}` (who's in it), `GET /rooms/{roomId}/docs` (open text
docs), `GET /rooms/{roomId}/comparison` (the running comparison, blind like
over the hub), `GET /rooms/{roomId}/sharedcount` (the running shared count). In Development there's also Scalar at `/scalar`.

**Telemetry:** traces, metrics and logs go to the same Grafana dashboard as
the other services, including each hub method call and the number of open
connections. If Grafana isn't running nothing breaks.

## 12. Known gaps

- **Guests are view only, on every link.** A host can't keep guests off
  one link but not another, and guests can't be made editors - their edits
  would save their name with the annotation (see [guests.md](../guests.md)).
- **Guest rate limit is per address.** Behind a proxy that isn't on the same
  machine, every guest shares the proxy's address unless
  `ASPNETCORE_FORWARDEDHEADERS_ENABLED` is set, as it is on Azure.
- **One copy only.** State is in memory, so two copies of the hub would
  split users between them. Scaling out needs a Redis backplane or Azure
  SignalR Service.
- **CORS allows any origin unless `Cors:Origins` lists some.** Azure's does.
  Locally the viewer goes through its dev server's proxy and doesn't need it.
- **Ops are relay only.** The hub doesn't replay missed ops, or check them
  against the store. A viewer that may have missed some loads the list again (see
  [Catching up](image-viewer.md#catching-up)). `seq` also resets when a room
  empties.
- **No doc compaction.** A doc's update list grows until the last editor
  leaves, or it gets to 1MB and takes no more. That's tens of thousands of
  letters typed with the form open, and closing it starts again.
- **Taken out of a session, but up to a minute late.** That's how often the hub
  asks the store. Someone's own viewer leaves straight away when it's told.
- **Double counts aren't saved.** Each dot does keep who placed it (see
  [section 9](#9-shared-count)), but the double-count flags are only worked
  out live.
- **Shared counts aren't split up.** Nothing stops two people counting the
  same patch. The double-count rings catch it after the fact, and people's
  viewport boxes show who's where, but the hub doesn't hand out areas.
- **Comparisons aren't saved.** The results only live on the hub until
  everyone closes them. Each person can save their own count, but not the
  comparison itself.

## 13. Glossary

| Term             | Meaning                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| SignalR          | Microsoft's real-time messaging library for ASP.NET. Handles WebSockets, reconnects and groups, and has a JS client |
| Hub              | A SignalR class whose public methods browsers can call, and which can call methods back on browsers                 |
| Group            | A named set of connections. Sending to a group sends to everyone in it                                              |
| Connection id    | A unique id SignalR gives each live connection. New on every reconnect                                              |
| Viewport         | What part of the slide someone can see: centre, zoom (resolution), rotation and bounding box, and on a volume `z`, the slice |
| Op               | Short for operation. One create, update or delete of an annotation or cell count                                    |
| Last write wins  | When two changes clash, the later one replaces the earlier one                                                      |
| CRDT             | Conflict-free replicated data type. Edits from different people merge in any order and everyone ends up the same    |
| Yjs              | A JavaScript CRDT library, used here for shared text fields                                                         |
| Comparison count | Several people count the same ROI on their own, then their dots are matched up to see where they agree              |
| Match radius     | How close two people's dots have to be to count as the same cell                                                    |
| Shared count     | Several people add to one count at once, each seeing everyone's dots live                                           |
| Double count     | Two people's dots on what looks like the same cell in a shared count                                                |
