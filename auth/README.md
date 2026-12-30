# auth

[![auth](https://github.com/ewanhmack05/Diss-Project/actions/workflows/auth.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/auth.yml)

Keycloak for sign-in, run locally in Docker. See
[docs/auth.md](../docs/auth.md) for why Keycloak and how it connects to the
rest.

## Running

```bash
cd auth/
docker compose up -d
```

First start takes a minute (it pulls the images and imports the realm).
Keycloak brings its own Postgres container, so nothing needs setting up on
the machine's Postgres.

- Admin console: http://localhost:8080/auth/admin - `admin` / `admin`, on this
  machine only. For another password, set `KEYCLOAK_ADMIN_PASSWORD` before the
  first start - after that it's whatever it was, and changed in the console. The
  scripts here, in `scripts/` and in `playback/` read the same variable.
- The viewer reaches it through its own server at `/auth`, so other
  machines only need the viewer's port. Only signing in to the `diss` realm goes
  through (`image-viewer/keycloakPaths.ts`), not the admin console or the
  `master` realm.
- The dev accounts' passwords are in this repo, so anyone the viewer's shared
  with can sign in as them.

## Data

Keycloak keeps users, sessions and the realm in its own Postgres database, in the
`keycloak-db` container, with tables of its own that nothing here reads or changes.
Everything goes through tokens and its admin API.

Other services only keep a user's Keycloak id and a copy of their name:

| Where            | What                                                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| annotation-store | `UserId`, `CreatedById` and similar are the token's `sub`. `DisplayName`, `CreatedByName` and `UserName` are their name, brought up to date when they next turn up under a new one - see its [schema](../annotation-store/README.md#schema) |
| messaging        | `FromUserId` and similar are the `sub`, and `FromName` is their name, kept up to date the same way                                                                                                        |
| realtime-hub     | Nothing saved - who's connected is in memory, and it asks Keycloak for the list of everyone                                                                                                               |

So renaming someone in Keycloak changes what old rows say the next time they use the
viewer, not straight away (`Auth/NameCatchUp.cs` in annotation-store and messaging).
Deleting them leaves ids that nothing can look up.

## Realm

`realm/diss-realm.json` is imported the first time Keycloak starts, and
skipped after that while the realm exists. To pick up changes to the file,
delete the realm in the admin console (or `docker compose down -v`) and
start it again.

- **Realm:** `diss`
- **Client:** `image-viewer` - public, sign-in with PKCE. Its redirect
  address is relative (`/*`), so it works from localhost, the LAN or the VPN
  without listing each address. Access tokens carry the audience `diss-api`,
  which annotation-store and the realtime hub check for.
- **Client:** `realtime-hub` - confidential, no sign-in of its own. Its
  service account only has `view-users` and `view-events`, which
  realtime-hub uses to list everyone for the viewer's Users tab, and say
  when they were last online. The secret is a dev one,
  `realtime-hub-dev-secret`, also in realtime-hub's
  `appsettings.Development.json`.
  An older Keycloak won't have it - see
  [Adding the realtime-hub client](#adding-the-realtime-hub-client).
- **Client:** `account-deactivation` - confidential, no sign-in of its own.
  Its service account has `manage-users`, which realtime-hub uses for one
  thing only: turning off the account of whoever asks, from the User
  panel (`POST /me/deactivate`). It's kept apart from `realtime-hub` so the
  token the Users tab uses can only ever view users and events. The secret is a dev
  one, `account-deactivation-dev-secret`, also in realtime-hub's
  `appsettings.Development.json`. An older Keycloak won't have it - see
  [Adding the account-deactivation client](#adding-the-account-deactivation-client).
- **Events:** sign-ins, sign-outs and token renewals are saved for 90 days
  (`eventsExpiration`, in seconds). Keycloak has no last online time of its
  own, and forgets a session when it ends, so the Users tab gets it from
  these. Each one also has the person's IP address. An older Keycloak doesn't
  save them - the same script turns them on.
- **Test users** (password `password` for all three):

| Username | Name        |
| -------- | ----------- |
| alice    | Alice Moore |
| bob      | Bob Hughes  |
| carol    | Carol Singh |

## Adding the realtime-hub client

`add-realtime-hub-client.sh` adds the `realtime-hub` client to a Keycloak
that already has the `diss` realm. It's needed once on any Keycloak first
started before that client was in `realm/diss-realm.json` - the realm
import is skipped while the realm exists, so it never picks the client up.
Without it, realtime-hub can't read the user list and the viewer's Users
tab only shows who's online.

It's also needed once on a Keycloak that has the client but was started
before events were in the realm. Without them, people the hub hasn't seen
leave since it started just say Offline.

Run it from the repo root while Keycloak is running - Git Bash
on Windows is fine:

```bash
./auth/add-realtime-hub-client.sh
```

It signs in to Keycloak's admin CLI inside the `diss-keycloak` container
as `admin` / `admin`, then:

- adds the `realtime-hub` client (confidential, service account on, no
  sign-in flows, secret `realtime-hub-dev-secret`) if it isn't there
- gives its service account `view-users` and `view-events` from
  `realm-management`, and nothing else
- turns on saving sign-ins, sign-outs and token renewals, for 90 days

Safe to run again - it skips the client if it's there, and adding a role
it already has does nothing. Both `docker compose` setups (this folder's
and the root one) name the container `diss-keycloak`, but they keep their
data in separate volumes, so each needs it once. For any other container
name, pass it: `./auth/add-realtime-hub-client.sh <container>`.

## Adding the account-deactivation client

`add-account-deactivation-client.sh` does the same for the
`account-deactivation` client: it adds the client (confidential, service
account on, no sign-in flows, secret `account-deactivation-dev-secret`) if
it isn't there, and gives its service account `manage-users` from
`realm-management`. Without it, Deactivate account on the User panel says
it couldn't reach Keycloak and nothing changes.

```bash
./auth/add-account-deactivation-client.sh
```

Safe to run again, and it takes a container name the same way.

To check it worked, the hub's dev endpoint should list everyone:

```bash
curl http://localhost:5180/users
```

Not needed on a fresh Keycloak (or after `docker compose down -v`) - the
import brings the client in.

## Making an account

The realm lets people make their own account (`registrationAllowed`), for
guests who want to edit - see [docs/guests.md](../docs/guests.md). The
viewer sends them straight to Keycloak's sign-up page (`prompt=create`), and
back to the invite link after.

A Keycloak that imported the realm before that was switched on needs it
once, while it's running:

```bash
./auth/allow-sign-up.sh
```

Same as above - one container name or the other, safe to run again, not
needed on a fresh Keycloak.
