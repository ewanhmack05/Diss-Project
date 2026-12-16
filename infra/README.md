# infra

[![infra](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml/badge.svg)](https://github.com/ewanhmack05/Diss-Project/actions/workflows/infra.yml)

Terraform for Option A in [docs/azure.md](../docs/azure.md#network): the
network diagram there, in an existing resource group.

| File                               | What's in it                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| [main.tf](main.tf)                 | VNet, Postgres, registry, slides' share, logs, Container Apps environment, Static Web App         |
| [apps.tf](apps.tf)                 | The five container apps, their settings and secrets, and the realm Keycloak starts with |
| [deploy.py](deploy.py)             | Uploads new slides, builds and pushes the images, runs terraform, builds and uploads the viewer        |
| [tests/](tests)                    | What goes out, checked without touching Azure                                      |

## Deploying

Needs `az` (signed in with `az login`, on the right subscription), `terraform`,
Docker running, `npm install` done in `image-viewer/`, and the slides pulled (`git lfs pull`).

```powershell
python infra/deploy.py
```

Run it again for every deploy. Terraform lists what it'll change and waits for
`yes`, twice. The first run is the slow one: Postgres and the environment each
take several minutes to make, and the slides are ~7 GB to upload.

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
- [deploy-azure.yml](../.github/workflows/deploy-azure.yml) can't sign in until
  an owner gives its app registration Contributor on the group

## Tests

```powershell
terraform -chdir=infra test
python -m unittest discover -s infra
```
