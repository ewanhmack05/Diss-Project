# realtime-hub

[![realtime-hub](https://github.com/ewanhmack05/Diss-Project/actions/workflows/realtime-hub.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/realtime-hub.yml)

.NET SignalR service for real-time collaboration. Everyone viewing the same
slide shares a room, and the hub relays annotation changes, viewports,
in-progress drawing and shared text edits between them, and runs comparison
and shared cell counts. Kept separate from annotation-store so it can be ported and
reused (see [docs/libraries.md](../docs/libraries.md)).

A room is one **session** - a collection people work in together, joined
through invite links or their codes (see annotation-store's README). Working
alone, the viewer doesn't join a room - it only connects to
[presence](#presence), to see who else is online.

Everyone signs in with Keycloak (see [auth/](../auth)). The hub checks the
access token when a connection opens - browsers send it as
`?access_token=`, since a WebSocket can't carry the usual header - and who
someone is (`userId`, `displayName`) comes from the token. People without
an account can join a session as view only [guests](#guests), from its
invite link.

## Data

The hub has no database, and everything in it is gone when it restarts. What's
saved is annotation-store's job - the hub only relays changes the viewer has already
saved, or is about to. Who's allowed in a room, it asks annotation-store each time
someone joins. People reconnect by themselves and load what's saved.

| What                         | Where                         | Holds                                                                                                            | When it goes                                                                                       |
| ---------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A room                       | `SlideRooms`                  | Everyone connected to one session, their roles and what they're looking at, and `seq`, the order ops went out in | When the last person leaves, so `seq` starts again - it's why it can't be used as a version number |
| Shared text                  | `SlideRooms`, one doc per box | Raw Yjs updates for a label or notes box being edited, so someone joining late catches up                        | When the last person closes the box. What's kept is what the viewer saved to annotation-store      |
| A comparison or shared count | `SlideRooms`, on the room     | Who's counting, and their dots until they're revealed                                                            | When it's finished, or the room empties. A shared count is saved as a cell count, under the host   |
| Who's online                 | `OnlineUsers`                 | Which users have a connection, for the Users tab                                                                 | When they disconnect                                                                               |

More than one copy can't run, since each would have its own rooms - see
[Notes](#notes).

## Running

```bash
cd realtime-hub/
dotnet build && dotnet run --urls http://localhost:5180
```

Settings are in `appsettings.json`. `Auth:MetadataAddress`, `Auth:Realm` and
`Auth:Audience` are who it trusts to sign people in, the same as
[annotation-store's](../annotation-store/README.md#pointing-it-at-your-database).
It also signs in to Keycloak itself, as two clients: `Auth:AdminClientId` with
`Auth:AdminClientSecret` to list everyone, and `Auth:DeactivationClientId` with
`Auth:DeactivationClientSecret` to turn off an account when its owner asks. The
dev secrets are in `appsettings.Development.json`. Outside Development it won't
start without your own, or on those ones unless `AllowDevSecrets` is set, as the
root `docker-compose.yml` does.

In Docker - easiest through the root `docker-compose.yml`, which points it
at annotation-store and Keycloak (`AnnotationStore__BaseUrl`,
`Auth__MetadataAddress`). Only ever run one copy - rooms live in memory.

```bash
docker build -t diss-realtime-hub realtime-hub
```

Scalar is at http://localhost:5180/scalar in Development. Tests:

```bash
cd realtime-hub/Tests/
dotnet test
```

## Hub

Connect to `/hubs/slides`. Enums go over the wire as camelCase strings
(`"create"`, `"cellCount"`).

### Client → hub

| Method              | Args                                                          | Returns       | Notes                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JoinSession`       | `roomId` (the session's collection id)                        | `JoinResult`  | Only if annotation-store says you're in the session and it hasn't ended. Leaves any room you were already in, closing its docs. You're whoever the token says. Not with a guest token |
| `JoinAsGuest`       | `roomId`, `name`                                              | `JoinResult`  | Guest tokens only, and only the session in the token. Always view only. `name` is tidied and checked (see [Guests](#guests))                                                          |
| `LeaveSession`      | -                                                             | -             | Closes any docs you had open                                                                                                                                                          |
| `UpdateViewport`    | `Viewport`                                                    | -             | Throttle to ~10/sec on the client. Refused if a number in it is missing or not finite                                                                                                 |
| `UpdateSketch`      | `Sketch`                                                      | -             | One per tool - replaces that tool's last one. `tool` and `data` are required. Max 8 tools at once, 1MB of `data` between them. Refused if the tool couldn't draw `data`. View only: `ruler` only, up to 1,024 characters |
| `ClearSketch`       | `tool`                                                        | -             | Done or given up with that tool. Other tools' sketches stay                                                                                                                           |
| `UpdateScreen`      | `Screen`                                                      | -             | What's on screen besides the map, for Present. Any object, max 4KB                                                                                                                    |
| `SendRequest`       | `to` (connection ids, or `null` for everyone), `kind`, `data` | -             | Host only. Asks people to do something, e.g. `look` (data: `Viewport`) or `openPanel` (data: `{ panel }`)                                                                             |
| `RefreshRole`       | `accessToken`                                                 | -             | After the host changes your role, and every time you get a new token (see [Checking again](#checking-again)). Checked with annotation-store; going view only takes you out of any count, and not being in the session any more closes the connection. Does nothing for a guest |
| `SetNavigation`     | `'free' \| 'follow' \| 'present'`                             | -             | Host only. Goes to everyone, host included                                                                                                                                            |
| `SendAnnotationOp`  | `AnnotationOp`                                                | `StampedOp`   | Relay only - still save to annotation-store as normal. Not from view only                                                                                                             |
| `OpenDoc`           | `docId`, `seed` (base64)                                      | `DocState \| null` | Seed only used if nobody's editing the doc yet. Safe to repeat. Up to 20 open each. View only can open one to watch it, but not start it: they get `null` until an editor opens it, then hear `DocEditorsChanged` and open it again |
| `SendDocUpdate`     | `docId`, `update` (base64)                                    | -             | Open the doc first. Max 64KB, and 1MB for everything typed while the doc is open. Not from view only                                                                                  |
| `CloseDoc`          | `docId`                                                       | -             | No-op if it isn't open                                                                                                                                                                |
| `StartComparison`   | `ComparisonSettings`                                          | `Comparison`  | Invites everyone else who can edit. View only can't start one. Fails if one is still running                                                                                          |
| `JoinComparison`    | `comparisonId`                                                | -             | Only from `invited`, before the reveal                                                                                                                                                |
| `SubmitComparison`  | `comparisonId`, `ComparisonDot[]`                             | -             | Only while `counting`. Max 10,000 dots                                                                                                                                                |
| `LeaveComparison`   | `comparisonId`                                                | -             | Decline, give up, or close the results. No-op if not in it                                                                                                                            |
| `StartSharedCount`  | `SharedCountSettings`                                         | `SharedCount` | Invites everyone else who can edit. View only can't start one. Fails if one is already running                                                                                        |
| `JoinSharedCount`   | `sharedCountId`                                               | -             | From an invite, or back in after leaving                                                                                                                                              |
| `AddSharedDot`      | `sharedCountId`, `SharedDot`                                  | -             | Joined only. Client picks the id. Max 10,000 dots                                                                                                                                     |
| `RemoveSharedDot`   | `sharedCountId`, `dotId`                                      | -             | Your own dots only (undo)                                                                                                                                                             |
| `LeaveSharedCount`  | `sharedCountId`                                               | -             | Decline or stop counting. Your dots stay. The last one counting to stop ends it                                                                                                       |
| `FinishSharedCount` | `sharedCountId`                                               | -             | Host only. Ends it for everyone                                                                                                                                                       |

### Hub → client

| Event                | Payload               | When                                                                                                           |
| -------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `UserJoined`         | `Participant`         | Someone joins your slide                                                                                       |
| `UserLeft`           | `connectionId`        | Someone leaves, switches slide or drops                                                                        |
| `ViewportUpdated`    | `ViewportUpdate`      | Someone else moves                                                                                             |
| `SketchUpdated`      | `SketchUpdate`        | Someone else draws, or finishes with a tool (`sketch: null`)                                                   |
| `ScreenUpdated`      | `ScreenUpdate`        | Someone else opens a panel, changes tab or adjusts the image                                                   |
| `NavigationChanged`  | `NavigationMode`      | The host switches between Free, Follow me and Present                                                          |
| `RequestReceived`    | `HostRequest`         | The host asks you to do something - you can say no                                                             |
| `ParticipantUpdated` | `Participant`         | Your role was checked again (`RefreshRole`) - only to you and the host                                         |
| `AnnotationOp`       | `StampedOp`           | Someone else changes an annotation                                                                             |
| `DocUpdated`         | `DocUpdate`           | Another editor of a doc you have open changes it                                                               |
| `DocEditorsChanged`  | `DocEditors`          | Someone opens, closes, leaves or drops a doc you have                                                          |
| `ComparisonChanged`  | `Comparison \| null`  | Anything about the slide's comparison changes, `null` once it's dropped                                        |
| `SharedCountChanged` | `SharedCount \| null` | Someone starts, joins or leaves the shared count, or the host hands over. `null` once it's finished or dropped |
| `SharedDotAdded`     | `SharedDotAdded`      | Someone else adds a dot to the shared count                                                                    |
| `SharedDotRemoved`   | `SharedDotRemoved`    | Someone else takes one of their dots back                                                                      |

Nothing is echoed back to the sender, apart from `ComparisonChanged`,
`SharedCountChanged` and `NavigationChanged`, which go to the whole slide so clients have one place
to keep their copy. Shared dots aren't echoed - the sender has already drawn
theirs.

### Shapes

```ts
type Participant = {
	connectionId: string;
	roomId: string;
	userId: string;
	displayName: string;
	colour: string;
	joined: string;
	host: boolean;
	canEdit: boolean;
	viewport: Viewport | null;
	sketches: Record<string, Sketch> | null; // by tool
	screen: Screen | null;
	guest: boolean; // from an invite link without an account - always view only
};
type NavigationMode = "free" | "follow" | "present";
// The hub doesn't look inside - this is what the viewer sends.
type Screen = {
	panels: string[];
	tabs: Record<string, string>;
	adjustments: Record<string, number> | null;
	viewedCellCountId: string | null;
	editingAnnotationId: string | null;
	editingCellCountId: string | null;
	// On a volume: 2D or 3D and how the block's drawn (see SliceContext). Null on a flat slide.
	depth?: { view: "2d" | "3d"; settings: Record<string, unknown> } | null;
};
type ScreenUpdate = { connectionId: string; screen: Screen };
// extent is the view box before rotation (centre ± half the screen size, in
// map units) - turn it by rotation round the centre to get what's on screen.
// z is the slice when the slide's a volume, null (or missing) on a flat one.
// camera is the 3D view's, in block units (each axis a fraction of the block,
// its middle at 0), null in 2D. fov is vertical, in degrees.
type Camera = { position: [number, number, number]; target: [number, number, number]; fov: number };
type Viewport = {
	center: [number, number];
	resolution: number;
	rotation: number;
	extent: [number, number, number, number];
	z?: number | null;
	camera?: Camera | null;
};
type ViewportUpdate = { connectionId: string; viewport: Viewport };
type Sketch = { tool: string; data: unknown }; // tool: 'annotation', 'ruler' (stays up once done, until cleared) or 'cellCount' (the host's count while presenting)
type SketchUpdate = { connectionId: string; tool: string; sketch: Sketch | null };
// entity 'collection' is a nudge that the session changed (someone's role,
// someone taken out, its shared presets, it ended), so everyone fetches it again.
type AnnotationOp = {
	kind: "create" | "update" | "delete";
	entity: "annotation" | "cellCount" | "collection" | "annotationGroup";
	id: string;
	data?: unknown;
};
type StampedOp = { seq: number; serverTime: string; connectionId: string; userId: string; op: AnnotationOp };
type JoinResult = {
	me: Participant;
	others: Participant[];
	seq: number;
	comparison: Comparison | null;
	sharedCount: SharedCount | null;
	navigation: NavigationMode;
};
// matchRadius is in map units - dots closer than this are the same cell.
// slice is the z-stack slice it's counted on, from 0 - null or missing on a flat slide.
type ComparisonSettings = { roiGeoJson: string; dotSize: number; matchRadius: number; slice?: number | null };
type ComparisonDot = { x: number; y: number };
type Counter = {
	connectionId: string;
	displayName: string;
	colour: string;
	state: "invited" | "counting" | "submitted";
	dots: ComparisonDot[] | null;
};
type Comparison = {
	id: string;
	hostConnectionId: string;
	settings: ComparisonSettings;
	started: string;
	revealed: boolean;
	counters: Counter[];
};
// roiGeoJson null means the whole slide. slice as in ComparisonSettings.
type SharedCountSettings = { roiGeoJson: string | null; dotSize: number; matchRadius: number; slice?: number | null };
// connectionId is filled in by the hub, whatever the client sends.
type SharedDot = { id: string; x: number; y: number; colour: string; connectionId: string };
type Contributor = { connectionId: string; userId: string; displayName: string; colour: string; state: "invited" | "joined" | "left" };
type SharedCount = {
	id: string;
	hostConnectionId: string;
	settings: SharedCountSettings;
	started: string;
	contributors: Contributor[];
	dots: SharedDot[];
};
type SharedDotAdded = { sharedCountId: string; dot: SharedDot };
type SharedDotRemoved = { sharedCountId: string; dotId: string };
// Byte arrays (seed, update, updates) are base64 strings both ways.
// editors are connection ids, in the order they opened the doc.
type DocState = { docId: string; instanceId: string; seeded: boolean; updates: string[]; editors: string[] };
type DocUpdate = { docId: string; connectionId: string; update: string };
type DocEditors = { docId: string; editors: string[] };
```

- **The session's chat** - `NotifySession(conversationId, messageId)` sends
  `MessageWaiting` (see [Presence](#presence)) to everyone else in the room. It's
  only ids, and [messaging](../messaging/README.md) decides who can read it. Refused
  for guests, who can't use the chat.
- **Who can join** - `JoinSession` asks annotation-store
  (`GET /collections/{id}/membership`, with the user's own token) whether
  they're in the session and it's still going. Its address is
  `AnnotationStore:BaseUrl` in `appsettings.json`.
- **Participants are per connection** - one user in two tabs is two
  participants.
- **View only** - `SendAnnotationOp` and `SendDocUpdate` are refused for
  anyone with `canEdit: false`, guest or not. Before, the hub passed them on
  from anyone in the room.
- **Colour** - each participant gets one from a fixed palette, unique in the
  room until it runs out.
- **`seq`** - per room, only goes up. Lets clients spot a missed op or order
  two edits to the same thing (last write wins). Resets once a room empties.
- **`data`** - passed through untouched, so the hub doesn't care about
  annotation-store's schema.
- **Sketches** - ephemeral, never saved. Kept on the participant like the
  viewport so a late joiner sees what people are part way through drawing.
- **Docs** - for co-editing an annotation's name and notes with Yjs. The hub
  keeps each doc's raw Yjs updates in memory without reading them, so a late
  opener can catch up from `updates`. Docs are per room, keyed by `docId`.
- **Seeding** - the first opener's `seed` becomes the doc's first update and
  they get `seeded: true`; later openers' seeds are ignored. `instanceId`
  changes every time a doc is recreated, so a client can tell whether its
  local history matches the hub's.
- **Dropping** - once the last editor closes, leaves the slide or drops, the
  doc is gone and the next opener seeds it again. No compaction, since a doc
  only lives for one editing session and the fields are short. One that gets to
  1MB takes no more typing until it's closed.
- **Comparison counts** - one per room. Everyone counts the host's ROI on
  their own, then the dots are compared. `dots` is `null` on everyone until
  it's revealed, so nobody can copy.
  - Starting invites everyone in the slide, and anyone who joins the slide
    before the reveal. The host is `counting` straight away.
  - It's revealed once nobody is still `counting` and at least two have
    submitted. Anyone still `invited` then is dropped from it.
  - It's dropped if it can never get to two (nobody left counting or
    invited), or once everyone has left a revealed one. A revealed one is
    also replaced if someone starts a new one.
  - Disconnecting or switching slide counts as leaving it.
- **Shared counts** - one per room. Everyone adds to one count, usually
  each in their own part of the slide, and sees every dot as it lands.
  - Starting invites everyone in the slide, and anyone who joins it later.
  - Leaving keeps your dots. You stay in `contributors` as `left` if you'd
    placed any, so they still have a name.
  - If the host leaves, hosting passes to whoever joined first. Once the last
    one counting stops, it's dropped.
  - Losing the connection isn't stopping. If everyone's went, a count with dots
    is kept for 5 minutes (`SlideRooms.KeepCountFor`), and whoever rejoins it
    first is the host.
  - `FinishSharedCount` ends it for everyone - the host saves it to
    annotation-store as a normal cell count from their own copy.
- **How often** - a connection can make 300 calls at once and 100 a second after
  that (`Slides/CallLimit.cs`), about three times what the viewer sends at its
  busiest. Past it a call is refused. `SendAnnotationOp` isn't counted, since
  recolouring 5,000 annotations sends one for each.
- **Message size** - the hub accepts messages up to 1MB (SignalR's default
  of 32KB dropped long freehand annotations).

## Checking again

You're checked when you join, but a connection can stay open for hours. Every
minute the hub asks annotation-store about everyone in a room again, with the
last token they sent (`Slides/RoomChecks.cs`). Anyone taken out of the session,
whose session has ended, or whose token has run out or stopped working has their
connection closed. A changed role is applied. If annotation-store can't be
reached, nobody's closed.

So a client has to call `RefreshRole` with each new token. One that doesn't is
closed within a minute of its token running out, and has to join again. Guests
have one token for as long as they're let in, so there's nothing for them to send.

SignalR's own `CloseOnAuthenticationExpiration` isn't used: tokens last 15
minutes, and it would close everyone's connection that often, new token or not.

## Guests

People without an account join from a session's invite link, view only,
under a name they type. The contract shared with annotation-store and the
viewer is [docs/guests.md](../docs/guests.md). The name they type is never
saved anywhere on the server:

- It isn't in the guest token. It comes once, in `JoinAsGuest`, and only
  the room (in memory) holds it, so it's gone when they disconnect.
- Logs only ever have the guest id (`guest-...`). Logs go to Grafana, which
  keeps them. At Debug, SignalR's `DefaultHubDispatcher` logs every hub
  call's arguments, name included, so that one logger is held at
  Information whatever the config says
  ([Slides/HubCallLogging.cs](Slides/HubCallLogging.cs), tested with every
  level turned up to Trace in `Tests/GuestLoggingTests.cs`).

`POST /guests` with `{ inviteCode }` asks annotation-store's
`GET /invites/{code}/guest` and gives back
`{ token, guestId, sessionId, slideId, expires }`. 404 for an unknown code,
410 with `{ status }` if it isn't open, 400 with no code, 502 if
annotation-store can't be reached. At most 60 a minute from one address,
failed ones included, then 429.

The token is HS256, signed with `GuestTokens:SigningKey` (base64, 32 bytes,
the same value as annotation-store's). `iss` is `realtime-hub`, `aud` is
`diss-guest`, `sub` is the guest id and `guest_session` the session's
collection id. It runs out with the invite, or after 4 hours if that's
sooner. **The key in `appsettings.Development.json` is a dev one, and neither
service starts on it outside Development**. Set your own in both with
`GuestTokens__SigningKey`.

- `/hubs/slides` takes a Keycloak or a guest token, picked by the token's
  issuer. `/hubs/presence` and everything else is Keycloak only.
- `JoinAsGuest` still asks annotation-store (with the guest token) so an
  ended session turns them away, but joins as Viewer whatever it says.
- Names: NFC, trimmed, runs of whitespace made one space, 2 to 24
  characters, letters, marks and numbers in any script plus space `.` `_`
  `'` `-`, and at least one letter or number. The same rules as the
  viewer's `textFilter.ts`. The swear check is only in the viewer.
- The rate limit is per client address. Behind a proxy every guest shares
  the proxy's address, so it needs forwarded headers set up before it's
  per person there.

## Presence

A second hub at `/hubs/presence`, separate from the rooms. The viewer stays
connected to it the whole time it's open, in a session or not, so the
Users tab can show everyone with an account and who's online. Invites don't
come through here - they're messages, so they reach people who are offline.

### Client → hub

| Method        | Args                                    | Returns           | Notes                                                                                                                                               |
| ------------- | --------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Online`      | -                                       | `OnlineSnapshot`  | Everyone online, you included                                                                                                                       |
| `Users`       | -                                       | `DirectoryUser[]` | Everyone with an account in Keycloak, online or not, you included. Fails if Keycloak can't be reached and there's no earlier list                   |
| `Deactivated` | -                                       | `DirectoryUser[]` | Accounts turned off in Keycloak, so the viewer can mark them. From the same fetch as `Users`, same failing                                          |
| `SetWhere`    | `PresenceWhere`                         | -                 | Where this tab is. Call on connect and whenever it changes. Ids up to 128 characters                                                                |
| `NotifyUser`  | `userId`, `conversationId`, `messageId` | -                 | Says something's waiting in [messaging](../messaging/README.md#live-updates), to their tabs and your other ones. Nothing happens if they're offline |

### Hub → client

| Event            | Payload          | When                                                                         |
| ---------------- | ---------------- | ---------------------------------------------------------------------------- |
| `UserOnline`     | `OnlineUser`     | Someone comes online, or where they are changes. Not to the tab that changed |
| `UserOffline`    | `UserOffline`    | Someone's last tab closes                                                    |
| `MessageWaiting` | `MessageWaiting` | Something's waiting in messaging. Only ids - fetch it from there             |

```ts
type PresenceWhere = { slideId: string | null; sessionId: string | null; hosting: boolean };
type OnlineUser = {
	userId: string;
	displayName: string;
	slideId: string | null;
	sessionId: string | null;
	hosting: boolean;
	since: string;
	version: number;
};
type UserOffline = { userId: string; lastOnline: string; version: number };
type OnlineSnapshot = { users: OnlineUser[]; version: number };
type DirectoryUser = { userId: string; username: string; displayName: string; lastOnline: string | null };
type MessageWaiting = { conversationId: string; messageId: string };
```

- **Per user, not per tab** - someone with two tabs is one person, online
  until their last tab goes. Where they are is whichever tab last said, and
  `since` is when their first tab connected.
- **`version`** - one counter across everyone, only goes up. A snapshot and
  a change can overtake each other on the way to a client, so the client
  keeps whichever is newer per person, and only drops someone missing from
  a snapshot if what it has about them is older than the snapshot (see the
  viewer's `src/components/users/presence.ts`). Resets with the hub, so a
  client starts again from nothing on every new connection.
- **Invites aren't checked here** - the hub just passes the code on. Who
  sent it comes from their token, and annotation-store still shows what
  the code is for before anyone joins, so a code for someone else's session
  can't pass itself off as the sender's.
- **Everyone with an account** comes from Keycloak's admin API
  (`GET /admin/realms/diss/users`), signed in as the `realtime-hub`
  client's service account, which only has `view-users` and `view-events` - see
  [auth/README.md](../auth/README.md). Its secret is
  `Auth:AdminClientSecret` (a dev one in `appsettings.Development.json`; set
  `Auth__AdminClientSecret` anywhere real). Keycloak's address comes from
  `Auth:MetadataAddress`. The list is kept for a minute, and if Keycloak
  goes away the last one is used until it's back. Disabled accounts aren't
  in it - `Deactivated` lists those - and nor are service accounts. `displayName` is first and last name, or
  the username - the same as the token's `name`.
- **`lastOnline`** is when the hub saw someone's last tab go. Until it has,
  since it started, it's their newest sign-in, sign-out or token renewal from
  Keycloak's events (`GET /admin/realms/diss/events`), read once - a request
  per account. That can be about 15 minutes early, as that's how often the
  viewer renews. Null if there's neither. If the events can't be read the list
  still works without them, and they're tried again with the next one.
- **`sessionId` is shown to everyone** - it's only a collection id;
  getting into the room still needs annotation-store to say yes.

## HTTP

| Endpoint                          | Returns                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| `POST /guests`                    | a guest token for an invite code - see [Guests](#guests). Open                     |
| `POST /me/deactivate`             | turns off your own account - see below. Needs your Keycloak token, not a guest one |
| `GET /rooms`                      | slide id → number of people connected                                              |
| `GET /rooms/{roomId}`             | participants in that room                                                          |
| `GET /rooms/{roomId}/docs`        | open docs: `docId`, `instanceId`, `editors`, `updates`, `bytes`                    |
| `GET /rooms/{roomId}/comparison`  | the running comparison (no dots until revealed), 204 if none                       |
| `GET /rooms/{roomId}/sharedcount` | the running shared count, dots included, 204 if none                               |
| `GET /online`                     | who's online (`OnlineSnapshot`)                                                    |
| `GET /users`                      | everyone with an account, from Keycloak (`DirectoryUser[]`)                        |

These two are there outside Development too. The rest are Development only,
and open.

**Deactivating your own account.** `POST /me/deactivate` takes no body. The
account it turns off is always the one in your token (`sub`) - nothing in
the request can name another, and guests are turned away. It signs in as the
`account-deactivation` client, whose service account has `manage-users`,
sets `enabled` to false and ends that account's Keycloak sessions. Nothing
it made is touched. 204 when done, 404 if there's no such account, 503 if
Keycloak can't be reached or says no. The secret is
`Auth:DeactivationClientSecret` (a dev one in `appsettings.Development.json`; set
`Auth__DeactivationClientSecret` anywhere real). It's a separate client
from `realtime-hub` so the token the Users tab uses can only ever view users and events.
An older Keycloak needs it added - see [auth/README.md](../auth/README.md).

## Notes

- `/docs` counts are for watching doc growth while testing.
- State is in memory, so only one copy can run - more than one needs a
  Redis backplane or Azure SignalR Service.
- Telemetry goes to the dashboard the same way as the other services,
  including SignalR hub calls and open connection counts.
