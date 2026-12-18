"""Posts a live CellViT++ run to the realtime hub as its file grows.

    python live_relay.py FILE [--hub http://localhost:5180]

FILE is the live.ndjson that live_output.py writes. The hub's ingest key comes
from CELLVIT_LIVE_KEY. Runs on Windows when CellViT++ is in WSL, since WSL's
NAT networking can't reach the hub on localhost. Stops once the run's finish
line is posted. See docs/live-detection.md.
"""

import argparse
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request

# How often to look for a new line. It's most of the detect to hub time, so short.
POLL_SECONDS = 0.02
RETRY_MAX_SECONDS = 10


def lines(path, wait_seconds, poll=POLL_SECONDS):
    """Each complete line of a file that's still being written, as it's written."""
    deadline = time.monotonic() + wait_seconds
    while not os.path.exists(path):
        if time.monotonic() > deadline:
            raise FileNotFoundError(path)
        time.sleep(poll)
    with open(path, encoding="utf-8") as f:
        partial = ""
        while True:
            chunk = f.readline()
            if not chunk:
                time.sleep(poll)
                continue
            partial += chunk
            if partial.endswith("\n"):
                yield partial
                partial = ""


class Hub:
    def __init__(self, url, key, sleep=time.sleep):
        self.url = url.rstrip("/")
        self.key = key
        self.sleep = sleep

    def post(self, path, body):
        """The status code. Retries while the hub can't be reached or answers 5xx."""
        data = json.dumps(body, separators=(",", ":")).encode()
        delay = 0.5
        while True:
            request = urllib.request.Request(self.url + path, data=data, method="POST",
                                             headers={"Content-Type": "application/json", "X-Detection-Key": self.key})
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    return response.status
            except urllib.error.HTTPError as e:
                if e.code < 500:
                    return e.code
                reason = f"hub answered {e.code}"
            except (urllib.error.URLError, OSError) as e:
                reason = f"can't reach the hub ({getattr(e, 'reason', e)})"
            print(f"relay: {reason}, trying again in {delay:g}s", file=sys.stderr, flush=True)
            self.sleep(delay)
            delay = min(delay * 2, RETRY_MAX_SECONDS)


def relay(source, hub, out=sys.stdout):
    """Posts every line from source. Returns how many batches the hub took."""
    start = None
    sent, post_ms = 0, []
    for raw in source:
        line = json.loads(raw)
        kind = line.pop("type")
        if kind == "start":
            start = line
            status = hub.post("/detections/runs", start)
        elif kind == "batch":
            run_id = line.pop("runId")
            line["sentAt"] = int(time.time() * 1000)
            began = time.perf_counter()
            status = hub.post(f"/detections/runs/{run_id}/batches", line)
            if status == 404 and start is not None:
                # The hub restarted mid-run and forgot it. Start it again, so
                # the rest still shows, then send this batch again.
                hub.post("/detections/runs", start)
                status = hub.post(f"/detections/runs/{run_id}/batches", line)
            post_ms.append((time.perf_counter() - began) * 1000)
            if status == 204:
                sent += 1
                if sent % 100 == 0:
                    print(f"relay: {sent} batches sent", file=out, flush=True)
        elif kind == "finish":
            status = hub.post(f"/detections/runs/{line.pop('runId')}/finish", line)
        else:
            continue
        if status != 204:
            print(f"relay: hub refused a {kind} line with {status}", file=sys.stderr, flush=True)
        if kind == "finish":
            median = f", median post {statistics.median(post_ms):.0f} ms" if post_ms else ""
            print(f"relay: finished, {sent} batches sent{median}", file=out, flush=True)
            return sent
    return sent


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("file")
    parser.add_argument("--hub", default="http://localhost:5180")
    parser.add_argument("--wait", type=float, default=600, help="seconds to wait for the file to appear")
    args = parser.parse_args(argv)
    key = os.environ.get("CELLVIT_LIVE_KEY")
    if not key:
        sys.exit("relay: CELLVIT_LIVE_KEY isn't set")
    relay(lines(args.file, args.wait), Hub(args.hub, key))


if __name__ == "__main__":
    main()
