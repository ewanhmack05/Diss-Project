# Diss Project

Dissertation project on real-time collaboration around whole-slide image
annotation. Proof of concept, one collaborator for now.

```
image-viewer/      React + TypeScript + OpenLayers frontend. See image-viewer/README.md
tiler/              .NET tile server for .mrxs whole-slide images. See tiler/README.md
annotation-store/   .NET + Postgres backend for persisted annotations. See annotation-store/README.md
realtime-hub/       .NET SignalR hub - rooms per slide, live annotation ops and viewports. See realtime-hub/README.md
messaging/          .NET + Postgres service for messages, session chat and sending things. See messaging/README.md
auth/               Keycloak (Docker) - sign-in, with a realm and test users. See auth/README.md
dashboard/          Grafana (Docker) - load, timing and error stats for the services. See dashboard/README.md
scripts/            Dev scripts - stress-test data, SQL. See scripts/README.md
playback/           Records the viewer being used and saves the videos as MP4s. See playback/README.md
volume-prep/        Turns serial sections into one lined-up stack for the 3D view. See volume-prep/README.md
infra/              Terraform for Azure, and the script that deploys to it. See infra/README.md
docs/               How to use it, how it works, measurements and planning notes. Start with docs/overview.md
```

## CI and deploy

GitHub Actions in [.github/workflows](.github/workflows). Each folder has
its own workflow, run on a push to any branch that changes that folder (or
the workflow itself). They can also be run by hand from the Actions tab.

| Workflow                                                                                                                                                     | Runs                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [annotation-store](.github/workflows/annotation-store.yml), [realtime-hub](.github/workflows/realtime-hub.yml), [messaging](.github/workflows/messaging.yml) | `dotnet format` check, build with warnings as errors, xUnit tests, Docker build         |
| [tiler](.github/workflows/tiler.yml)                                                                                                                         | the same, with OpenSlide. No LFS, so real-slide tests skip                              |
| [image-viewer](.github/workflows/image-viewer.yml)                                                                                                           | `npm ci`, oxlint, vitest, `tsc -b` + Vite build                                         |
| [auth](.github/workflows/auth.yml)                                                                                                                           | shellcheck, compose check, realm has its clients, Keycloak starts and imports the realm |
| [dashboard](.github/workflows/dashboard.yml)                                                                                                                 | compose check, provisioning YAML and dashboard JSON parse                               |
| [scripts](.github/workflows/scripts.yml)                                                                                                                     | ruff, Python compiles                                                                   |
| [playback](.github/workflows/playback.yml)                                                                                                                   | `npm ci`, the recorder's tests. Recording itself stays local                            |
| [volume-prep](.github/workflows/volume-prep.yml)                                                                                                             | ruff, the tests. Converting and registering stay local                                  |
| [stack](.github/workflows/stack.yml)                                                                                                                         | root `docker-compose.yml` is valid                                                      |
| [infra](.github/workflows/infra.yml)                                                                                                                         | terraform format, validate and tests, ruff. Never touches Azure                         |

The three .NET workflows share their steps through
[dotnet.yml](.github/workflows/dotnet.yml), a reusable workflow that
never runs on its own, so it has no badge. The Docker build in
the test jobs is build only.

Nothing deploys on a push. [deploy](.github/workflows/deploy.yml) is run by hand
from the Actions tab, for one service or all of them, once the Azure
permissions are set up. Until then everything goes out with
`python infra/deploy.py` - see [infra/README.md](infra/README.md).

