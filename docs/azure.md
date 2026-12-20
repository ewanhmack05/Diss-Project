# Azure hosting

Option A is written up as Terraform in [infra/](../infra/README.md). It's
deployed, with `infra/deploy.py`.

- Most likely set up in a container stack on a VM - saves having to think too much about the architecture of it, also saves pricing wise
- May be better setting up separate services
  - Web app for the actual viewer
  - App service for each different service - 4 so far: tiler, annotation-store, realtime hub and messaging
- Will need 2 dbs for the services (annotation store and messaging), plus Keycloak's. Only 1 image will be properly used, so the tiler can get a hard coded image and path. Users will theoretically be handled by the auth and/or Azure (see [auth.md](auth.md))

## Option A - separate apps

Rough price idea:

| Piece            | Azure service                                                              | Settings                                                                                 | Rough cost/month |
| ---------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------- |
| image-viewer     | **Static Web Apps**                                                        | free tier, HTTPS and CDN included                                                        | £0               |
| tiler            | **Container Apps**                                                         | scales to zero, slides mounted from Azure Files (~7 GB, ~£1)                             | ~£0–5            |
| annotation-store | **Container Apps**                                                         | scales to zero                                                                           | ~£0–10           |
| Keycloak         | **Container Apps**                                                         | **always 1 copy running** (Java, 512 MB–1 GB), optimised image, realm imported from JSON | ~£15–30          |
| Real-time hub    | **Container Apps**                                                         | exactly 1 copy, WebSockets                                                               | ~£0–10           |
| messaging        | **Container Apps**                                                         | scales to zero                                                                           | ~£0–10           |
| Postgres         | **Azure Database for PostgreSQL Flexible**, B1ms                           | three databases: `annotationstore`, `messaging` and `keycloak`, backups included         | ~£12–15          |
| Container images | **GitHub Container Registry** (free) or **Azure Container Registry Basic** | stores the built images                                                                  | £0 or ~£4        |

Roughly **£30-85/month**. Estimates - check against the Azure pricing calculator.

### Network

![Network diagram of the separate apps option](images/azure-separate-apps.svg)

