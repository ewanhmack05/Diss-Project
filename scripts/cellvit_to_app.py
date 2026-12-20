"""Make a CellViT++ GeoJSON file importable as cell counts.

CellViT++ writes a bare list of features, with coordinates from the corner of
the slide's bounds - the scanned area openslide reports, always set for MIRAX.
The tiler serves the whole slide, so its pixels start at the slide's corner.
This shifts every coordinate by the bounds origin and wraps the list in a
FeatureCollection. Without the shift every dot lands in the empty corner.

Run with the CellViT++ environment's Python, which has openslide:

    python scripts/cellvit_to_app.py SLIDE.mrxs IN.geojson OUT.geojson [--run KEY=VALUE ...]

--run adds what the viewer shows about the run (runId, model, classifier,
startedAt, finishedAt, area) as the collection's "run" member.
"""

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "cellvit"))
from live_output import TOLERANCE, simplify  # noqa: E402


def shifted(coordinates, dx, dy):
    if coordinates and isinstance(coordinates[0], (int, float)):
        return [coordinates[0] + dx, coordinates[1] + dy, *coordinates[2:]]
    return [shifted(part, dx, dy) for part in coordinates]


def simplified(geometry, tolerance):
    """Polygon and MultiPolygon rings simplified, each kept closed. Anything else as it is."""
    def ring(r):
        closed = len(r) > 1 and r[0] == r[-1]
        kept = simplify(r[:-1] if closed else r, tolerance)
        return kept + [kept[0]] if closed else kept

    kind = geometry.get("type")
    if kind == "Polygon":
        return {**geometry, "coordinates": [ring(r) for r in geometry["coordinates"]]}
    if kind == "MultiPolygon":
        return {**geometry, "coordinates": [[ring(r) for r in p] for p in geometry["coordinates"]]}
    return geometry


DECODER = json.JSONDecoder()
COMPACT = {"separators": (",", ":")}
SPACE = " \t\n\r"


def skip(text, i, chars=SPACE):
    while i < len(text) and text[i] in chars:
        i += 1
    return i


def app_part(part, kind, dx, dy, tolerance):
    """One element of a geometry's coordinates, shifted, and simplified if it's an outline."""
    part = shifted(part, dx, dy)
    # A list of rings is a polygon, whatever the type says, if it comes later.
    if kind is None and part and isinstance(part[0], list) and part[0] and isinstance(part[0][0], list):
        kind = "MultiPolygon"
    if kind == "MultiPolygon":
        return simplified({"type": "Polygon", "coordinates": part}, tolerance)["coordinates"]
    if kind == "Polygon":
        return simplified({"type": "Polygon", "coordinates": [part]}, tolerance)["coordinates"][0]
    return part


def ends_before(text, start, stop):
    """True if the JSON value starting at start closes before stop."""
    depth, in_string, i = 0, False, start
    while i < stop:
        c = text[i]
        if in_string:
            if c == "\\":
                i += 1
            elif c == '"':
                in_string = False
        elif c == '"':
            in_string = True
        elif c in "{[":
            depth += 1
        elif c in "}]":
            depth -= 1
            if depth == 0:
                return True
        i += 1
    return False


def member(key, value):
    return f",{json.dumps(key)}:{json.dumps(value, **COMPACT)}"


def convert(text, out, dx, dy, run=None, tolerance=0):
    """Writes CellViT++'s features as the app's FeatureCollection, one element
    of a coordinates array at a time: a whole slide's outlines decoded at once
    ran out of memory. Returns (features, points or outlines)."""
    i = skip(text, 0)
    if text.startswith("{", i):
        key = text.find('"features"', i)
        if key < 0:
            raise ValueError("expected a list of features or a FeatureCollection")
        i = text.index("[", key)
    elif not text.startswith("[", i):
        raise ValueError("expected a list of features or a FeatureCollection")
    out.write('{"type":"FeatureCollection"' + (member("run", run) if run else "") + ',"features":[')
    features = parts = 0
    i += 1
    while True:
        i = skip(text, i, SPACE + ",")
        if text[i] == "]":
            break
        start = i
        key = text.find('"coordinates"', start)
        if key < 0 or ends_before(text, start, key):
            # No coordinates in this feature (a null geometry), so it's small.
            feature, i = DECODER.raw_decode(text, start)
            out.write(("," if features else "") + json.dumps(feature, **COMPACT))
            features += 1
            continue
        value = skip(text, text.index(":", key) + 1)
        found = re.search(r'"type"\s*:\s*"(\w+)"', text[text.rfind("{", start, key):key])
        kind = found.group(1) if found else None
        out.write(("," if features else "") + '{"geometry":{"coordinates":[')
        j, n = value + 1, 0
        while True:
            j = skip(text, j, SPACE + ",")
            if text[j] == "]":
                j += 1
                break
            part, j = DECODER.raw_decode(text, j)
            out.write(("," if n else "") + json.dumps(app_part(part, kind, dx, dy, tolerance), **COMPACT))
            n += 1
        # The rest of the feature, coordinates taken out, is small.
        window = 1 << 16
        while True:
            skeleton = text[start:value] + "null" + text[j:j + window]
            try:
                feature, end = DECODER.raw_decode(skeleton)
                break
            except json.JSONDecodeError:
                if j + window >= len(text):
                    raise
                window *= 4
        i = j + end - (value - start) - len("null")
        out.write("]" + "".join(member(k, v) for k, v in feature["geometry"].items() if k != "coordinates") + "}")
        out.write("".join(member(k, v) for k, v in feature.items() if k != "geometry") + "}")
        features += 1
        parts += n if feature["geometry"].get("type") in ("MultiPoint", "MultiPolygon") else 0
    out.write("]}")
    return features, parts


def run_member(pairs):
    """KEY=VALUE pairs as a dict, numbers as numbers and lists as lists."""
    run = {}
    for pair in pairs:
        key, _, value = pair.partition("=")
        run[key] = int(value) if value.isdigit() else json.loads(value) if value.startswith("[") else value
    return run


def bounds_origin(slide_path):
    import openslide

    with openslide.OpenSlide(str(slide_path)) as slide:
        props = slide.properties
        return int(props.get(openslide.PROPERTY_NAME_BOUNDS_X, 0)), int(props.get(openslide.PROPERTY_NAME_BOUNDS_Y, 0))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("slide", type=Path)
    parser.add_argument("geojson", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--run", nargs="*", default=[], metavar="KEY=VALUE")
    parser.add_argument("--simplify", type=float, default=TOLERANCE, metavar="PIXELS",
                        help=f"how far an outline may move when simplified (default {TOLERANCE}, 0 for none)")
    args = parser.parse_args(argv)

    dx, dy = bounds_origin(args.slide)
    with open(args.out, "w") as out:
        features, parts = convert(args.geojson.read_text(), out, dx, dy, run_member(args.run), args.simplify)
    print(f"{args.out}: {features} features, {parts} points or outlines, shifted by ({dx}, {dy})")


if __name__ == "__main__":
    sys.exit(main())
