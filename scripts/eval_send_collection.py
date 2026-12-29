"""Sending a whole collection in a message: as a copy of its rows, and as a point
in its history. For the evaluation - see docs/evaluation.md.

First it sends, opens and adds collections of several sizes both ways, timing
each and adding up what went over the network. Then it sends one again and again
while people are editing it, and checks that every version is one moment and
stays that way, and whether the people editing had to wait.

A copy is how it used to work, and messaging still takes one, so both can be run
on the same services. Alice sends to bob. Everything it makes stays there, so
point it at a throwaway database rather than the one you work in. Standard
library only.

    python scripts/eval_send_collection.py --store http://localhost:5253 --messaging http://localhost:5261 --json send-collection.json
"""
import argparse
import itertools
import json
import statistics
import time
import urllib.error
import uuid
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

from keycloak_login import access_token, add_login_args
from simulate_session import token_subject
from time_rollback import Store, ms_since

COLOURS = ("#FB0909", "#0913FB")
WAYS = ("copy", "reference")
GROUPS = 5
COUNTS = 3
DOTS = 2000


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--store", default="http://localhost:5252", help="annotation-store URL (default: %(default)s)")
    parser.add_argument("--messaging", default="http://localhost:5260", help="messaging URL (default: %(default)s)")
    parser.add_argument("--to", default="bob", help="who it's sent to, with the same password (default: %(default)s)")
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000, 10_000, 27_000], help="annotations in the collection (default: %(default)s)")
    parser.add_argument("--repeats", type=int, default=5, help="times each size is sent each way (default: %(default)s)")
    parser.add_argument("--ways", nargs="+", choices=WAYS, default=list(WAYS), help="which to run (default: both)")
    parser.add_argument("--editors", type=int, nargs="*", default=[6, 25], help="people editing while it's sent, one run for each (default: %(default)s)")
    parser.add_argument("--edit-every", type=float, default=0.5, help="seconds between each one's edits (default: %(default)s)")
    parser.add_argument("--seconds", type=float, default=30, help="how long to edit for, each way (default: %(default)s)")
    parser.add_argument("--json", help="also write the results to this file")
    add_login_args(parser)
    return parser.parse_args(argv)


def shape(index):
    """A freehand line of 40 points, which comes to about what a session's rows average."""
    points = [[index + i * 3.25, -index - i * 2.75] for i in range(40)]
    return json.dumps({"type": "Feature", "geometry": {"type": "LineString", "coordinates": points}, "properties": None})


def collection_rows(size):
    """What to import: annotations in a few groups, and a few cell counts."""
    annotations = [{"id": str(uuid.uuid4()), "label": f"Row {i}", "notes": "", "colour": COLOURS[0], "shape": "freehand", "lineStyle": "solid",
                    "lineThickness": 2, "geoJson": shape(i)} for i in range(size)]
    dots = json.dumps([{"x": i, "y": -i, "colour": COLOURS[0]} for i in range(DOTS)])
    counts = [{"id": str(uuid.uuid4()), "label": f"Count {i}", "notes": "", "dots": dots, "count": DOTS, "dotSize": 6} for i in range(COUNTS)]
    groups = [{"name": f"Group {g}", "annotationIds": [a["id"] for a in annotations[g::GROUPS + 1]]} for g in range(GROUPS)]
    return {"annotations": annotations, "cellCounts": counts, "groups": [g for g in groups if g["annotationIds"]]}


def as_added(rows):
    """New ids for everything, as the viewer gives a copy before adding it."""
    ids = {row["id"]: str(uuid.uuid4()) for row in rows["annotations"] + rows["cellCounts"]}
    moved = lambda row: {**row, "id": ids[row["id"]], "groupId": None}
    groups = [{"name": g["name"], "annotationIds": [ids[a["id"]] for a in rows["annotations"] if a["groupId"] == g["id"]]} for g in rows["groups"]]
    return {"annotations": [moved(a) for a in rows["annotations"]],
            "cellCounts": [{**moved(c), "regionOfInterest": None} for c in rows["cellCounts"]], "groups": [g for g in groups if g["annotationIds"]]}


def as_text(rows):
    """What's in it, whatever order it came in."""
    return json.dumps({kind: sorted(rows[kind], key=lambda row: row["id"]) for kind in ("annotations", "cellCounts")}, sort_keys=True)


