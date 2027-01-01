# Messaging and sending things

**Status: built** - see [Building it](#building-it). The
API and the tables are in [messaging/README.md](../messaging/README.md), which is what's right
if this page ever disagrees.

People with an account can message each other one to one, and chat in a session, and
send a group, some annotations, a collection or an invite link. Before this the only thing
anyone could send someone was an invite code, and only while they were online.

## What gets better

- Someone can be asked about a region, or sent it, without being in a session
  with them at the same moment.
- An invite reaches someone who's offline, instead of failing.
- People in a session can talk in it, instead of needing a call alongside.
- Work can move between people's collections with a record of where it came from,
  which is what the [personal vs session as branches](todo.md#things-to-decide-before-building)
  idea needs. Without that record it's a copy and paste, and adds nothing to the
  version control argument.

Measured by: how long a message takes to arrive, from a counter of sends by kind,
and from how many sent items get added.

## In other viewers

The idea came from the first Cytomine paper (Marée et al. 2013, see
[background.md](background.md#read-and-noted)). Next to following another user
live, it had "an e-mailing mechanism" for sharing and discussing annotations -
the same need, sending someone a region when you aren't both looking at it, met
outside the app. Here it stays inside: the message holds the annotations
themselves, and adding them records where they came from. None of the other
viewers read (xOpat, PIMIP, CytoBrowser) has messaging; xOpat's sharing is a
URL or file of the viewer's state, and CytoBrowser's is being in the same
session and leaving comments on each other's annotations.

## What's there, and what gets in the way

| What                                       | Where                           | What it means here                                       |
| ------------------------------------------ | ------------------------------- | -------------------------------------------------------- |
| Everyone with an account, and who's online | Presence hub, `UsersList.tsx`   | Who to send to already exists                            |
| Saving many rows as one change             | `POST /collections/{id}/import` | Adding something sent can use it, with the changes below |
| Reading a whole collection                 | `GET /collections/{id}/export`  | Copying a collection can use it                          |

Things found that the design has to work round:

- **Making an invite stops the session's working link.** `POST .../invites` stops any
  earlier one, so sending an invite must reuse the working link from
  `GET .../invites`, or it breaks links people already have.
- **Only the host can make or see invites.** An editor can't send a link.
- **A personal collection can't be joined at all** - invites are for sessions. All
  it has is `Shared`, which lets anyone signed in look at it read only.
- **Import stamps the importer as the author**, and records nothing about where rows
  came from. It also clears ids and groups, then matches groups by name, so a group
  sent to someone who has one of the same name joins theirs and adds its notes.
- **Saved list counts come without their dots**, so sending a count has to fetch it
  whole with `GET /cellcounts/{id}`.
- **The viewer only opens one slide**, set in `index.tsx`. `InviteGate` already says
  so when a link's for another slide. Anything sent from another slide can be added
  to your collection for it, but you can't go and look until the viewer can change
  slide. Fine while everything's on one slide, and it wants saying in the UI.

## The shape of it

```mermaid
sequenceDiagram
  participant A as Alice's viewer
  participant M as messaging
  participant H as realtime-hub
  participant B as Bob's viewer
  participant S as annotation-store
  alt A whole collection
    A->>S: POST /collections/{id}/send - the message's id and who it's to
    S-->>A: a point in its history, with her access
    A->>M: POST /messages - text and which collection, no rows
  else Anything smaller
    A->>S: read what's being sent
    S-->>A: the rows, with her access
    A->>M: POST /messages - text and a copy of the rows
  end
  M-->>A: saved
  A->>H: NotifyUser(Bob, message id)
  H->>B: MessageWaiting(message id)
  B->>M: GET the message
  Note over B: Bob presses Add to my collection
  B->>S: POST /collections/ensure, then POST /sent/{id}/add, or import with where it came from
  B->>M: POST /messages/{id}/added
```

- **messaging only holds messages.** It checks tokens, and that you're in the
  conversation you're reading. The one time it talks to annotation-store is to ask
  whether you're in a session, with your own token, the same as the hub does with
  `GET /collections/{id}/membership`.
- **The viewer does the sending and adding**, with each person's own token, so
  annotation-store's access checks stay the only ones: you can only send what you can
  read, and only add to what you can edit.
- **The hub says something's waiting and nothing more.** `NotifyUser` only passes a
  message id, and whoever gets it still has to fetch it as themselves, so a faked
  notify shows nothing. Someone offline finds it on their next load.

## Session chat

A chat per session, with everyone in it, as well as one to one.

- **Who's in it comes from the session.** messaging doesn't keep a list: it asks
  annotation-store for your membership when you read or send, so someone taken out of
  a session loses the chat straight away.
- **Viewers can read and write.** Being view only is about the slide's data, and
  someone looking on may well have a question. A one line change if not.
- **Guests can't use it.** They're not named people, and their names aren't saved.
- **An ended session's chat is read only**, and stays for looking back, like the session.
- **Live through the session's room.** `NotifySession(messageId)` on the slide hub tells
  everyone else in the room something's waiting. Anyone not in the room finds it next
  time they open the session.
- **Sending things in it works the same**, with Add to my collection. A whole collection
  sent there can be opened by whoever's in the session at the time.
- **It isn't in the collection's history.** A chat isn't the data being versioned, so it
  doesn't appear in the History tab, and putting a collection back leaves it alone.

## What each kind of send does

| Sending                | What happens                                                                             | Why                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Text                   | Saved, up to 4,000 characters                                                            |                                                                                                                  |
| Annotations or a group | A copy is kept in the message. They press **Add to my collection**                       | It's what you meant when you sent it, even if you change or delete it later, and they don't need access to yours |
| A cell count           | The same, dots included                                                                  | Fetched whole first                                                                                              |
| A session              | The invite code, from its working link. The preview shows what it's for before they join | Host only, the same as today. Anyone else gets told to ask the host                                              |
| A whole collection     | A point in its history, however big. They press **Add to my collection** - see [below](#a-whole-collection-is-a-point-in-its-history) | It's all in the history already, so nothing's copied until someone adds it |
| An area of the slide   | Where you're looking. They press **View** and their map goes there, with a dashed box    | Pointing someone at something shouldn't mean copying anything, and it works with nothing in common but the slide |
| A tag on slides        | The tag and its slides. They press **Open in gallery** - see [slide-tags.md](slide-tags.md#sending-a-tag) | Slides are files, so there's nothing to copy. It opens as it is now, or as sent if no slide has it any more     |
| Too big to copy        | Turned down, saying how big                                                              | Over 256MB, which is the most Postgres holds in one `jsonb` value. Never a whole collection, which isn't copied |

### A whole collection is a point in its history

A personal collection can't be joined, so sending is the only way to give someone one. It
used to be a copy of every row. But the store already keeps everything that's ever been in
it, so all a message needs is which moment. It's the same idea as sending someone a commit
rather than the files.

- **It's `history.SentVersions` in annotation-store**: the collection, the last history
  entry that's in it (`UpToEntry`), and who it's to. Its id is the message's, so messaging
  only keeps that it's there (`Attachments.InStore`).
- **It never changes.** Opening it works out the collection as it was at that entry, the
  way [going back](breakdown/version-control.md#sending-a-version) does. Edits, deletes, a
  rollback and deleting the collection all leave it alone.
- **It isn't a link to the collection.** Whoever it's to can open that version and nothing
  else: not what came before, and not what's there now. That's why it was a copy to begin
  with, as a link to the collection would change under them.
- **Adding it never leaves the store.** The rows are copied inside annotation-store, so it
  writes `Source` and `SourceRows` itself. For a whole collection that makes them proof,
  not what the viewer says.
- **Sent again after a failed try**, it's the same version if nothing's changed. If something
  has, it's a 409 and sending again sends it as it is now.
- **Messages from before this** still have their copies, and open and add as they did.

How much it saves is in [evaluation.md](evaluation.md#sending-a-whole-collection).

### How big a copy can be

This is for annotations, groups and counts, which are still copies. **There's no limit of our own.** It was 5MB, about 5,000 annotations, which turned out
too small for a real session: 27,000 annotations is 25MB, and a count can be 80MB. What's
left is Postgres' 256MB. Both requests, sending here and adding through annotation-store's
import, stop at 512MB, since JSON can be up to twice what it's stored as. Both do one over
8MB at a time (`BigUploads.cs`), and the rest wait. Azure's containers can't hold that
much: with the memory they have, a 60MB message and a 60MB import went through and 120MB of
either didn't. It's a 500, nothing's saved, and everyone else carries on. Six 30MB ones in
a row were fine, so send it in parts there. Azure's only for testing, so it's left. Two
costs:

- **Every one is another copy**, kept until the conversation's deleted, so sending a big
  group to five people stores it five times.
- **It's all held in memory** while it's sent or added, several times its size. Opened, it
  goes straight from the database to the browser.

## Where it came from

The part that matters for the dissertation. Adding something sent makes a change set
in the usual way, and says where it came from:

- **`history.ChangeSets` has a nullable `Source`** (`jsonb`): who sent it, the message, the
  collection, what it was called and how many of each it added. **`SourceRows`** beside it
  has which row each new one was copied from. Apart, since that's two ids a row and the
  History list reads `Source` for every line.
- **For a copy, annotation-store can't check it**, since messages are another service's.
  It's what the adder's viewer read from the message, held only to the rows being in that
  import. So it's a record of where something came from, not proof. For a whole collection
  the store has the version it came from, and writes it itself.
- **Rows get new ids and the adder as `CreatedBy`**, as an import does. The original
  author is in `Source`.
- **`What` is `add from message`**, so the History tab says "Added 12 annotations from
  Alice", and opening it links to what it came from if you've access to that too.
- **Adding twice** adds them twice, since someone may have changed the first lot. The
  button says when you last added it, per person, since everyone in a session's chat can
  add the same thing.

So a copy between collections has a recorded parent, which is what a merge needs, and
a real answer for the write-up on personal collections as branches.

## messaging's data

```mermaid
erDiagram

    Conversations {
        Id uuid PK "not null"
        Kind text "not null"
        Created timestamp_with_time_zone "not null"
        SessionId uuid "null"
        UserA text "null"
        UserB text "null"
    }

    ConversationReads {
        ConversationId uuid PK "not null"
        UserId text PK "not null"
        Hidden boolean "not null"
        LastRead timestamp_with_time_zone "null"
    }

    Messages {
        Id uuid PK "not null"
        ConversationId uuid FK "not null"
        FromUserId text "not null"
        FromName text "not null"
        Body text "not null"
        Sent timestamp_with_time_zone "not null"
    }

    Attachments {
        MessageId uuid PK "not null"
        Kind text "not null"
        SlideId text "null"
        SourceCollectionId uuid "null"
        Name text "not null"
        InviteCode text "null"
        Payload jsonb "null"
        Bytes integer "not null"
        InStore boolean "not null"
    }

    AttachmentAdds {
        MessageId uuid PK "not null"
        UserId text PK "not null"
        LastAdded timestamp_with_time_zone "not null"
    }

    Attachments ||--o{ AttachmentAdds : "AttachmentAdds(MessageId) -> Attachments(MessageId)"
    Conversations ||--o{ Messages : "Messages(ConversationId) -> Conversations(Id)"
    Conversations ||--o{ ConversationReads : "ConversationReads(ConversationId) -> Conversations(Id)"
    Messages ||--o| Attachments : "Attachments(MessageId) -> Messages(Id)"
```

- **`Kind`** is `direct` or `session`. A direct one has `UserA` and `UserB`, in a fixed
  order with a unique index, so two people only ever have one conversation. A session's
  has `SessionId`, also unique, which is annotation-store's collection id and not a
  foreign key, since that's a different database.
- **`Hidden`** is someone deleting a direct conversation for themselves. Its rows go once
  both have. A host deleting a session's chat removes it for everyone.
- **`Messages.Id`** comes from the viewer, so sending again after a dropped connection
  doesn't send twice.
- **`Attachments.InStore`** is a whole collection, which has no `Payload`.
- **User ids are Keycloak's**, not foreign keys, the same as annotation-store.

## API

| Call                                           | What it does                                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /conversations`                           | Your direct ones, newest first, with the last message and how many are unread                                                                                |
| `GET /sessions/{id}/conversation`              | A session's chat, if you're in the session                                                                                                                   |
| `DELETE /conversations/{id}`                   | Hides a direct one for you, or removes a session's if you're the host                                                                                        |
| `GET /conversations/{id}/messages?skip=&take=` | A page of messages, newest first, without attachments' payloads                                                                                              |
| `POST /messages`                               | `{ id, toUserId or sessionId, body, attachment? }`. Finds or makes the conversation. 413 past what Postgres can hold, 403 if you're not in the session, 409 if it's ended                   |
| `GET /messages/{id}/attachment`                | The copy, only if you're in the conversation. Nothing but which one for a whole collection, which annotation-store has                                       |
| `POST /messages/{id}/added`                    | Records that it was added                                                                                                                                    |
| `POST /conversations/{id}/read`                | Marks it read up to `?messageId=`, the last one they've been shown, or up to now without it                                                                  |

Hub: `NotifyUser(userId, messageId)` on the presence hub and `NotifySession(messageId)`
on the slide hub, both sending `MessageWaiting`. Invites are messages, so the hub has no
part in them.

## In the viewer

- **A Messages tool on the toolbar**, with a badge for how many are unread. Guests don't
  get it.
- **An inbox in its panel**, solid so text isn't read over the slide. How it's laid out is your
  own setting, **Messages** under Preferences in the user panel (the `messagesView` preference,
  saved like the gallery view):
  - **Compact** (to start with): floating, or alone down a side, the list and the chat take turns,
    with a Conversations / Chat switch under the header.
  - **Expanded**: both at once - floating, the conversations beside the chat in a wider panel;
    down a side, which is only 20em, a rail of initials beside the chat.

  Along the top or bottom they always sit side by side, and the list can fold to a rail; sharing
  a side it's a rail. The pencil finds anyone with an account, and the chat of the session you're
  in sits at the bottom of the list while you're in one.
- **The Users tab** has a **Message** button on each person, which opens it on them. If
  you're hosting there's **Invite** too, for anyone not already in the session. It opens
  your conversation with them and sends the invite there straight away, without whatever's
  in the box. Nothing pops up on them, it's an unread message like any other, and they can
  be offline or on another slide. The preview says if it's for a slide they haven't got open.
- **A conversation** has its messages, a box to type in, and anything sent as a card with
  **Add to my collection**, or **Have a look** for an invite. You don't get those on your own.
- **Send** is where things are saved: on a row of the Saved tabs, a group of annotations or cell
  counts, what's picked on the Groups tab, and a collection. It asks who to, opens that conversation
  with it attached, and you can add words before it goes. The rows are read when it goes, and
  something over the limit is turned down before uploading.
- **Attach** by the box has everything that can be sent, for when you're already writing:
  the area you're looking at (where you are when you pick it), an annotation, a group of
  annotations, a cell count, a group of cell counts, everything in the collection you're in,
  slides with a tag, and if you're hosting an invite to your session. Annotations and counts
  are a searchable list, 8 at a time, read from the store's Saved pages, since a collection
  can have thousands. Groups and tags are searched by name. Something that can't be picked
  says why - no collection open yet, or no groups. What's picked is read when it goes, the
  same as Send. See `messages/attachable.ts` and `SendMenu.tsx`.
- **View** on a card takes the map to it and draws it in its own colours, without adding it to anything,
  so someone can see what they've been sent before deciding. **Stop showing** or shutting the
  panel takes it off. Not offered for something from another slide.
- **A small preview** on each card shows that part of the slide with what was sent drawn on it in
  its own colours, turned as it was seen, and pressing it does the same as **View**. It's drawn in the browser from
  the tiler's tiles, since the tiler can't render a region. It's fetched once the card's on screen,
  and anything over 1MB waits for **Preview**, so scrolling past doesn't download megabytes. It works
  for another slide's too, which is the one way to see those for now.
- **Right-click menus** on conversations, messages, cards and people in New message - see
  [Right-click menus](breakdown/image-viewer.md#right-click-menus). **Send** on an area or a tag
  passes on what was sent. An area says the slide it was picked on, even if you've moved since.
- **What's half written** in a chat, and what's attached to it, is still there after looking at
  another or sending something on. Closing the panel clears it.
- **A toast** says who it's from if a message arrives with the panel shut.
- **The word filter** (`censorText`) runs over messages and names as they're shown. Clinical
  words are left alone - see the [README](../image-viewer/README.md#text-filter).

## What can go wrong

| What                                            | What happens                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| The hub's down                                  | Saved anyway, and it turns up on their next load                                   |
| messaging is down                               | The panel says so. Everything else works, since nothing depends on it              |
| annotation-store is down                        | Direct messages still work. Session chat says it can't check you're in the session |
| Taken out of a session mid-chat                 | The next read or send is a 403, and the tab closes                                 |
| Sent twice after a dropped connection           | The same id, so one message                                                        |
| A link's stopped or run out before they open it | The invite preview already says so                                                 |
| The session ended                               | The same                                                                           |
| They've lost access to what was sent            | They can still open it. That's a choice - see [ethics.md](ethics.md#sent-copies)   |
| The collection's changed or deleted since       | It opens as it was when it was sent                                                |
| A row sent from another slide                   | Adds to their collection for that slide, and says they can't see it from here      |
| Someone's deleted in Keycloak                   | Their messages stay, under the name they had then                                  |

## Building it

Each is its own piece, and useful without the next. All built.

1. **messaging service and text messages** - `messaging/` with its own database, tests,
   CI and Dockerfile, in `run_all.py` and `docker-compose.yml`. Users tab and the panel.
   A few days.
2. **Invites as messages** - works offline, and `InviteUser` went. An afternoon.
3. **Sending annotations and groups** - the copy, the limit, Add to my collection. A few
   days.
4. **Where it came from** - `Source`, migration, the History tab showing it. A day or two.
5. **Session chat** - the membership check, `NotifySession`, the Chat tab. A few days.
6. **Cell counts and whole collections** - mostly the size limit. A day.
7. **Whole collections as a point in their history** - `SentVersions`, instead of the copy.

Tests with each: access (only the two people can read a direct conversation, and only people
in a session can read its chat, including straight after being taken out), a big attachment, sending
twice, an ended session being read only, adding a copy keeps nothing of the sender's access,
and `Source` surviving a rollback.

## Decisions

| Decision                                | Picked                                          | Why                                                                                                                                                                                                                                    |
| --------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Its own service, or in annotation-store | Its own, under `messaging/`                     | A separate concern that shares no data, and the reasons a history service was [ruled out](breakdown/version-control.md#why-not-a-separate-service) don't apply. It's a fifth service to run, deploy and cost in [azure.md](azure.md)   |
| A copy, or a live link                  | A copy, or for a whole collection a point in its history | A live link would need per row access annotation-store doesn't have, and it would change under them. A point in the history doesn't change either, without copying anything. Both give a recorded parent for the write-up |
| One to one, or session chat too         | Both                                            | One to one comes first, since session chat builds on it                                                                                                                                                                                |
| How long things are kept                | Until someone deletes the conversation, for now | Test data only until there's a retention rule. Notes and shapes may describe patient slides, and a sent copy outlives losing access to the original, so it needs sorting before any real data - see [ethics.md](ethics.md#sent-copies) |

Still open:

- **Viewers in session chat.** Drafted as able to write. Worth a second look if view only is
  meant to mean silent.

Left out on purpose: group chats beyond sessions, attachments other than these, read receipts
shown to the sender, blocking people, and guests using any of it.
