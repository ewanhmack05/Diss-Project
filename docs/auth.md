# Auth

Signing in is Keycloak, and it's built: everything needs an account, apart from
looking at a session as a [guest](guests.md). This page is why Keycloak, and what
came of it. Setting it up is in [auth/README.md](../auth/README.md), and how it
works step by step in [the breakdown](breakdown/auth.md).

It went in early because accounts link up with collections: everyone has their
own, and works together in shared ones.

## Why Keycloak

Ory and authentik were on the list too - the first notes are in
[thought-process.md](thought-process.md#auth). It came down to **Keycloak** over Entra
External ID:

|                                              | Keycloak                                       | Entra External ID           |
| -------------------------------------------- | ---------------------------------------------- | --------------------------- |
| Local dev                                    | same container on this machine                 | always the cloud tenant     |
| Portability                                  | runs anywhere                                  | tied to Azure               |
| Invite list (first/last name, emails hidden) | admin REST API with a service account          | Microsoft Graph, more setup |
| Config as code                               | realm exported to JSON, imported on start      | portal clicks or scripts    |
| Cost                                         | its own container, plus a database in Postgres | free                        |
| Upkeep                                       | ours - upgrades, security patches              | none                        |

### The plan

Written before any of it was built, and all of it was. What's there now is under
[What's built](#whats-built).

1. **Viewer** - sign in with OIDC + PKCE (`oidc-client-ts`).
2. **annotation-store** - validates the token on each request (`AddJwtBearer`, pointed at the realm).
3. **Collections** - `PLACEHOLDER_USER_ID = '001'` becomes the Keycloak user's `sub`. `UserId` is already a string, so no schema change.
4. **Real-time hub** - WebSockets can't send the usual auth header, so the token goes in the query string.
5. **Guest links** - issued by our own hub, not Keycloak (see [thought-process.md](thought-process.md)).
6. **Shared collections** - need a membership table (`collection_id`, `user_id`, `role`) rather than a single owner column.

### Hosting it

- Needs its own database, not Keycloak's built-in H2.
- Java: starts in ~10-30s and uses 512 MB-1 GB, so keep one copy always running rather than scaling to zero.
- Behind a proxy it needs `KC_PROXY_HEADERS=xforwarded`, `KC_HOSTNAME`, and plain HTTP enabled.
- Run `kc.sh build` in the image so it starts faster.

### What's built

Keycloak is in, locally, and everything needs signing in.

- **Keycloak** runs in Docker from [auth/](../auth) - `docker compose up -d`.
  It has its own Postgres container rather than a second database on the
  machine's Postgres, so it needs no setup there. Realm `diss`, client
  `image-viewer`, test users alice / bob / carol.
- **One address for everything.** The viewer's dev server proxies `/auth`
  to Keycloak like it does the other services, and serves https (a
  self-signed certificate). Sign-in uses the browser's crypto, which only
  works on https or localhost, so without it nobody on the VPN could sign
  in. Keycloak follows the address the browser used, so the token's issuer
  is `https://<that address>:5173/auth/realms/diss` - the services accept
  any address as long as it's the `diss` realm and the signature checks out.
- **Viewer** - `oidc-client-ts`, sign-in with PKCE, tokens per tab so two
  tabs can be two people ("Switch user" in the User panel).
- **Your own account** - from the User panel's Account tab. Edit details
  changes your first and last name through Keycloak's Account REST API
  (`/auth/realms/diss/account`), with your own token - that needs the
  account roles from `default-roles-diss`, which every user gets. Change
  password goes to Keycloak's own password page (`kc_action:
  UPDATE_PASSWORD`) and back, so the viewer never sees a password; Keycloak
  asks for the current one first if you signed in a while ago. Names are
  copied onto what people save, and annotation-store and messaging bring
  those up to date the next time someone turns up under a new name (see
  `KnownNames` in their READMEs). Deactivate account turns your own account
  off through realtime-hub (`POST /me/deactivate`) - Keycloak won't let you
  do it yourself, so the hub does it with the `account-deactivation`
  client, and only ever to the account in your token. Nothing you made goes:
  it stays under your name, and the viewer marks you as deactivated in
  session member lists and Messages. An admin can turn it back on.
- **annotation-store** checks the token on every request (`AddJwtBearer`),
  with the audience `diss-api`.
- **Real-time hub** checks the same token, sent in the query string.
  Participants' names are their Keycloak names now, not "Guest xxxx".
- **Collections** - `UserId` is the Keycloak `sub`. Shared collections came
  in at the same time, since everyone having been `'001'` was the only
  reason collaborators saw each other's work after a reload: a
  `CollectionMembers` table (collection, user, role - owner / editor /
  viewer). Everyone has their own collection per slide, and people work
  together in sessions joined through invite links - see
  [thought-process.md](thought-process.md#collections).

### Invites

- Users list
  - The Collaboration tab has a Users tab listing everyone with an account in Keycloak - who's online first, with what they're doing, then everyone offline, with when they were last online
  - The host can invite anyone online on the same slide straight from it - they get a popup and see the invite before joining
  - The list comes from Keycloak's admin API, read by realtime-hub as the `realtime-hub` client, whose service account can only view users and events (see [auth/README.md](../auth/README.md#adding-the-realtime-hub-client))
- Generated link
  - The host makes a link in the Collaboration tab, e.g. https://localhost:5173/?invite=juyhsUFHC4gB
- Invite codes
  - The code is the part after `?invite=` (`juyhsUFHC4gB` above), shown on its own under the link
  - Working alone, anyone can type or paste it (or the whole link) into Join with a code in the Collaboration tab to join the session
