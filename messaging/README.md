# messaging

Messages between people with an account: one to one, and a chat per session, with
anything sent kept as a copy. Holds messages and nothing else. The viewer reads what's
being sent from annotation-store and adds what's received to it, with each person's own
token, so annotation-store's access checks stay the only ones. See
[docs/messaging.md](../docs/messaging.md) for why it's shaped like this.

## Running

```bash
cp .env.example .env
```

```bash
dotnet run --urls http://localhost:5260
```

`.env` is gitignored, and holds `ConnectionStrings__Messaging`. In Development it makes the
database and brings it up to date when it starts. It needs Keycloak running to check tokens,
and annotation-store for session chat. `python scripts/run_all.py` runs it with everything else.

The viewer reaches it through its own dev server at `/messaging`, and the Messages tool is
built on this - see `image-viewer/src/context/MessagingContext.tsx`.

### Tests

```bash
dotnet test Tests/Messaging.Tests.csproj
```

They run on SQLite. With `MESSAGING_TEST_POSTGRES` set to a connection string they run on
Postgres, including the tests of requests at the same moment. CI runs both.

## API

Every call needs a Keycloak token. Guests get a 401. Times are ISO 8601, and ids are GUIDs
apart from user ids, which are Keycloak's.

```ts
type ConversationKind = "direct" | "session";
type AttachmentKind = "annotations" | "group" | "cellCount" | "collection" | "invite" | "area" | "slideTag";

interface Conversation {
	id: string;
	kind: ConversationKind;
	// Direct only: who it's with. Their name comes from the Users tab's list, since
	// they may not have sent anything yet.
	withUserId: string | null;
	// Session only.
	sessionId: string | null;
	created: string;
	lastMessage: Message | null;
	unread: number;
}

interface Message {
	id: string;
	conversationId: string;
	fromUserId: string;
	// Their name. Changes on old messages too if they change it - see KnownNames.
	fromName: string;
	body: string;
	sent: string;
	attachment: Attachment | null;
}

// What's sent, without the rows themselves - those come from GET /messages/{id}/attachment.
interface Attachment {
	kind: AttachmentKind;
	// What to call it on the card, e.g. "Tumour" or "12 annotations".
	name: string;
	slideId: string | null;
	sourceCollectionId: string | null;
	// Invites only. Open it with the invite preview, as a link would.
	inviteCode: string | null;
	// How big the rows are. In the store, about how much there is to open.
	bytes: number;
	// A whole collection. The rows aren't here: open it with annotation-store's
	// GET /sent/{message id}, and add it with POST /sent/{message id}/add.
	inStore: boolean;
	// When you last added it to a collection, or null.
	lastAddedByMe: string | null;
}

interface SendMessage {
	// Made by the viewer, so sending again after a dropped connection doesn't send twice.
	id: string;
	// One or the other.
	toUserId?: string;
	sessionId?: string;
	// Up to 4,000 characters. Can be empty if there's an attachment.
	body: string;
	attachment?: {
		kind: AttachmentKind;
		name: string; // up to 200 characters
		slideId?: string;
		sourceCollectionId?: string;
		inviteCode?: string; // invites
		// Everything else: any JSON object. Rows, or for an area where it
		// is - { center, resolution, rotation, extent }, or for a slide tag
		// { tag, slideIds } (see docs/slide-tags.md). messaging doesn't read it, so
		// whoever gets it has to check it before using it.
		payload?: unknown;
		// A whole collection, instead of a payload, once annotation-store's
		// POST /collections/{id}/send has said yes to this message's id. Needs
		// sourceCollectionId and slideId. bytes is what that answered.
		inStore?: boolean;
		bytes?: number;
	};
}
```

| Call                                           | Answers                                  | Notes                                                                                                                               |
| ---------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `GET /conversations`                           | `Conversation[]`                         | Your direct ones you haven't hidden, most recent first                                                                              |
| `GET /sessions/{id}/conversation`              | `Conversation`                           | The session's chat, made if it's the first time. 404 if you're not in the session                                                   |
| `GET /conversations/{id}/messages?skip=&take=` | `{ messages: Message[], total: number }` | Newest first. `take` is 1 to 100, 50 by default                                                                                     |
| `POST /messages`                               | `Message`, 201                           | Makes the conversation if needed. The same `id` again answers the first one with a 200, or a 409 if what's in it has changed        |
| `GET /messages/{id}/attachment`                | `Attachment & { payload: unknown }`      | With the rows. `payload` is null for an invite or what's in the store. 404 if there's none                                                                                                  |
| `POST /messages/{id}/added`                    | `Attachment`                             | Say you've added it to a collection, after the store's said yes. A 400 for an invite, an area or a slide tag, which can't be added            |
| `POST /conversations/{id}/read?messageId=`     | 204                                      | Marks it read up to that message, so one that arrived since still counts as unread. Only ever moves forward. Left out, up to now    |
| `DELETE /conversations/{id}`                   | 204                                      | Direct: hides it for you, and it's gone once you both have. A new message brings it back. Session: the host removes it for everyone |

