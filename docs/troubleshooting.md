# Troubleshooting

What to check when something won't start, or starts and looks wrong. Find what
you're seeing, then what's usually behind it. Setting up a new machine is in
[SETUP.md](../SETUP.md).

## Contents

1. [First look](#1-first-look)
2. [Starting up](#2-starting-up)
3. [Signing in](#3-signing-in)
4. [Slides](#4-slides)
5. [Saving and history](#5-saving-and-history)
6. [Working together](#6-working-together)
7. [From another machine](#7-from-another-machine)
8. [Docker](#8-docker)

## 1. First look

`python scripts/run_all.py` starts whatever isn't running and says which
services are up. It leaves alone anything already on a port, so it's safe to run
with half of it going. `--network` shows the same as a live table.

| In the viewer                                       | What's down      | Port |
| --------------------------------------------------- | ---------------- | ---- |
| **Couldn't sign in**                                | Keycloak         | 8080 |
| **Couldn't reach the tile server**                  | tiler            | 5095 |
| **Couldn't reach the annotation store**             | annotation-store | 5252 |
| **Offline** or **Reconnecting…** top left           | realtime-hub     | 5180 |
| **Can't reach messaging.** in the Messages panel    | messaging        | 5260 |

If a slide won't open for another reason, it says which over the slide, with **Try
again**. "Couldn't show" is something wrong in the browser, not the tiler.

The viewer keeps going without the hub or messaging. The hub reconnects by
itself once it's back.

## 2. Starting up

**annotation-store or messaging stops straight away with "The ConnectionString
property has not been initialized".** It has no `.env`, or was started from
another folder: each reads `.env` from the folder it's run in. Copy
`.env.example` to `.env` in that service's folder, put your Postgres password
in, and run it from there.

**It stops with "password authentication failed".** The password in `.env` isn't
the one Postgres was installed with. A connection string set in the terminal
doesn't help, because `.env` wins over it.

**Nothing's on port 5432.** Postgres isn't running. It's a Windows service
called `postgresql-x64-17`.

**A port's already in use.** Usually the same service in another terminal, or in
Docker. See what has it, 5252 here:

```powershell
Get-NetTCPConnection -LocalPort 5252 -State Listen | ForEach-Object { Get-Process -Id $_.OwningProcess }
```

**The viewer can't find a package after pulling.** Run `npm install` in
`image-viewer/`, then start it again.

## 3. Signing in

**The browser says the connection isn't private.** Expected, once per browser:
the dev server signs its own certificate. Carry on past it, or use
`npm run dev:http` on this machine, which serves http://localhost:5174 with no
certificate.

**"Couldn't sign in".** Keycloak isn't up yet. It opens its port well before it's
ready, so give it a minute and press **Try again**. If it never comes up, check
Docker is running.

**Everyone offline on the Users tab says Offline, not when they were last
online.** This Keycloak was made before it saved sign-ins. Run
`./auth/add-realtime-hub-client.sh` from Git Bash. It only counts from then on, so
people show up as they next sign in.

**A change to `auth/realm/diss-realm.json` does nothing.** It's only read the
first time Keycloak starts. See [auth/README.md](../auth/README.md#realm).

**The Users tab says "Couldn't load everyone - showing who's online", or
deactivating an account fails.** This Keycloak was made
before the hub had its own clients. From Git Bash in the repo root, with Keycloak
running:

```bash
./auth/add-realtime-hub-client.sh
./auth/add-account-deactivation-client.sh
```

**There's no way to make an account.** Same cause, and
`./auth/allow-sign-up.sh` fixes it. On Azure it's on purpose: an admin makes
accounts there.

## 4. Slides

**A slide isn't in the gallery.** Look at what the tiler said when it started.
"Leaving out slide 003: … is a Git LFS pointer, not the picture" means the
repo was cloned without Git LFS, so there's a small text file where the slide
should be:

```powershell
git lfs install
git lfs pull
```

Then restart the tiler, which looks for slides when it starts.

**The tiler won't start and names a volume.** A volume that's set up wrong stops it
on purpose, and the message says which file. See
[tiler/README.md](../tiler/README.md#volumes).

**The slide's black, blank or slow.** Check the browser is using the graphics
card: `chrome://gpu` should say WebGL is hardware accelerated. What it's like
without one is in [evaluation.md](evaluation.md#no-usable-gpu).

## 5. Saving and history

**Something you drew went away again.** Things show before they're saved, and
come off if the save fails, with a message saying so. Check annotation-store is up
and that you can edit in the session.

**You can look but not change anything.** You're view only. Guests always are, and so
is anyone who joined once the session had as many editors as it lets in. The
host can change it. In an ended session nobody can change anything.

**A preference goes back to what it was.** annotation-store only takes the settings
it knows, so one started before a new setting was added turns it down. Restart it.

**Names are the old ones.** They catch up the next time that person uses the
viewer, not the moment they change it.

## 6. Working together

**Two people can't see each other.** Being on the same slide isn't enough: they have to
be in the same session. Check both names are in the row top left.

**A guest gets turned away.** Guest passes last a few hours at most, and stop with
the session. If it's every guest, the hub and annotation-store have different
`GuestTokens:SigningKey` values: the hub signs the pass and the store checks it.

**Everyone dropped at once.** realtime-hub was restarted. Rooms are only in its
memory, so a shared count that wasn't finished is gone. What was saved isn't.

**It's running as two copies.** It can't. Each would have its own rooms, so people
in the same session wouldn't see each other.

## 7. From another machine

Give them the "Other machines" address that `run_all.py` prints. Only port 5173 has to
be reachable.

**The page won't open at all.** Windows Firewall may be blocking Node.js, or the
viewer was started with `npm run dev:http`, which is for this machine only.

**It opens but won't sign in.** The address has to be `https://`. Signing in uses
the browser's crypto, which browsers only allow on https or localhost.

**It's slow to open.** The dev server sends 17 MB in hundreds of files.
`python scripts/run_all.py --share` serves a built one, about 0.5 MB.

## 8. Docker

**Keycloak won't start because the name's taken.** `auth/` and the root
`docker-compose.yml` both call it `diss-keycloak`. Take down the one you're not using:

```bash
docker compose -f auth/docker-compose.yml down
```

**Everything you'd saved is missing.** The containers have their own databases,
separate from the Postgres on your machine and from the `auth/` stack. It's still in
whichever one you were using.

**A service has old code in it.** `docker compose up -d` doesn't rebuild. Add `--build`.

To see what a container's saying:

```bash
docker compose logs -f annotation-store
```
