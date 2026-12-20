"""Lists a z-stack's sections and counts the patches in each, for stack.sh.

    python stack.py FOLDER OUT SLIDE_ID

FOLDER is a volume volume-prep made. Writes OUT/stack.json, which
live_relay.py reads to send the sections to the hub as one run, and prints the
pixel size then each section's file name. Run with the CellViT++ environment's
Python, from its folder.
"""

import json
import logging
import sys
import uuid
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

# CellViT++ wants one, but only the pixel size changes what it does.
MAGNIFICATION = 20
WORKERS = 4


def sections(folder):
    """(microns per pixel, section files in slice order), as the tiler has them."""
    registration = json.loads((Path(folder) / "registration.json").read_text(encoding="utf-8"))
    files = [s["file"] for s in sorted(registration["sections"], key=lambda s: s["order"])]
    return registration["canvas"]["mpp"], files


def patches(path, mpp):
    """How many patches CellViT++ will look at, found the way it does."""
    from cellvit.inference.wsi_meta import load_wsi_meta
    from pathopatch.patch_extraction.dataset import LivePatchWSIConfig, LivePatchWSIDataset

    logging.disable(logging.INFO)
    logger = logging.getLogger(__name__)
    properties = {"slide_mpp": mpp, "magnification": MAGNIFICATION}
    _, target = load_wsi_meta(wsi_path=Path(path), wsi_properties=properties, resolution=0.25, logger=logger)
    config = LivePatchWSIConfig(wsi_path=str(path), wsi_properties=properties, patch_size=1024, patch_overlap=6.25,
                                target_mpp=target, apply_prefilter=True, filter_patches=False, target_mpp_tolerance=0.035)
    return len(LivePatchWSIDataset(slide_processor_config=config, logger=logger))


def main(folder, out, slide_id):
    folder, out = Path(folder), Path(out)
    mpp, files = sections(folder)
    with ProcessPoolExecutor(WORKERS) as pool:
        counts = list(pool.map(patches, [folder / f for f in files], [mpp] * len(files)))
    out.mkdir(parents=True, exist_ok=True)
    (out / "stack.json").write_text(json.dumps({
        # A new one each time, as the hub won't add to a run that has ended.
        "runId": str(uuid.uuid4()),
        "slideId": slide_id,
        "sections": [{"name": Path(f).stem, "patches": n} for f, n in zip(files, counts)],
    }, indent=1), encoding="utf-8")
    print(mpp, *files, sep="\n")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
