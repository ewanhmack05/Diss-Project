"""Deploys everything to Azure: uploads any slides that aren't there yet, builds
the service images and pushes them, runs terraform, then builds the viewer
against the new addresses, uploads it and waits until it's all live. Terraform
shows what it'll change and waits for a yes, twice on the first run (the
registry and the slides' share have to exist before there's anywhere to send
them). Standard library only. Needs az (signed in), terraform, docker and npm - see README.md.

    python infra/deploy.py
    python infra/deploy.py --viewer    # only the viewer, services left as they are

VITE_STUDY_PASSWORD, set in the terminal, turns the feedback study on in the
viewer - see docs/study.md.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path
from urllib.request import urlopen

INFRA = Path(__file__).resolve().parent
ROOT = INFRA.parent
SERVICES = ["annotation-store", "realtime-hub", "messaging", "tiler"]
# Listed rather than everything in tiler/data, since the tiler has no sign-in -
# anything here is public. Sources and licences are in tiler/README.md.
SLIDES = ["000", "001", "002", "003"]
VOLUMES = ["liver", "kliver"]


def run(*command, cwd=INFRA, env=None, capture=False):
    # which, since az and npm are .cmd files on Windows.
    program = shutil.which(command[0])
    if program is None:
        raise SystemExit(f"{command[0]} isn't installed, or isn't on PATH")
    done = subprocess.run([program, *command[1:]], cwd=cwd, check=False, env={**os.environ, **(env or {})},
                          stdout=subprocess.PIPE if capture else None, text=True)
    if done.returncode:
        raise SystemExit(f"{command[0]} {command[1]} failed")
    return done.stdout


def outputs():
    return {name: output["value"] for name, output in json.loads(run("terraform", "output", "-json", capture=True)).items()}


def slide_uploads():
    """Each slide's folder, which of its files to send, and the file the tiler finds it by."""
    return [(name, "*", f"{name}.mrxs") for name in SLIDES] + [(name, "*.tif", f"{name}/registration.json") for name in VOLUMES]


def upload_slides(account, key):
    env = {"AZURE_STORAGE_ACCOUNT": account, "AZURE_STORAGE_KEY": key}
    data = ROOT / "tiler" / "data"
    for folder, pattern, found_by in slide_uploads():
        there = run("az", "storage", "file", "exists", "--share-name", "slides", "--path", found_by,
                    "--query", "exists", "-o", "tsv", env=env, capture=True)
        if there.strip() == "true":
            continue
        print(f"Uploading {folder}")
        run("az", "storage", "file", "upload-batch", "--source", str(data / folder), "--destination", "slides",
            "--destination-path", folder, "--pattern", pattern, "-o", "none", env=env)
        # Last, so one that stopped part way isn't there as far as the tiler or
        # the check above can tell.
        run("az", "storage", "file", "upload", "--share-name", "slides", "--source", str(data / found_by),
            "--path", found_by, "-o", "none", env=env)


def viewer_env(urls):
    """Where the built viewer looks for each service - read in image-viewer/src/index.tsx."""
    return {
        "VITE_TILER_URL": urls["tiler"],
        "VITE_ANNOTATION_STORE_URL": urls["annotation-store"],
        "VITE_REALTIME_HUB_URL": urls["realtime-hub"],
        "VITE_MESSAGING_URL": urls["messaging"],
        "VITE_KEYCLOAK_URL": urls["keycloak"] + "/auth",
    }


def not_live(apps, images):
    """The images that aren't running yet, from `az containerapp list`."""
    live = {
        app["properties"]["template"]["containers"][0]["image"] for app in apps
        if app["properties"]["latestRevisionName"] == app["properties"]["latestReadyRevisionName"]
    }
    return sorted(set(images) - live)


def built_files(html):
    # Named after what's in them, so the same names are the same build.
    return set(re.findall(r"/assets/[^\"]+", html))


def wait_until_live(images, viewer_url, built):
    """A service that won't start leaves the old one serving, and terraform still says it worked."""
    for attempt in range(30):
        if attempt:
            time.sleep(10)
        waiting = not_live(json.loads(run("az", "containerapp", "list", "-o", "json", capture=True)), images)
        try:
            with urlopen(viewer_url, timeout=30) as page:
                if built_files(page.read().decode()) != built:
                    waiting.append("the viewer")
        except OSError as problem:
            waiting.append(f"the viewer ({problem})")
        if not waiting:
            return
        print(f"Waiting for {', '.join(waiting)}")
    raise SystemExit("Still not live after 5 minutes, so what was there before may still be running")


def deploy_viewer(made, images=()):
    viewer = ROOT / "image-viewer"
    print(f"The feedback study is {'on' if os.environ.get('VITE_STUDY_PASSWORD') else 'off'} in this build")
    run("npm", "run", "build", cwd=viewer, env=viewer_env(made["service_urls"]))
    run("npx", "--yes", "@azure/static-web-apps-cli", "deploy", "dist", "--env", "production", cwd=viewer,
        env={"SWA_CLI_DEPLOYMENT_TOKEN": made["viewer_deploy_token"]})
    wait_until_live(images, made["viewer_url"], built_files((viewer / "dist/index.html").read_text(encoding="utf-8")))


def main():
    parser = argparse.ArgumentParser(description="Deploys everything to Azure")
    parser.add_argument("--viewer", action="store_true", help="only the viewer, services left as they are")
    viewer_only = parser.parse_args().viewer

    os.environ.setdefault("ARM_SUBSCRIPTION_ID", run("az", "account", "show", "--query", "id", "-o", "tsv", capture=True).strip())
    tag = datetime.now(UTC).strftime("%Y%m%d%H%M%S")

    # First, so it fails before anything's changed.
    run("npm", "install", "--no-audit", "--no-fund", cwd=ROOT / "image-viewer")
    if viewer_only:
        made = outputs()
        deploy_viewer(made)
        print(f"\nDeployed the viewer: {made['viewer_url']}")
        return

    run("terraform", "init", "-input=false")
    run("terraform", "apply", "-target=azurerm_container_registry.main", "-target=azurerm_storage_share.slides", f"-var=image_tag={tag}")
    made = outputs()

    upload_slides(made["slides_account"], made["slides_key"])

    run("az", "acr", "login", "--name", made["registry"])
    images = {service: f"{made['registry_server']}/diss-{service}:{tag}" for service in SERVICES}
    for service, image in images.items():
        # Container Apps only runs amd64.
        run("docker", "build", "--platform", "linux/amd64", "-t", image, service, cwd=ROOT)
        run("docker", "push", image, cwd=ROOT)
    # Kept in a file, so running terraform by hand later doesn't change it.
    (INFRA / "image_tag.auto.tfvars").write_text(f'image_tag = "{tag}"\n', encoding="utf-8")

    run("terraform", "apply")
    made = outputs()

    deploy_viewer(made, images.values())
    print(f"\nDeployed {tag}: {made['viewer_url']}")


if __name__ == "__main__":
    main()