def torn(rows, pairs):
    """Pairs that aren't the same colour. Both are always changed in one save, so
    any that differ are from two different moments."""
    colours = {row["id"]: row["colour"] for row in rows["annotations"]}
    return sum(colours[a] != colours[b] for a, b in pairs)


def percentile(values, share):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * share))]


def summary(runs):
    """The median of each step over every run of one size, one way."""
    steps = runs[0].keys()
    return {step: {"ms": statistics.median(r[step]["ms"] for r in runs), "slowest": max(r[step]["ms"] for r in runs),
                   "bytes": statistics.median(r[step]["bytes"] for r in runs)} for step in steps}


def report(sizes, editing):
    lines = ["| Annotations | Way | Send | Open | Add | Over the network |", "|---|---|---|---|---|---|"]
    for s in sizes:
        steps = s["steps"]
        total = sum(step["bytes"] for step in steps.values()) / 1e6
        lines.append(f"| {s['annotations']:,} | {s['way']} | " + " | ".join(f"{steps[k]['ms']:,.0f}ms" for k in ("send", "open", "add")) + f" | {total:,.2f}MB |")
    lines += ["", "| People editing | Sent as | Edits | Median edit | 95% | Slowest | Sent | Two moments in one | Changed after |", "|---|---|---|---|---|---|---|---|---|"]
    for e in editing:
        lines.append(f"| {e['editors']} | {e['way']} | {e['edits']:,} | {e['median']:.0f}ms | {e['p95']:.0f}ms | {e['slowest']:.0f}ms | {e['sent']} | {e['torn']} | {e['changed']} |")
    return "\n".join(lines)


class Person(Store):
    """Someone signed in to both services, with what they send and get added up."""

    def __init__(self, args, username):
        super().__init__(args.store, lambda: access_token(args.keycloak, args.realm, username, args.password))
        self.messaging = Store(args.messaging, lambda: self.token)
        self.id = token_subject(self.token)

    def timed(self, *calls):
        """Runs each call with the last one's answer, and says how long they took and how much went each way."""
        answer, size, started = None, 0, time.perf_counter()
        for service, method, path, body in calls:
            body = body(answer) if callable(body) else body
            answer, _ = service.call(method, path, body)
            # The rows are all that's big enough to matter, and they're plain JSON both ways.
            size += len(json.dumps(body, separators=(",", ":"))) if body is not None else 0
            size += len(json.dumps(answer, separators=(",", ":"))) if answer is not None else 0
        return answer, {"ms": ms_since(started), "bytes": size}


def send(alice, bob, collection_id, way):
    """Sends it, and answers the message's id with how that went."""
    message = str(uuid.uuid4())
    attachment = {"kind": "collection", "name": "Sent", "slideId": alice.slide, "sourceCollectionId": collection_id}
    text = lambda more: {"id": message, "toUserId": bob.id, "body": "", "attachment": {**attachment, **more}}
    first = (alice, "GET", f"/collections/{collection_id}/export", None) if way == "copy" else \
        (alice, "POST", f"/collections/{collection_id}/send", {"messageId": message, "toUserId": bob.id})
    _, took = alice.timed(first, (alice.messaging, "POST", "/messages",
                                  lambda got: text({"payload": got} if way == "copy" else {"inStore": True, "bytes": got["bytes"]})))
    return message, took


def opened(bob, message, way):
    if way == "reference":
        return bob.timed((bob, "GET", f"/sent/{message}", None))
    full, took = bob.timed((bob.messaging, "GET", f"/messages/{message}/attachment", None))
    return full["payload"], took


def add(bob, message, way, target):
    if way == "reference":
        return bob.timed((bob, "POST", f"/sent/{message}/add", {"collectionId": target}))[1]
    return bob.timed((bob.messaging, "GET", f"/messages/{message}/attachment", None),
                     (bob, "POST", f"/collections/{target}/import", lambda got: as_added(got["payload"])))[1]


