"""Runs the area runs people ask for in the viewer's AI panel, one at a time.

    python scripts/cellvit/runner.py [--hub http://localhost:5180]

Runs on the Windows side of the PC that has CellViT++ in WSL (README.md). It
asks the hub for work every couple of seconds, so nothing has to reach this PC.
The hub's key comes from CELLVIT_LIVE_KEY, or the file detect.sh uses in WSL.
run_all.py starts it with --detect. See docs/live-detection.md.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DISTRO = "Ubuntu-24.04"
POLL_SECONDS = 2
# How long a stopped run gets to tidy up after itself.
STOP_SECONDS = 30
NO_TISSUE = 3

# The heads in checkpoints/classifier/sam-h and what each tells apart, and pannuke,
# the labels CellViT++ has without one. The two
# NuCLS ones aren't here: their checkpoints don't name their classes, which
# CellViT++ needs.
CLASSIFIERS = {
    "pannuke": ["Neoplastic", "Inflammatory", "Connective", "Dead", "Epithelial"],
    "lizard": ["Neutrophil", "Epithelial", "Lymphocyte", "Plasma", "Eosinophil", "Connective tissue"],
    "panoptils": ["Other Cells", "Epithelial Cells", "Stromal Cells", "TILs"],
    "consep": ["Other", "Inflammatory", "Epithelial", "Spindle-Shaped"],
    "ocelot": ["Other Cell", "Tumor Cell"],
    "midog": ["Mitotic", "Hard-Negative"],
}


def wsl(*command, **options):
    """Runs a command in WSL. -e means no shell there, so nothing in a job can be read as one."""
    return subprocess.run(["wsl.exe", "-d", DISTRO, "-e", *command], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL, check=False, **options)


def find_slide(slide_id, folder):
    """The slide's file, or None. Looked up by name rather than built from it,
    so an id can't point outside the folder."""
    return next((p for p in sorted(folder.iterdir()) if p.is_file() and p.stem == slide_id), None)


def wsl_path(path):
    return wsl("wslpath", "-a", Path(path).as_posix()).stdout.strip()


# In a session of its own, with the group's id printed first, so Job.stop() can
# find all of it. Uses the copy of the slide in ~/slides if there is one, which
# is quicker to read than /mnt/c. Looked up here as WSL can take longer to wake
# than the hub waits to hear from the runner.
LAUNCH = '''echo "group $$"
slide=$(wslpath -a "$2")
copy=$HOME/slides/$(basename "$slide")
[[ -e $copy ]] && slide=$copy
exec bash "$1" "$slide" "$3"'''


def command(job, slide, script):
    """What runs a job."""
    area = json.dumps([round(v) for v in job["area"]], separators=(",", ":"))
    return ["wsl.exe", "-d", DISTRO, "-e", "env", f"AREA={area}", f"RUN_ID={job['id']}", f"SLIDE_ID={job['slideId']}",
            "setsid", "--wait", "bash", "-c", LAUNCH, "detect", script, Path(slide).as_posix(), job["classifier"]]


class Job:
    """A run in progress."""

    def __init__(self, job, args, out=print):
        self.id = job["id"]
        self.out = out
        self.group = None
        self.last = ""
        self.stopping_since = None
        self.process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self):
        with self.process.stdout as output:
            for raw in output:
                # A progress bar redraws itself with \r, so only its end is worth having.
                line = raw.decode("utf-8", errors="replace").rstrip().rsplit("\r", 1)[-1]
                if self.group is None and (found := re.fullmatch(r"group (\d+)", line)):
                    self.group = found.group(1)
                elif line:
                    # The relay and the progress bar go on after the line that says what went wrong.
                    if not line.startswith("relay:") and "%|" not in line:
                        self.last = line
                    self.out(line)

    def ended(self):
        if self.process.poll() is None:
            return False
        self.reader.join(timeout=5)
        return True

    def error(self):
        """Why it failed, or None if it didn't."""
        code = self.process.returncode
        if code == 0:
            return None
        return "There's no tissue in that area" if code == NO_TISSUE else f"Detection failed: {self.last[:200] or f'code {code}'}"

    def stop(self):
        """Stops CellViT++, which lets detect.sh mark the run as ended. If that
        takes too long, everything goes. Called until it has ended."""
        if self.group is None:
            return
        if self.stopping_since is None:
            self.stopping_since = time.monotonic()
            if wsl("pkill", "-TERM", "-g", self.group, "-f", "detect_cells.py").returncode == 0:
                return
            # Hasn't got as far as CellViT++.
            wsl("pkill", "-TERM", "-g", self.group)
        elif time.monotonic() - self.stopping_since > STOP_SECONDS:
            wsl("pkill", "-KILL", "-g", self.group)


