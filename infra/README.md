# infra

[![infra](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml)

Terraform for Option A in [docs/azure.md](../docs/azure.md#network): the
network diagram there, in an existing resource group.

| File                               | What's in it                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| [main.tf](main.tf)                 | VNet, Postgres, registry, slides' share, logs, Container Apps environment, Static Web App         |
| [apps.tf](apps.tf)                 | The five container apps, their settings and secrets, and the realm Keycloak starts with |
| [deploy.py](deploy.py)             | Uploads new slides, builds and pushes the images, runs terraform, builds and uploads the viewer, checks it's live |
| [tests/](tests)                    | What goes out, checked without touching Azure                                      |

## Deploying

Needs `az` (signed in with `az login`, on the right subscription), `terraform`,
Docker running, `npm`, and the slides pulled (`git lfs pull`).

```powershell
python infra/deploy.py
```

Run it again for every deploy, or with `--viewer` if only the viewer's changed, which
leaves the services and terraform alone. Terraform lists what it'll change and waits for
`yes`, twice on the first run and usually once after. The first run is the slow
one: Postgres and the environment each take several minutes to make, and the
slides are ~7 GB to upload.

It finishes with `Deployed` once all four services and the viewer are really on
the new version. Azure keeps the old one running if a new one won't start, so if
it gives up waiting, see why with:

```powershell
az containerapp logs show -g rg-uni-project-emk -n diss-annotation-store --tail 100
```

### Slides

On an Azure file share the tiler mounts read only. `deploy.py` uploads the ones
in its `SLIDES` and `VOLUMES` lists that aren't there yet, so adding one is a
line there and another deploy. The tiler has no sign-in, so anything listed is
public. To send a changed slide again, delete its `.mrxs` (or
`registration.json`) from the share first.

To only see what would change:

```powershell
$env:ARM_SUBSCRIPTION_ID = az account show --query id -o tsv
terraform -chdir=infra init
terraform -chdir=infra plan -var image_tag=dry-run
```

After the first deploy there are no accounts. Nobody can sign
up, so make them at `<keycloak address>/auth/admin` as `admin` (realm `diss`,
Users), with the password from:

```powershell
terraform -chdir=infra output -raw keycloak_admin_password
```

Taking it all down, databases included:

```powershell
terraform -chdir=infra destroy -var image_tag=none
```

## State

`terraform.tfstate` is how terraform knows what it made, and it has every
password in it. It's a local file and gitignored, so keep it: without it,
terraform can't change or remove any of this.

## What's different from local

- **Keycloak's realm** is `auth/realm/diss-realm.json` without alice, bob and
  carol, with new client secrets, no signing up, sign-in that only goes back to the viewer, and
  a lockout after wrong passwords. It's imported once, the first time Keycloak
  starts, so later changes to the file need making in the admin console too
- **Cors:Origins** is set, so services only take requests from the viewer
- **The hub trusts the ingress** for who a request came from
  (`ASPNETCORE_FORWARDEDHEADERS_ENABLED`). Otherwise all guests share one rate limit
- **Addresses** are built into the viewer (`VITE_*` in `image-viewer/src/index.tsx`)

## Contributor only

Contributor on the resource group is enough for all of this, but it can't
assign roles. So:

- The apps pull images with the registry's admin login, not a managed identity
- The deploy workflow can't sign in until an owner gives their identity roles -
  see below

## Deploying from GitHub

[deploy.yml](../.github/workflows/deploy.yml) only runs by hand: Actions >
deploy > Run workflow, leave the branch on master, and pick one service or
`all`. It won't work until the permissions below are set up.

It stops if the last run of a service's own workflow on master didn't pass, or
hasn't finished. annotation-store, realtime-hub, messaging and tiler push an
image tagged with the commit and point their Container App at it. image-viewer
builds with the services' addresses and uploads to Static Web Apps, after the
others if it's `all`, and not if one of them failed. Terraform still owns
everything else, Keycloak and new slides included.

Deploying one service leaves the rest as they are, so if a change needs two of
them, do both or `all`.

It signs in as a managed identity, with no stored password:

1. `id-diss-github` in the resource group, with a federated credential for
   `repo:ewanhmack05@218631011/Diss-Project@1364227843:environment:production` -
   both made. GitHub puts the account and repo IDs in for this repo, so names
   alone don't match
2. An owner gives it **Container Apps Contributor** on the resource group and
   **AcrPush** on the registry (or Contributor on the group for both)
3. The `production` environment in the repo's settings, limited to the master
   branch, with these variables:

| Variable | Value |
|---|---|
| `AZURE_CLIENT_ID` | `az identity show -n id-diss-github -g rg-uni-project-emk --query clientId -o tsv` |
| `AZURE_TENANT_ID` | `az account show --query tenantId -o tsv` |
| `AZURE_SUBSCRIPTION_ID` | `az account show --query id -o tsv` |
| `AZURE_RESOURCE_GROUP` | `rg-uni-project-emk` |
| `AZURE_REGISTRY` | `terraform output -raw registry` |
| `VITE_TILER_URL`, `VITE_ANNOTATION_STORE_URL`, `VITE_REALTIME_HUB_URL`, `VITE_MESSAGING_URL` | each one's address from `terraform output service_urls` |
| `VITE_KEYCLOAK_URL` | Keycloak's address from `service_urls`, with `/auth` on the end |
| `VITE_STUDY_PASSWORD` | only while the feedback study runs, and turns it on - see [docs/study.md](../docs/study.md#the-switch) |

And one secret, `AZURE_STATIC_WEB_APPS_API_TOKEN`, from
`terraform output -raw viewer_deploy_token`. The viewer job needs only
these, not the identity. It stops if any but the study's are missing, since the viewer would
otherwise ship pointing at nothing. The addresses only change if the
Container Apps environment is made again.

`deploy.py` builds every image again from your checkout, so run it from an
up to date master or it'll put older code back.

`image_tag.auto.tfvars` (not committed) is one tag for all four images. If you
push one service by hand and point its app at it with `az containerapp
update`, the next `terraform apply` puts the old one back. Copy the other
three to the same tag first, which changes nothing that runs, then set
`image_tag` to it:

```powershell
$registry = terraform -chdir=infra output -raw registry
$old = "20261216210314"; $new = "20261218123516"
foreach ($s in "realtime-hub", "messaging", "tiler") { az acr import --name $registry --source "$registry.azurecr.io/diss-${s}:$old" --image "diss-${s}:$new" --force }
```

## Tests

```powershell
terraform -chdir=infra test
python -m unittest discover -s infra
```