def run_sizes(args, alice, bob):
    results = []
    for number, size in enumerate(args.sizes):
        alice.slide = f"send-bench-{int(time.time())}-{number}"
        mine, theirs = (person.call("POST", "/collections/ensure", {"slideId": alice.slide})[0]["collectionId"] for person in (alice, bob))
        print(f"Making one of {size:,} annotations...")
        alice.call("POST", f"/collections/{mine}/import", collection_rows(size))
        runs = {way: [] for way in args.ways}
        # Both ways in turn, so neither gets the emptier database.
        for _ in range(args.repeats):
            for person in (alice, bob):
                person.refresh()
                person.messaging.refresh()
            for way in args.ways:
                message, sent = send(alice, bob, mine, way)
                rows, looked = opened(bob, message, way)
                assert len(rows["annotations"]) == size and len(rows["cellCounts"]) == COUNTS, f"{way} opened with rows missing"
                runs[way].append({"send": sent, "open": looked, "add": add(bob, message, way, theirs)})
        results += [{"annotations": size, "way": way, "steps": summary(runs[way])} for way in args.ways]
    return results


def edit_for(args, collection_id, pairs, editors, first_colour):
    """Everyone editing at once for as long as was asked, and how long each edit took."""
    alice = Person(args, args.username)
    colours = itertools.count(first_colour)
    deadline = time.time() + args.seconds

    def edit(person):
        took, failed = [], 0
        for turn in itertools.count():
            if time.time() > deadline:
                return took, failed
            started = time.perf_counter()
            try:
                alice.call("PUT", "/annotations/bulk", {"collectionId": collection_id, "ids": pairs[person * 10 + turn % 10], "colour": f"#{next(colours):06X}"})
                took.append(ms_since(started))
            except urllib.error.HTTPError:
                failed += 1
            time.sleep(args.edit_every)

    with ThreadPoolExecutor(editors) as pool:
        everyone = list(pool.map(edit, range(editors)))
    return [ms for took, _ in everyone for ms in took], sum(failed for _, failed in everyone)


def run_editing(args, alice, bob):
    """The biggest size, sent over and over for as long as people are editing it.
    First with nothing sent, for what an edit takes anyway."""
    alice.slide = f"send-bench-{int(time.time())}-editing"
    collection_id = alice.call("POST", "/collections/ensure", {"slideId": alice.slide})[0]["collectionId"]
    rows = collection_rows(max(args.sizes))
    alice.call("POST", f"/collections/{collection_id}/import", rows)
    ids = [row["id"] for row in rows["annotations"]]
    results = []
    for number, (editors, way) in enumerate(itertools.product(args.editors, ("nothing", *args.ways))):
        # Each person has their own, so an edit only ever waits for a send.
        pairs = [(ids[i], ids[-1 - i]) for i in range(editors * 10)]
        alice.refresh()
        alice.messaging.refresh()
        bob.refresh()
        # In a process of their own. Reading a whole collection here would hold up
        # threads beside it, and look like the store being slow.
        with ProcessPoolExecutor(1) as pool:
            edits = pool.submit(edit_for, args, collection_id, pairs, editors, first_colour=number * 100_000)
            sent = []
            while not edits.done():
                if way == "nothing":
                    time.sleep(0.2)
                    continue
                message, _ = send(alice, bob, collection_id, way)
                seen, _ = opened(bob, message, way)
                sent.append((message, as_text(seen), torn(seen, pairs)))
            took, failed = edits.result()
        changed = sum(as_text(opened(bob, message, way)[0]) != then for message, then, _ in sent)
        results.append({"editors": editors, "way": way, "edits": len(took), "failed": failed, "median": statistics.median(took), "p95": percentile(took, 0.95), "slowest": max(took),
                        "sent": len(sent), "moments": len({then for _, then, _ in sent}), "torn": sum(t for _, _, t in sent), "changed": changed})
    return results


def main(argv=None):
    args = parse_args(argv)
    alice, bob = Person(args, args.username), Person(args, args.to)
    sizes = run_sizes(args, alice, bob)
    print("Sending while people edit...")
    editing = run_editing(args, alice, bob) if args.editors else []
    print()
    print(report(sizes, editing))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as file:
            json.dump({"repeats": args.repeats, "editors": args.editors, "editEvery": args.edit_every, "sizes": sizes, "editing": editing}, file, indent=2)
    # What it's for: a version that's two moments at once, or that moves, isn't one.
    bad = [e for e in editing if e["torn"] or e["changed"] or e["failed"]]
    if bad:
        raise SystemExit(f"Not every version was one moment, or an edit failed: {bad}")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as error:
        raise SystemExit(f"{error.url} said {error.code}: {error.read().decode(errors='replace')[:300]}") from None