What can go wrong:

- **400** - saying you added an invite, an area or a slide tag, nothing to send, too long, a bad invite code, `inStore` on anything but a whole collection or with rows as well, messaging yourself, an id that isn't a GUID, a user id over 128 characters, a null character in anything, or both or neither of `toUserId` and `sessionId`.
- **403** - deleting a session's chat when you're not the host.
- **404** - it doesn't exist, or you're not in it. The two aren't told apart.
- **409** - the session's ended, so its chat is read only. Or that message `id` is someone else's, or
  was already sent with something else in it.
- **413** - the attachment's more than Postgres can hold in one value, 256MB. It says
  how big it was. Over 512MB it's turned down before it's all read.
- **503** - too many big things being sent at once. One over 8MB is done at a time, and ten more can wait.
- **503** - session chat only, when annotation-store can't be asked whether you're in the session. Direct messages carry on.

## Live updates

messaging doesn't push anything. After a `POST /messages`, the viewer tells the hub, which only
says something's waiting. It carries ids and nothing else, so faking one shows nobody anything.

| Hub      | Call                                            | Who hears `MessageWaiting({ conversationId, messageId })`                                                           |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Presence | `NotifyUser(userId, conversationId, messageId)` | Every tab they have open, and your other tabs. Nothing happens if they're offline - they find it on their next load |
| Slides   | `NotifySession(conversationId, messageId)`      | Everyone else in your session's room                                                                                |

## Schema

<!-- schema:start - written by scripts/db_docs.py, don't edit by hand -->

<!-- prettier-ignore-start -->

```mermaid
erDiagram

    AttachmentAdds {
        MessageId uuid PK, FK "not null"
        UserId text PK "not null"
        LastAdded timestamp_with_time_zone "not null"
    }

    Attachments {
        MessageId uuid PK, FK "not null"
        InStore boolean "not null"
        Bytes integer "not null"
        Kind text "not null"
        Name text "not null"
        Payload jsonb "null"
        InviteCode text "null"
        SlideId text "null"
        SourceCollectionId uuid "null"
    }

    ConversationReads {
        ConversationId uuid PK, FK "not null"
        UserId text PK "not null"
        Hidden boolean "not null"
        LastRead timestamp_with_time_zone "null"
    }

    Conversations {
        Id uuid PK "not null"
        Kind text "not null"
        Created timestamp_with_time_zone "not null"
        UserA text "null"
        UserB text "null"
        SessionId uuid "null"
    }

    KnownNames {
        UserId text PK "not null"
        Name text "not null"
        Seen timestamp_with_time_zone "not null"
    }

    Messages {
        Id uuid PK "not null"
        ConversationId uuid FK "not null"
        Body text "not null"
        FromName text "not null"
        FromUserId text "not null"
        Sent timestamp_with_time_zone "not null"
    }

    Attachments ||--o{ AttachmentAdds : "AttachmentAdds(MessageId) -> Attachments(MessageId)"
    Conversations ||--o{ ConversationReads : "ConversationReads(ConversationId) -> Conversations(Id)"
    Conversations ||--o{ Messages : "Messages(ConversationId) -> Conversations(Id)"
    Messages ||--o| Attachments : "Attachments(MessageId) -> Messages(Id)"
```

### Reading the diagram and tables

The diagram puts underscores in a type with spaces, since it can't draw them otherwise.

| Type | What it is |
|---|---|
| `uuid` | A 128-bit random id, like `33afa424-ed8b-4489-ab20-ee917f31880c`. Used for most ids, since the viewer can make one itself before saving |
| `integer` | A 32-bit whole number |
| `boolean` | True or false |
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

### KnownNames

The name each person was last seen under, from their token. When someone turns up under a new one - they changed it in Keycloak - every `FromName` with their id is changed to it. See `Auth/NameCatchUp.cs`.

**To make one:** Any request, the first time someone's seen or the first time under a new name.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `UserId` | text | PK | server | Their Keycloak id, from their token |
| `Name` | text |  | server | The name they were last seen under |
| `Seen` | timestamp with time zone |  | server | When that name was first seen |