[![image-viewer](https://github.com/ewanhmack05/Diss-Project/actions/workflows/image-viewer.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/image-viewer.yml)
[![tiler](https://github.com/ewanhmack05/Diss-Project/actions/workflows/tiler.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/tiler.yml)
[![annotation-store](https://github.com/ewanhmack05/Diss-Project/actions/workflows/annotation-store.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/annotation-store.yml)
[![realtime-hub](https://github.com/ewanhmack05/Diss-Project/actions/workflows/realtime-hub.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/realtime-hub.yml)
[![messaging](https://github.com/ewanhmack05/Diss-Project/actions/workflows/messaging.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/messaging.yml)
[![auth](https://github.com/ewanhmack05/Diss-Project/actions/workflows/auth.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/auth.yml)
[![dashboard](https://github.com/ewanhmack05/Diss-Project/actions/workflows/dashboard.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/dashboard.yml)
[![scripts](https://github.com/ewanhmack05/Diss-Project/actions/workflows/scripts.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/scripts.yml)
[![playback](https://github.com/ewanhmack05/Diss-Project/actions/workflows/playback.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/playback.yml)
[![volume-prep](https://github.com/ewanhmack05/Diss-Project/actions/workflows/volume-prep.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/volume-prep.yml)
[![stack](https://github.com/ewanhmack05/Diss-Project/actions/workflows/stack.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/stack.yml)
[![infra](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml)

## Prerequisites

New machine? See [SETUP.md](SETUP.md) for installing .NET 10, Node.js,
Python, Docker, PostgreSQL, Git LFS, and recommended VS Code extensions.

## Running everything

One terminal, everything in it:

```bash
python scripts/run_all.py
```

Starts Keycloak, tiler, annotation-store, realtime-hub, messaging and the viewer, shows
their output together and stops them on Ctrl+C. `--network` shows each one's
port, data in and out, and hits instead. `--dashboard` adds Grafana,
`--docker` runs the backend in containers. See
[scripts/README.md](scripts/README.md#running-everything).

Something not starting? See
[docs/troubleshooting.md](docs/troubleshooting.md).

### By hand - a terminal each

```bash
cd auth/             # once - Keycloak keeps running in Docker after this
docker compose up -d

cd image-viewer/
npm run dev          # https://localhost:5173 - also reachable from other machines, see below

cd tiler/
dotnet build && dotnet run --urls http://localhost:5095

cd annotation-store/
dotnet build && dotnet run --urls http://localhost:5252

cd realtime-hub/     # optional - the viewer works without it, just not live
dotnet build && dotnet run --urls http://localhost:5180

cd messaging/        # optional - needs a .env, see messaging/README.md
dotnet build && dotnet run --urls http://localhost:5260
```

**Keycloak set up before the Users tab?** If your Keycloak was first started
before the `realtime-hub` client was added to the realm, run this once while
it's up, or the Users tab only shows who's online (it says "Couldn't load
everyone - showing who's online"):

```bash
./auth/add-realtime-hub-client.sh
```

A brand new Keycloak gets the client from the realm import and doesn't need
it. See [auth/README.md](auth/README.md#adding-the-realtime-hub-client).

### Or with Docker - 2 terminals

Everything behind the viewer runs in containers from the root
`docker-compose.yml` - Keycloak, the tiler, annotation-store and messaging
with a Postgres each, and the realtime hub - on the same ports as above, so
the viewer doesn't know the difference:

```bash
docker compose -f auth/docker-compose.yml down   # if the auth/ stack is up - this one includes it
docker compose up -d --build                     # first build takes a few minutes, mostly the slide

cd image-viewer/
npm run dev
```

`docker compose down` stops it. Its Keycloak, annotation-store and messaging keep
their data in their own Docker volumes, separate from the `auth/` stack and your
local Postgres - so annotations from one don't show in the other.

Optional: `cd dashboard/ && docker compose up -d` for load, timing and
error stats from the four .NET services at http://localhost:3000.
The services run the same without it.

Each service has its own README with more detail. `image-viewer` is wired
up to both `tiler` (loads a real slide by default) and `annotation-store`
(annotations persist to Postgres, scoped per slide).

Sign in with one of the test users in [auth/README.md](auth/README.md)
(`alice`, `bob` or `carol`, password `password`). The viewer uses a
self-signed certificate, so the browser warns once - sign-in needs https
anywhere but localhost.

To share it with another machine (LAN or VPN), they open
`https://<this machine's IP>:5173`. Only port 5173 needs to be reachable -
the Vite server proxies `/tiler`, `/store`, `/hub`, `/messaging` and `/auth` through to the
services on localhost (see `image-viewer/vite.config.ts`), so they stay off
the network and no firewall rules are needed for them. Keycloak's admin console
isn't proxied, and the containers only listen on this machine. `npm run dev` passes
`--host`, so Vite already listens on every interface - anyone who can reach the port
gets a dev server, so on a network you don't trust use `npm run dev:http`, which
only opens here. `vite preview` uses
the same proxy and port. Over slow wifi use
`python scripts/run_all.py --share`, which serves a built viewer - about
0.5 MB to open rather than 17 MB.

This is the base setup for the real-time collaboration - all of this is
rough work and to be taken as proof of concept.

## Documentation

New here? [Using the viewer](docs/using-the-viewer.md) is for the people using
it, [How it all fits together](docs/overview.md) is the whole system on one
page, and [Troubleshooting](docs/troubleshooting.md) is for when it won't start.
All of it can be read in the viewer too, from **Documentation** in the User
panel. The rest, by area, in [docs/](docs):

| Area                                       | What's in it                                                                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Auth](docs/auth.md)                       | why Keycloak, how signing in connects to the rest, accounts and invites                                                                                  |
| [Azure](docs/azure.md)                     | separate apps vs one VM, price tables, what has to change first                                                                                          |
| [Libraries](docs/libraries.md)             | Yjs / Automerge / Loro, the WebSocket (SignalR) hub, CRDT vs server-authoritative                                                                        |
| [Thought process](docs/thought-process.md) | how users connect, guest vs authenticated, host controls, navigation, auth                                                                               |
| [Guests](docs/guests.md)                   | joining without an account - the token, what's never saved, the name filter                                                                              |
| [Ethics](docs/ethics.md)                   | what's needed before real data or real people - approval, retention, what's personal                                                                     |
| [Rendering](docs/rendering.md)             | WebGPU question, what's on WebGL now, what the panning delay turned out to be                                                                            |
| [Timing](docs/timing.md)                   | what annotation-store's reads take, the 40ms the dev proxy adds, what would help                                                                         |
| [Accessibility](docs/accessibility.md)     | keyboard, contrast and browsers - what works, what doesn't, what hasn't been tried                                                                        |
| [Comparison](docs/comparison.md)           | against QuPath and HALO - what they have that this doesn't, and what this has that they don't                                                            |
| [Breakdowns](docs/breakdown)               | how each service works, plus [version control](docs/breakdown/version-control.md) across all of them - change sets, putting things back, the History tab |

### Data

All example slide data has been sourced from https://openslide.cs.cmu.edu/download/openslide-testdata/Mirax/

## Playback videos

Most, if not all Pull requests will have videos showing what has been added

To remake them, `cd playback && node record.js` with everything running saves
one MP4 per feature in `playback/videos/`. See [playback/README.md](playback/README.md).

All of them in one place: [the playlist](https://www.youtube.com/playlist?list=PLJ5hluEkJsLg).

One person, per part of the viewer:

| Signing in                                                                                          | Map navigation                                                                                          | Annotations                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [![Signing in](https://img.youtube.com/vi/oMp3sp8JLJ4/hqdefault.jpg)](https://youtu.be/oMp3sp8JLJ4) | [![Map navigation](https://img.youtube.com/vi/iLF-rKk9Elw/hqdefault.jpg)](https://youtu.be/iLF-rKk9Elw) | [![Annotations](https://img.youtube.com/vi/guR-X97zOIU/hqdefault.jpg)](https://youtu.be/guR-X97zOIU) |
| [Watch](https://youtu.be/oMp3sp8JLJ4)                                                               | [Watch](https://youtu.be/iLF-rKk9Elw)                                                                   | [Watch](https://youtu.be/guR-X97zOIU)                                                                |

| Annotation groups                                                                                          | Cell Counter                                                                                          | Rotation                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [![Annotation groups](https://img.youtube.com/vi/Gu4RAf3r_fw/hqdefault.jpg)](https://youtu.be/Gu4RAf3r_fw) | [![Cell Counter](https://img.youtube.com/vi/Q98UeVWBciE/hqdefault.jpg)](https://youtu.be/Q98UeVWBciE) | [![Rotation](https://img.youtube.com/vi/mhmj0b-bIkY/hqdefault.jpg)](https://youtu.be/mhmj0b-bIkY) |
| [Watch](https://youtu.be/Gu4RAf3r_fw)                                                                      | [Watch](https://youtu.be/Q98UeVWBciE)                                                                 | [Watch](https://youtu.be/mhmj0b-bIkY)                                                             |

| Ruler                                                                                          | Image Adjustments                                                                                          | Tab docking                                                                                          |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [![Ruler](https://img.youtube.com/vi/NOe85CuJPU8/hqdefault.jpg)](https://youtu.be/NOe85CuJPU8) | [![Image Adjustments](https://img.youtube.com/vi/5jnYVwugFS4/hqdefault.jpg)](https://youtu.be/5jnYVwugFS4) | [![Tab docking](https://img.youtube.com/vi/9Qyln1OU3EM/hqdefault.jpg)](https://youtu.be/9Qyln1OU3EM) |
| [Watch](https://youtu.be/NOe85CuJPU8)                                                          | [Watch](https://youtu.be/5jnYVwugFS4)                                                                      | [Watch](https://youtu.be/9Qyln1OU3EM)                                                                |

| Collections                                                                                          | History                                                                                          | Gallery                                                                                          |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [![Collections](https://img.youtube.com/vi/yQWMZNl5pSI/hqdefault.jpg)](https://youtu.be/yQWMZNl5pSI) | [![History](https://img.youtube.com/vi/tbZCod-o8-U/hqdefault.jpg)](https://youtu.be/tbZCod-o8-U) | [![Gallery](https://img.youtube.com/vi/xMDpCv8MbPk/hqdefault.jpg)](https://youtu.be/xMDpCv8MbPk) |
| [Watch](https://youtu.be/yQWMZNl5pSI)                                                                | [Watch](https://youtu.be/tbZCod-o8-U)                                                            | [Watch](https://youtu.be/xMDpCv8MbPk)                                                            |

Two people side by side, each screen showing what the other does live:

| Collaboration                                                                                          | Counting together                                                                                          |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| [![Collaboration](https://img.youtube.com/vi/Nycuogm4dnI/hqdefault.jpg)](https://youtu.be/Nycuogm4dnI) | [![Counting together](https://img.youtube.com/vi/EFAjKzoh0Ok/hqdefault.jpg)](https://youtu.be/EFAjKzoh0Ok) |
| [Watch](https://youtu.be/Nycuogm4dnI)                                                                  | [Watch](https://youtu.be/EFAjKzoh0Ok)                                                                      |

| Session admin                                                                                          | Guests                                                                                          |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| [![Session admin](https://img.youtube.com/vi/9Wq3UmFiga0/hqdefault.jpg)](https://youtu.be/9Wq3UmFiga0) | [![Guests](https://img.youtube.com/vi/HW5iUOAhO1A/hqdefault.jpg)](https://youtu.be/HW5iUOAhO1A) |
| [Watch](https://youtu.be/9Wq3UmFiga0)                                                                  | [Watch](https://youtu.be/HW5iUOAhO1A)                                                           |

| Messaging                                                                                          | Gallery together                                                                                          |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [![Messaging](https://img.youtube.com/vi/C_5mDSey0iM/hqdefault.jpg)](https://youtu.be/C_5mDSey0iM) | [![Gallery together](https://img.youtube.com/vi/I3NWuMHm5u4/hqdefault.jpg)](https://youtu.be/I3NWuMHm5u4) |
| [Watch](https://youtu.be/C_5mDSey0iM)                                                              | [Watch](https://youtu.be/I3NWuMHm5u4)                                                                     |