- The VNet isn't in the prices above. It adds **~£20/month** (UK South, checked 2026-11-25): the environment makes a load balancer (~£14) and two public IPs (~£6, one in and one out) once it's in our own VNet, and the private DNS zone is ~£0.40. So **£50-105/month** with it
- What it buys is Postgres with no public address. Without it, Postgres has a public address with a firewall rule and a password, and the rest of the diagram stays the same
- Has to be decided up front - neither the environment's network type nor the subnet Postgres is in can be changed later
- All five apps need external ingress, since the browser calls each one itself. The tiler is the only one with no sign in
- realtime-hub and messaging ask annotation-store about sessions and invites. All three read Keycloak's signing keys, and the hub reads its user list too. None of these calls leave the environment
- Those calls need the app's https address, or `allowInsecure` on the app being called. Plain `http://annotation-store` gets redirected to https by default, and .NET drops the token when it follows a redirect
- Subnets are the smallest each service takes: /27 delegated to `Microsoft.App/environments`, /28 delegated to `Microsoft.DBforPostgreSQL/flexibleServers`
- The network security group needs its own deny rule after the allow. The default rules let anything in the VNet through
- Application Insights only takes traces and logs from the environment's OpenTelemetry agent, not metrics. Metrics need somewhere else to go, or the Azure Monitor exporter in each service
- Icons are [Microsoft's own](https://learn.microsoft.com/azure/architecture/icons/), V25, for use in diagrams and documentation only

## Option B - one VM

Every service as a container on one Linux VM, so the cost is the VM rather
than per service:

| Piece            | How it runs                                               | Memory (rough) | Cost        |
| ---------------- | --------------------------------------------------------- | -------------- | ----------- |
| Caddy            | reverse proxy, automatic HTTPS, one domain routed by path | ~50 MB         | included    |
| image-viewer     | static files served by Caddy                              | –              | included    |
| tiler            | container, slide 003 on the VM disk - no cold start       | ~0.5 GB        | included    |
| annotation-store | container                                                 | ~150 MB        | included    |
| Keycloak         | container, always on                                      | 0.7–1 GB       | included    |
| Real-time hub    | container                                                 | ~150 MB        | included    |
| messaging        | container                                                 | ~150 MB        | included    |
| Postgres         | container + volume, three databases                       | 0.3–0.5 GB     | included    |
| Stats            | Grafana `otel-lgtm`, reached over an SSH tunnel only      | 1–2 GB         | included    |
| **VM**           | **B2ms** - 2 vCPU, 8 GB (~3.5–5 GB used)                  |                | **~£50–55** |
| OS disk          | Standard SSD, 64 GB                                       |                | ~£4–5       |
| Static public IP | for the domain                                            |                | ~£3         |
| Backups          | nightly `pg_dump` to Blob Storage                         |                | ~£1         |

Roughly **£58-65/month** running 24/7, **~£30-35** with overnight
auto-shutdown. Dropping Grafana for Application Insights could fit a B2s
(4 GB, ~£25-28 for the VM), but it's tight with Keycloak.

## Side by side

|                  | Separate apps                           | One VM                                       |
| ---------------- | --------------------------------------- | -------------------------------------------- |
| Monthly cost     | ~£30–85, ~£50–105 with the VNet         | ~£58–65 (24/7), ~£30–35 (overnight shutdown) |
| Tiler cold start | 1–3 min                                 | none                                         |
| Stats            | Application Insights                    | Grafana, same as local                       |
| CORS             | needed - each service on its own domain | none - single domain                         |
| Upkeep           | none                                    | OS updates, Docker, backups                  |
| Portability      | tied to Azure                           | runs anywhere                                |

## Cell detection (CellViT++)

Not in either option above. Today it runs on the RX 7800 XT at home, and
`runner.py` asks the hub for work over https. So a GPU VM in Azure can do the
same with no inbound ports, no public IP and no change to the hub.

Prices are UK South, pay as you go, Linux, from Azure's retail price list
(checked 2026-12-20).

| VM                      | GPU              | vCPU, RAM    | £/hour | Spot £/hour | Always on, a month |
| ----------------------- | ---------------- | ------------ | ------ | ----------- | ------------------ |
| NC4as T4 v3             | T4, 16 GB        | 4, 28 GB     | 0.47   | 0.16        | ~£342              |
| **NC8as T4 v3**         | T4, 16 GB        | 8, 56 GB     | 0.67   | 0.23        | ~£490              |
| NV36ads A10 v5          | A10, 24 GB       | 36, 440 GB   | 3.05   | 0.56        | ~£2,227            |
| NC24ads A100 v4         | A100, 80 GB      | 24, 220 GB   | 3.50   | 0.71        | ~£2,556            |

The smaller A10 sizes are a slice of the card (4 or 8 GB), too little for
SAM-H at batch 4, which ran in 16 GB here. A run needs RAM as well: 003's whole
slide peaked at 12.9 GB in the main process, with 24 GB given to WSL. That's
tight on the NC4as, so the NC8as is the pick.

### A run

Measured here: an area run takes about 1 minute from asking to done (median of
the last 8, 47 s to 160 s), 003's whole slide 2 h 10 min, and the 15 liver
sections 1 h 20 min. How fast each Azure GPU is against the RX 7800 XT hasn't
been measured. The ranges below guess it from each card's fp16 speed, so a T4
at 0.4-0.8 times ours, an A10 1-1.5 and an A100 2-3.5. On NVIDIA, CellViT++
also does its post-processing on the GPU with CuPy, which it can't on ROCm.

| VM              | Area run          | Whole slide (003)    | Liver, 15 sections   |
| --------------- | ----------------- | -------------------- | -------------------- |
| NC8as T4 v3     | 1-3 min, ~£0.02   | 2.7-5.4 h, £1.80-3.60 | 1.7-3.3 h, £1.10-2.20 |
| NV36ads A10 v5  | ~1 min, ~£0.04    | 1.4-2.2 h, £4.40-6.60 | 0.9-1.3 h, £2.70-4.10 |
| NC24ads A100 v4 | under 1 min, ~£0.02 | 0.6-1.1 h, £2.20-3.80 | 0.4-0.7 h, £1.30-2.30 |

The A100 costs more an hour than the A10 but finishes sooner, so a run comes
out cheaper.

### A month

It depends on whether the VM waits for work or is started for it:

| How it runs                                 | NC8as T4 v3 | NC24ads A100 v4 |
| ------------------------------------------- | ----------- | --------------- |
| Always on                                   | ~£490       | ~£2,556         |
| On in working hours (8 h, 22 days)          | ~£118       | ~£616           |
| Started for each batch of work, on demand   | ~£6-11      | ~£12-16         |
| Started for each batch of work, spot        | ~£2-4       | ~£2-3           |

The last two are 20 area runs, 2 whole slides and 1 z-stack in a month, started
10 times with ~10 minutes each to boot and shut down. Add ~£4-5 for its 64 GB
disk (CellViT++, PyTorch and the checkpoints), which is billed while the VM is
stopped too. Results kept in Blob Storage are ~£0.015 a GB a month, so all of
`tiler/data/detections` (1.6 GB) is a few pence.

- Started on demand, an area run waits for the VM to boot first, a few minutes.
  Nothing starts it yet: the hub would need to start the VM when a run is
  queued and the runner hasn't reported in, and the VM shuts itself down
  when the queue is empty
- Spot VMs can be taken back at any time. `stack.sh` carries on from the
  section it was on, `detect.sh` starts the slide again
- GPU quota is 0 on a new subscription and has to be asked for, per VM family.
  Microsoft's docs don't say whether student or free subscriptions can get it
- Live batches go out to every viewer watching. 003's whole run is ~390 MB a
  viewer, against Azure's 100 GB a month of free outbound data

**Serverless GPUs on Container Apps** would fit better, as they scale to
zero and bill by the second: a T4 is ~£0.25/hour and an A100 ~£1.81/hour for
the GPU, converted from the US dollar list. But they're not in UK South (West
Europe and Sweden Central are the nearest), vCPU and memory may be charged on
top, the image would need CellViT++ and its checkpoints in it, and `runner.py`
would have to become a job that starts per run instead of one that waits.