class Hub:
    def __init__(self, url, key):
        self.url = url.rstrip("/")
        self.key = key

    def post(self, path, body):
        """(status, JSON answer or None). Raises OSError if the hub can't be reached."""
        request = urllib.request.Request(self.url + path, data=json.dumps(body).encode(), method="POST",
                                         headers={"Content-Type": "application/json", "X-Detection-Key": self.key})
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                text = response.read()
                return response.status, json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            return e.code, None


class Runner:
    def __init__(self, hub, slides, start, out=print):
        """start(job, slide path) begins one and returns its Job."""
        self.hub = hub
        self.slides = slides
        self.start = start
        self.out = out
        self.job = None
        # Ends the hub hasn't heard about yet: (job id, error).
        self.ended = []
        self.reachable = True

    def step(self):
        if self.job and self.job.ended():
            self._end(self.job.id, self.job.error())
            self.job = None
        try:
            # Before asking for more, or the hub would take a finished job for a lost one.
            while self.ended:
                job_id, error = self.ended[0]
                status, _ = self.hub.post(f"/detections/jobs/{job_id}/finish", {"error": error})
                if status >= 500:
                    return
                self.ended.pop(0)
            status, reply = self.hub.post("/detections/runner", {
                "classifiers": [{"name": name, "classes": classes} for name, classes in CLASSIFIERS.items()],
                "running": self.job.id if self.job else None,
            })
        except OSError as e:
            if self.reachable:
                self.out(f"can't reach the hub ({getattr(e, 'reason', e)}), trying until it's back")
            self.reachable = False
            return
        if status != 200:
            if self.reachable:
                self.out(f"the hub answered {status}" + (": is Detections:IngestKey set, and the same as the key here?" if status in (401, 404) else ""))
            self.reachable = False
            return
        if not self.reachable:
            self.out("connected to the hub")
        self.reachable = True
        if reply["cancel"] and self.job:
            self.job.stop()
        if reply["start"]:
            self._begin(reply["start"])

    def _begin(self, job):
        # Checked here too: this is what ends up on a command line.
        slide = find_slide(job["slideId"], self.slides)
        if slide is None:
            return self._end(job["id"], "The detection PC doesn't have this slide")
        if job["classifier"] not in CLASSIFIERS:
            return self._end(job["id"], "The detection PC doesn't have that model")
        self.out(f"starting {job['id']}: {job['classifier']} on part of {job['slideId']}")
        try:
            self.job = self.start(job, slide)
        except OSError as e:
            self._end(job["id"], f"Couldn't start: {e}")

    def _end(self, job_id, error):
        self.out(f"{job_id} ended: {error or 'done'}")
        self.ended.append((job_id, error))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--hub", default="http://localhost:5180")
    parser.add_argument("--slides", type=Path, default=ROOT / "tiler" / "data", help="the tiler's slide folder")
    args = parser.parse_args(argv)
    # Progress bars are drawn with characters that Windows' own encoding doesn't have.
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    key = os.environ.get("CELLVIT_LIVE_KEY") or wsl("bash", "-c", "cat ~/.config/cellvit-live/key").stdout.strip()
    if not key:
        sys.exit("runner: no key. See scripts/cellvit/README.md")

    def out(text):
        print(text, flush=True)

    script = wsl_path(ROOT / "scripts" / "cellvit" / "detect.sh")
    runner = Runner(Hub(args.hub, key), args.slides,
                    lambda job, slide: Job(job, command(job, slide, script), out), out)
    out(f"waiting for area runs from {args.hub}")
    try:
        while True:
            runner.step()
            time.sleep(POLL_SECONDS)
    except KeyboardInterrupt:
        # Left going it would hold the GPU with nobody able to stop it.
        while runner.job and not runner.job.ended():
            runner.job.stop()
            time.sleep(1)


if __name__ == "__main__":
    main()
