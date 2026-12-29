# How it all fits together

This is a web viewer for whole-slide pathology images, where several people
can look at the same slide, draw on it and count cells at the same time.
Every change is kept as history, so work can be traced and put back.

You need an account to use it, or an invite link from someone who has one.
Your own work on a slide is a personal collection. Working with other people
happens in a session, which is a collection with members and roles.

This page is the whole system in one go. The detail is in the
[breakdowns](#10-where-to-read-next), and each section links to its own.

## Contents

1. [The pieces](#1-the-pieces)
2. [What each one does](#2-what-each-one-does)
3. [Drawing a shape while someone watches](#3-drawing-a-shape-while-someone-watches)
4. [Two people changing the same thing](#4-two-people-changing-the-same-thing)
5. [Signing in](#5-signing-in)
6. [Joining a session from an invite](#6-joining-a-session-from-an-invite)
7. [What's kept where](#7-whats-kept-where)
8. [How it runs](#8-how-it-runs)
9. [The main decisions](#9-the-main-decisions)
10. [Where to read next](#10-where-to-read-next)

## 1. The pieces

This is how it runs on one machine. On Azure there's no Vite proxy, and the
viewer calls each service at its own address - see [section 8](#8-how-it-runs).

```mermaid
flowchart TB
  V["Viewer<br/>React + OpenLayers, in the browser"]
  P["Vite dev server and proxy<br/>port 5173"]
  T["tiler<br/>port 5095"]
  S["annotation-store<br/>port 5252"]
  H["realtime-hub<br/>port 5180"]
  M["messaging<br/>port 5260"]
  K["Keycloak<br/>port 8080"]
  F[("Slide files")]
  SD[("Postgres<br/>annotationstore")]
  MD[("Postgres<br/>messaging")]
  KD[("Postgres<br/>keycloak")]
  G["Grafana<br/>port 3000, OTLP on 4317"]

  V <-->|"HTTPS and WebSocket"| P
  P -->|"/tiler"| T
  P -->|"/store"| S
  P <-->|"/hub, SignalR"| H
  P -->|"/messaging"| M
  P -->|"/auth"| K
  T --> F
  S --> SD
  M --> MD
  K --> KD
  H -->|"roles and guest invites"| S
  M -->|"who's in a session"| S
  H -->|"user list, turning an account off"| K
  S -.->|"signing keys"| K
  H -.->|"signing keys"| K
  M -.->|"signing keys"| K
  T -.->|"telemetry"| G
  S -.-> G
  H -.-> G
  M -.-> G
```

Two things here are easy to get wrong:

- **annotation-store never talks to the hub.** The viewer tells the hub about
  a change, and separately saves it to annotation-store. The hub only passes
  it on.
- **The services hardly call each other.** The hub and messaging both ask
  annotation-store who's in a session, and the hub asks it about guest
  invites. The hub also uses Keycloak's admin API. That's all of it.

## 2. What each one does

| Piece                | Does                                                                   | Stores                                          | Port                           | Calls                      |
| -------------------- | ---------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------ | -------------------------- |
| **Viewer**           | Everything you see - the map, drawing, counting, sessions, messages    | A few settings and your sign-in, in the browser | 5173 (`dev:http` is 5174)      | All five below             |
| **tiler**            | Cuts slides into JPEG tiles, and says what slides there are            | Nothing - it only reads the slide files         | 5095                           | Nothing                    |
| **annotation-store** | Saves the work, decides who can see and change it, keeps the history   | Postgres `annotationstore`                      | 5252                           | Keycloak, for signing keys |
| **realtime-hub**     | Passes live changes round a session, says who's online, lets guests in | Nothing on disk - rooms are in memory           | 5180                           | annotation-store, Keycloak |
| **messaging**        | Direct messages and session chat, with work attached                   | Postgres `messaging`                            | 5260                           | annotation-store, Keycloak |
| **Keycloak**         | Accounts, signing in, access tokens                                    | Postgres `keycloak`                             | 8080                           | Nothing of ours            |
| **Grafana**          | Traces, metrics and logs from the four .NET services. Optional         | Its own telemetry                               | 3000, and 4317 for what's sent | Nothing of ours            |

What happens when one is down:

| Down                 | What you notice                                                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **tiler**            | No slide - the map says it couldn't reach the tile server, and so does the gallery                                                                                                             |
| **annotation-store** | Nothing loads or saves, and a shape you draw is taken back off with an error. Nobody can join a session's room or come in as a guest, and session chat answers 503. Direct messages still work |
| **realtime-hub**     | The panel says Offline and keeps retrying. Drawing and saving carry on. Once it's back, the viewer loads what it missed. New guests can't get in                                               |
| **messaging**        | The Messages tab says it can't reach it. Everything else works                                                                                                                                 |
| **Keycloak**         | Nobody new can sign in, and tokens can't be renewed. The hub keeps using the last user list it had                                                                                             |
| **Grafana**          | Nothing. Telemetry is sent in the background                                                                                                                                                   |

## 3. Drawing a shape while someone watches

Alice and Bob are in the same session. Alice draws, and Bob sees it grow.

```mermaid
sequenceDiagram
  participant A as Alice's viewer
  participant H as realtime-hub
  participant B as Bob's viewer
  participant S as annotation-store
  participant D as Postgres
  loop while Alice draws, at most every 100 ms
    A->>H: UpdateSketch
    H->>B: SketchUpdated
  end
  Note over A: Alice names it and saves
  A->>A: shows it as saved
  A->>H: SendAnnotationOp, create
  H->>H: checks Alice can edit, stamps it
  H->>B: AnnotationOp
  Note over B: Bob sees the shape, often before it's stored
  A->>S: POST /annotations
  A->>H: ClearSketch
  H->>B: SketchUpdated, empty
  S->>S: checks Alice's role
  S->>D: the row and its history entry, one transaction
  alt saved
    S-->>A: 201
  else turned down, or no answer
    S-->>A: error
    A->>A: takes it back off, shows an error
    A->>H: SendAnnotationOp, delete
    H->>B: AnnotationOp
  end
```

- **It's shown and sent before it's saved**, to keep the delay down. The cost
  is that Bob can briefly see a shape that's then refused.
- **The store works out who made it** from the token, not from what the
  viewer sent.
- **The history isn't optional.** It's written from what the database is
  about to change, so no endpoint can forget it.
- **A sketch is never saved.** With quick draw on, there's no naming step and
  it saves as soon as you finish the shape.
- **Bob only gets this while connected.** After a dropped connection, Bob's
  viewer loads the collection again on rejoining.

More in [realtime-hub](breakdown/realtime-hub.md#6-drawing-an-annotation) and
[image-viewer](breakdown/image-viewer.md#10-saving---optimistic-writes).

## 4. Two people changing the same thing

The host picks what happens when they start a session. The viewer calls the
two choices "Last change wins" and "First change wins". A personal collection
is one person, so it's always the first of those.

A save sends what it thinks the field is now, as well as what it should be.
If the stored value has moved on, someone else got there first:

```mermaid
sequenceDiagram
  participant A as Alice's viewer
  participant S as annotation-store
  participant B as Bob's viewer
  Note over A,B: both see a red shape
  B->>S: blue, was red
  S-->>B: 200
  A->>S: green, was red
  Note over S: it's blue now, not red
  alt Last change wins
    S-->>A: 200, and it's green
    Note over B: Bob's blue is gone, but still in the history
  else First change wins
    S-->>A: 409, it's blue and Bob changed it
    Note over A: Use mine, or Keep theirs
  end
```

| What's changed                                           | Last change wins                 | First change wins                     |
| -------------------------------------------------------- | -------------------------------- | ------------------------------------- |
| An annotation's colour or group, a group's name or notes | The later save replaces it       | The second person picks which to keep |
| When others are told                                     | Straight away, before it's saved | Only once it's saved                  |
| Labels and notes on annotations and counts               | Merged as you type               | Merged as you type                    |
| Deletes                                                  | Not checked                      | Not checked                           |

Labels and notes are shared with Yjs through the hub, so two people can type
in the same box. Each viewer saves its own person's typing. If the stored
text has changed since, the store turns the save down and the viewer works it
out again, without asking anyone.

More in [version-control](breakdown/version-control.md#8-two-people-changing-the-same-thing),
and what was measured is in
[evaluation](evaluation.md#two-people-changing-the-same-thing).

## 5. Signing in

The viewer sends you to Keycloak, and gets an access token back using the
authorisation code flow with PKCE. It's kept in the tab's session storage, so
two tabs can be two people, and it's renewed before it runs out.

Each service then checks the token itself, without asking anyone per request:

- **The signature**, against the realm's own keys, which it gets from
  Keycloak.
- **The audience** has to be `diss-api`.
- **The issuer** only has to end in `/realms/diss`. It follows whatever
  address the browser used, so the rest of it can't be fixed.

| Service              | Keycloak token                                                                   | Guest token                            |
| -------------------- | -------------------------------------------------------------------------------- | -------------------------------------- |
| **annotation-store** | Needed on everything, apart from looking up a guest invite                       | A few reads, for one session           |
| **realtime-hub**     | Needed on both hubs, in the address, as browsers can't set a WebSocket's headers | Only the session hub, always view only |
| **messaging**        | Needed on everything                                                             | Not accepted                           |
| **tiler**            | Not checked - it has no sign-in, so anything it serves is open                   | Not checked                            |

Keycloak only says who you are. What you can do in a collection - owner,
editor or viewer - is annotation-store's to say, and the hub and messaging ask
it with your own token.

**Guests** have no Keycloak account. The hub makes them a token, signed with a
key it shares with annotation-store. It holds a random id and one session,
never a name, and lasts until the invite runs out or four hours, whichever is
sooner. There's no renewing it.

More in [auth](breakdown/auth.md) and [guests](guests.md).

## 6. Joining a session from an invite

An invite is a link with `?invite=` and a random code in it. It has a role and
an expiry, and the host can stop it.

```mermaid
flowchart TD
  L["Open the link"] --> Q{"Signed in?"}
  Q -->|"yes"| G
  Q -->|"no"| C{"Sign in, or<br/>join as a guest?"}
  C -->|"sign in"| K["Keycloak, then back<br/>to the same link"] --> G
  G["Shows who invited you,<br/>the slide and your role"] --> A["POST /invites/code/accept<br/>to annotation-store"]
  A --> R["You're a member, with the<br/>invite's role or view only"]
  R --> J["JoinSession on the hub,<br/>which asks annotation-store<br/>for your role"]
  C -->|"guest"| N["Type a name"] --> P["POST /guests on the hub,<br/>which asks annotation-store<br/>if the invite is open"]
  P --> T["Guest token for<br/>that one session"]
  T --> JG["JoinAsGuest on the hub,<br/>view only"]
  J --> Room["In the session's room"]
  JG --> Room
```

- **A session only lets so many people in as editors** - six unless the host
  picks another number when starting it, the host included. After that an
  edit link joins you view only. The host can still make anyone an editor.
- **Opening a link again never moves you down.** You keep the higher role.
- **An ended session has no room**, so nobody can join it live.
- **A guest isn't added as a member.** They only exist in the hub's room.

More in [annotation-store](breakdown/annotation-store.md#6-invite-links) and
[realtime-hub](breakdown/realtime-hub.md#5-joining-a-session).

## 7. What's kept where

| Where                          | What                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Postgres `annotationstore`** | Annotations, cell counts and their regions, groups, adjustment presets, collections, members, invites, slide tags, your viewer settings, and the history with its snapshots |
| **Postgres `messaging`**       | Conversations, messages, what was attached, and who's read what                                                                                                            |
| **Postgres `keycloak`**        | Accounts and the realm                                                                                                                                                     |
| **Slide files**                | The images themselves. The tiler never writes to them                                                                                                                      |
| **The hub's memory**           | Who's online and where, everyone's view, sketches, open text boxes, counts in progress. A room goes when the last person leaves                                            |
| **The browser tab**            | Your token, which session you're in, a guest's pass and name                                                                                                               |
| **The browser**                | Some viewer settings                                                                                                                                                       |

An attachment in a message is a copy, so it doesn't change when the original
does.

These are never saved to a database:

- Where people are looking, and shapes while they're being drawn.
- A guest's name. It's in their tab and the hub's room, and the hub keeps it
  out of its logs.

An invite's code is saved on the invite, and with a message it's sent in, but
never in the history, since the code is what lets people in.

More in [annotation-store](breakdown/annotation-store.md#3-the-data-model),
[messaging](messaging.md#messagings-data) and [ethics](ethics.md).

## 8. How it runs

- **On your machine.** `python scripts/run_all.py` starts everything -
  Keycloak in Docker, the .NET services with `dotnet`, the viewer with npm.
  The Vite dev server passes each path on to its service, so other machines
  only need port 5173. See [SETUP.md](../SETUP.md).
- **In Docker.** `docker compose up -d --build` runs everything behind the
  viewer on the same ports, with a Postgres each for annotation-store,
  messaging and Keycloak. The viewer still runs with `npm run dev`. Grafana
  is a separate stack in `dashboard/`.
- **On Azure.** The viewer is a Static Web App, and the tiler,
  annotation-store, realtime-hub, messaging and Keycloak are Container Apps.
  The three databases share one Postgres server, and slides are on an Azure
  Files share. There's no Grafana - traces and logs go to Application
  Insights. `python infra/deploy.py` deploys all of it. The `deploy`
  GitHub workflow does one service or all of them, run by hand, once its
  Azure permissions are set up.

Only one copy of each service runs on Azure. The hub keeps its rooms in
memory, so people on two copies wouldn't see each other, and the two .NET
services with a database update it when they start.

More in [azure](azure.md) and [infra](../infra/README.md).

## 9. The main decisions

| Decision                                                 | Why                                                                                    | Argued in                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Show and send a change before it's saved                 | Waiting for the save would add its delay to everything others see                      | [image-viewer](breakdown/image-viewer.md#10-saving---optimistic-writes)              |
| A separate hub that saves nothing                        | It can be moved or reused, and annotation-store stays the only truth                   | [libraries](libraries.md#where-its-at)                                               |
| Yjs for text, plain changes for everything else          | People collide in text boxes, and rarely on the same shape                             | [libraries](libraries.md#where-its-at)                                               |
| The host picks the edit policy                           | A colour can only have one value, so one person's has to go                            | [version-control](breakdown/version-control.md#8-two-people-changing-the-same-thing) |
| History inside annotation-store, in the same transaction | On its own it could drift from the data, and would need its own copy of who can see it | [version-control](breakdown/version-control.md#why-not-a-separate-service)           |
| Messaging as its own service                             | It shares no data with the annotations                                                 | [messaging](messaging.md#decisions)                                                  |
| Keycloak says who, annotation-store says what            | Roles belong to a collection, not to an account                                        | [auth](breakdown/auth.md#8-who-you-are-vs-what-you-can-do)                           |
| One address for everything locally                       | Other machines only need one port open                                                 | [auth](breakdown/auth.md#6-one-address-for-everything)                               |
| Guests are view only, and their name is never stored     | Less personal data to look after                                                       | [ethics](ethics.md#guests-names)                                                     |
| Our own WebGL layer for annotations                      | OpenLayers' one slowed down at 10,000 and more                                         | [rendering](rendering.md#our-own-webgl-layer---2026-12-09)                           |
| Container Apps, made with Terraform                      | The tiler runs on Linux, and there's a dry run before anything's made                  | [azure](azure.md#decisions-so-far)                                                   |

## 10. Where to read next

- **To run it** - [SETUP.md](../SETUP.md).
- **How one part works** - the breakdowns for the
  [image-viewer](breakdown/image-viewer.md), [tiler](breakdown/tiler.md),
  [annotation-store](breakdown/annotation-store.md),
  [realtime-hub](breakdown/realtime-hub.md), [auth](breakdown/auth.md),
  [version control](breakdown/version-control.md),
  [dashboard](breakdown/dashboard.md) and [scripts](breakdown/scripts.md).
  Messaging's is [messaging.md](messaging.md).
- **What was measured** - [evaluation](evaluation.md),
  [rendering](rendering.md) and [timing](timing.md).
- **Why it's like this** - [thought process](thought-process.md),
  [background](background.md) and [comparison](comparison.md) with QuPath and
  HALO.
- **What's left** - [todo](todo.md).