**Cheapest is what's done now**: the PC at home, with `runner.py` asking the
hosted hub for work the same way. That's electricity only. The catch is that it
has to be on.

## Decisions so far

- Container Apps rather than a Windows App Service plan - the tiler runs on Linux now
- Tiler scales to zero - slow first start is fine to save cost
- Slides on an Azure Files share, mounted read only - not in the tiler image. All six are ~7 GB, and Container Apps stops at 8 for an image and its logs
- Keycloak for auth, not Entra
- Separate apps, with the VNet - in Terraform, so there's a dry run before anything's made or billed
- Azure Container Registry rather than GHCR (the diagram still says GHCR) - no GitHub token to make and keep renewing, and it's next to the apps, which helps the tiler's cold start
- Made with `infra/deploy.py` from a machine. After that, services deploy from their own GitHub workflows, once an owner has given the identity its roles (Contributor can't)

## To handle either way

1. ~~**Tiler only runs on Windows today**~~ - done. `tiler/Dockerfile` builds a Linux image, using Ubuntu's OpenSlide 3.4. Tiles match the Windows tiler byte for byte, same speed (see `tiler/README.md`)
2. ~~Dockerfiles for tiler and annotation-store, plus one local compose file~~ - done. The realtime hub and messaging have one too, and the root `docker-compose.yml` runs all of them with Keycloak (see the root README). annotation-store and messaging create their tables on start up in the container (`Database__MigrateOnStartup`)
3. ~~Configurable service URLs in the viewer, instead of "same host, fixed port"~~ - done, `VITE_*` in `image-viewer/src/index.tsx`, set by `infra/deploy.py`
4. "Tile server is starting" state in the viewer instead of the connection error, for the cold start - ~1 hour
5. Deploy from GitHub - each service's workflow deploys it on master once its tests pass (`az containerapp update` for the four backends, Static Web Apps upload for the viewer). Waiting on an owner to give the managed identity its two roles, see `infra/README.md`
6. ~~Container Apps ephemeral storage limit~~ - done, the slides are mounted from Azure Files
7. ~~Settings for messaging~~ - done, in `infra/apps.tf`. `ConnectionStrings__Messaging`, `Auth__MetadataAddress` and `AnnotationStore__BaseUrl`, which it uses to ask who's in a session. Without the last one session chat fails, while direct messages carry on. See `docker-compose.yml`

## Before anything is public

- ~~CORS currently accepts any origin, on every service - needs a real list~~ - done, `Cors:Origins` on each service. Unset is still any origin, for dev
- ~~Anyone who finds the address can sign up~~ - off in the deployed realm, accounts are made in the admin console
- Keycloak's admin console is public too, behind a long random password
- Messages are kept until someone deletes them, and a sent copy outlives losing access to the original - needs a retention rule before any real data goes on it (see [ethics.md](ethics.md#retention))
- Grafana is anonymous admin - put it behind a login or SSH tunnel
- Port 4317 (telemetry) must stay internal
- Scalar/OpenAPI stay Development-only