### Conversations

Who's talking: either two people, or everyone in a session. Two people only ever have one between them, whichever of them wrote first.

**To make one:** Made by the first `POST /messages` between two people, or the first time a session's chat is opened or written in.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | server |  |
| `Kind` | text |  | server | `Direct` or `Session` |
| `Created` | timestamp with time zone |  | server |  |
| `UserA` | text, null |  | server | Direct only. The two people's Keycloak ids, in a fixed order so the unique index means one conversation between them |
| `UserB` | text, null |  | server | See `UserA` |
| `SessionId` | uuid, null |  | client | A session's chat only. annotation-store's collection id, not a foreign key, since that's a different database. Who's in it is asked of annotation-store each time, not kept here |

- Unique index on `SessionId`
- Index on `UserB`
- Unique index on `UserA, UserB`

### ConversationReads

One person's place in a conversation: how far they've read, and whether they've deleted it. There's only a row once they've done one of those.

**To make one:** `POST /conversations/{id}/read`, or `DELETE /conversations/{id}` on a direct one.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `ConversationId` | uuid | PK, FK | server | Half of the key |
| `UserId` | text | PK | server | Their Keycloak id. The other half of the key |
| `Hidden` | boolean |  | server | They've deleted it for themselves. A new message clears this, and once both have it set the conversation goes |
| `LastRead` | timestamp with time zone, null |  | server | Anything from someone else after this counts as unread |

- `ConversationId` points at `Conversations.Id`. Deleted with it

### Messages

One message. Who sent it comes from their token, along with their name, so a list doesn't have to ask Keycloak. The name follows them if they change it - see `KnownNames`.

**To make one:** `POST /messages` with an `id` the viewer made, `toUserId` or `sessionId`, and `body`.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `Id` | uuid | PK | client | Made by the viewer, so sending again after a dropped connection is the same message |
| `ConversationId` | uuid | FK | server | Found or made from who it's to |
| `Body` | text |  | client | Up to 4,000 characters. Can be empty if there's an attachment |
| `FromName` | text |  | server | Their name, from their token. Kept up to date - see `KnownNames` |
| `FromUserId` | text |  | server | Their Keycloak id, from their token |
| `Sent` | timestamp with time zone |  | server |  |

- Index on `ConversationId, Sent`
- `ConversationId` points at `Conversations.Id`. Deleted with it

### Attachments

What was sent with a message, as it was when it was sent. It stays the same if the original changes or goes, and whoever gets it doesn't need access to the original. A whole collection is kept by annotation-store, as a point in its history under the message's id. Everything else is a copy. messaging doesn't read the rows - the viewer sends them, and annotation-store checks them when they're added.

**To make one:** Sent inside the message, as `attachment`.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `MessageId` | uuid | PK, FK | client | The message it came with |
| `InStore` | boolean |  | client | Whether annotation-store has it instead of `Payload`. Whole collections only. Open it with its `GET /sent/{id}` |
| `Bytes` | integer |  | server | The size of `Payload`. For what's in the store, about how much there is to open, as annotation-store said when it was sent |
| `Kind` | text |  | client | `Annotations`, `Group`, `CellCount`, `Collection`, `Invite`, `Area` or `SlideTag` |
| `Name` | text |  | client | What to call it on the card. Up to 200 characters |
| `Payload` | jsonb, null |  | client | Everything but invites and what's in the store: the rows, or for an area where it is, as a JSON object. Only sent by `GET /messages/{id}/attachment`, since it can be megabytes |
| `InviteCode` | text, null |  | client | Invites only. Opened with annotation-store's invite preview, as a link would be |
| `SlideId` | text, null |  | client | Which slide it's from. Not a foreign key |
| `SourceCollectionId` | uuid, null |  | client | Which collection it was copied from, for where it came from. Not a foreign key |

- `MessageId` points at `Messages.Id`. Deleted with it

### AttachmentAdds

Someone adding what was sent to a collection of theirs. Per person, since everyone in a session's chat can add the same thing, and each should see when they did.

**To make one:** `POST /messages/{id}/added`, after annotation-store has said yes.

| Column | Type | Key | Set by | Notes |
|---|---|---|---|---|
| `MessageId` | uuid | PK, FK | server | Half of the key |
| `UserId` | text | PK | server | Their Keycloak id. The other half of the key |
| `LastAdded` | timestamp with time zone |  | server | Moves on if they add it again |

- `MessageId` points at `Attachments.MessageId`. Deleted with it

<!-- prettier-ignore-end -->

<!-- schema:end -->
