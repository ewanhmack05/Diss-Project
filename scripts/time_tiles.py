"""Times loading a screenful of a slide's tiles, the way the viewer does:
first from a part of the slide nobody's looked at yet, then the same tiles
again. Screens are put on tissue, found from the biggest tiles at 1/64
zoom, since blank glass tiles are tiny. Read only. Standard library only.

    python scripts/time_tiles.py --tiler https://diss-tiler.example.io
    python scripts/time_tiles.py --tiler http://localhost:5095 --json tiles.json
"""
import argparse
import http.client
import json
import math
import statistics
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

# A 1600x900 screen of 256px tiles, with the part tiles at the edges.
SCREEN_TILES = (8, 5)
# A browser opens six connections to one host.
CONNECTIONS = 6
POOL = ThreadPoolExecutor(CONNECTIONS)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--tiler", default="http://localhost:5095", help="tiler URL (default: %(default)s)")
    parser.add_argument("--slide", default="003", help="slide id (default: %(default)s)")
    parser.add_argument("--screens", type=int, default=5, help="screens to load, each from a fresh part of the slide (default: %(default)s)")
    parser.add_argument("--skip", type=int, default=0, help="leave out the busiest few - ones an earlier run has loaded (default: %(default)s)")
    parser.add_argument("--json", help="also write every timing to this file")
    return parser.parse_args(argv)


def top_level(width, height, tile_size):
    """Zoomify's z for full resolution - z 0 is one tile."""
    return math.ceil(math.log2(max(width, height) / tile_size))


# Each tile this many levels up covers 64 x 64 at full resolution.
SURVEY_LEVELS_UP = 6


def screen(width, height, tile_size, centre):
    """(z, x, y) for one screenful at full resolution around centre, a
    (x, y) tile at the survey level, kept on the slide."""
    z = top_level(width, height, tile_size)
    across, down = math.ceil(width / tile_size), math.ceil(height / tile_size)
    w, h = SCREEN_TILES
    scale = 2 ** SURVEY_LEVELS_UP
    left = min(max(0, centre[0] * scale + scale // 2 - w // 2), across - w)
    top = min(max(0, centre[1] * scale + scale // 2 - h // 2), down - h)
    return [(z, x, y) for y in range(top, top + h) for x in range(left, left + w)]


def busiest(sizes, count):
    """The count biggest survey tiles - {(x, y): bytes} - biggest first."""
    return sorted(sizes, key=lambda tile: (-sizes[tile], tile))[:count]


_connections = threading.local()


def fetch(url):
    """Over a kept-alive connection per thread, as a browser keeps them, so
    it isn't timing a TLS handshake for every tile."""
    parts = urllib.parse.urlsplit(url)
    connection = getattr(_connections, parts.netloc, None)
    if connection is None:
        kind = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
        connection = kind(parts.netloc, timeout=120)
        setattr(_connections, parts.netloc, connection)
    started = time.perf_counter()
    connection.request("GET", parts.path)
    response = connection.getresponse()
    size = len(response.read())
    if response.status != 200:
        raise SystemExit(f"{url} -> {response.status}")
    return (time.perf_counter() - started) * 1000, size


def load(tiler, slide, tiles):
    """Every tile's time and the whole screen's, six at once."""
    urls = [f"{tiler}/slides/{urllib.parse.quote(slide)}/TileGroup0/{z}-{x}-{y}.jpg" for z, x, y in tiles]
    started = time.perf_counter()
    results = list(POOL.map(fetch, urls))
    return {"screen_ms": (time.perf_counter() - started) * 1000, "tile_ms": [ms for ms, _ in results],
            "bytes": sum(size for _, size in results)}


def main(argv=None):
    args = parse_args(argv)
    tiler = args.tiler.rstrip("/")
    with urllib.request.urlopen(f"{tiler}/slides/{urllib.parse.quote(args.slide)}") as response:
        slide = json.load(response)
    survey = top_level(slide["width"], slide["height"], slide["tileSize"]) - SURVEY_LEVELS_UP
    scale = slide["tileSize"] * 2 ** SURVEY_LEVELS_UP
    grid = [(x, y) for y in range(math.ceil(slide["height"] / scale)) for x in range(math.ceil(slide["width"] / scale))]
    found = POOL.map(lambda t: fetch(f"{tiler}/slides/{urllib.parse.quote(args.slide)}/TileGroup0/{survey}-{t[0]}-{t[1]}.jpg")[1], grid)
    sizes = dict(zip(grid, found))
    runs = []
    for centre in busiest(sizes, args.skip + args.screens)[args.skip:]:
        tiles = screen(slide["width"], slide["height"], slide["tileSize"], centre)
        runs.append({"first": load(tiler, args.slide, tiles), "again": load(tiler, args.slide, tiles)})
    for kind in ("first", "again"):
        screens = [r[kind]["screen_ms"] for r in runs]
        tiles = [ms for r in runs for ms in r[kind]["tile_ms"]]
        print(f"{kind}: screen median {statistics.median(screens):.0f}ms (slowest {max(screens):.0f}ms), "
              f"tile median {statistics.median(tiles):.0f}ms, {runs[0][kind]['bytes'] / 1024:.0f} KB a screen")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as out:
            json.dump({"slide": args.slide, "tiles_per_screen": SCREEN_TILES[0] * SCREEN_TILES[1], "runs": runs}, out, indent=2)


if __name__ == "__main__":
    main()
