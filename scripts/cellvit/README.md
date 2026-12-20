# CellViT++ on the RX 7800 XT

[CellViT++](https://github.com/TIO-IKIM/CellViT-plus-plus) runs on whole
slides outside the app, in WSL, on the AMD card. Its GeoJSON is shifted into
the tiler's pixel space and imported into a collection as cell counts, one per
class.

```bash
# from the repo root, in PowerShell or any shell on Windows
wsl -d Ubuntu-24.04 -- bash scripts/cellvit/detect.sh ~/slides/002.mrxs            # midog head
wsl -d Ubuntu-24.04 -- bash scripts/cellvit/detect.sh ~/slides/003.mrxs lizard 2   # another head, batch 2
```

It ends by printing two `\\wsl.localhost\...` paths:

- `<slide>_for_app.geojson`: import it into a collection, and each class
  becomes a cell count.
- `<slide>_cells_for_app.geojson`: every nucleus outline, with the run's
  model, classifier and times. Load it in the AI panel (toolbar, sparkle icon).
  Outlines are simplified by up to 1 px (`--simplify`), which takes them from
  ~35 points to ~9 and the file from ~600 to ~150 bytes a cell: a whole
  slide's has to fit in a browser string (~512 MB).

The full-slide runs are kept in `tiler/data/detections`, through Git LFS like the
slides: `git lfs pull --include "tiler/data/detections/**"` to get them.

| Slide | Labels | Cells | Where |
|---|---|---|---|
| 002 | midog | 1,824 | `002-midog_cells_for_app.geojson` |
| 003 | midog | 2,831,875 | `003_cells_for_app.geojson` |
| 003 | lizard | 2,831,875 | `003-lizard_cells_for_app.geojson` |
| 003 | panoptils | 2,831,875 | `003-panoptils_cells_for_app.geojson` |
| liver, 15 sections | lizard, midog, pannuke | 714,753 each | `liver-lizard`, `liver-midog`, `liver-pannuke` |

Load the `.geojson` ones in the AI panel. The liver ones are folders of what each
section sent live, to put back with `live_relay.py` (see Z-stacks below).

## Live

With the hub running and the ingest key in place, every run is also live:
the AI panel on that slide shows its outlines appearing as batches finish,
with a progress bar, time left and latency, for everyone looking at the
slide. The protocol is in `docs/live-detection.md`.

- `live_output.py` (imported by CellViT++) writes each finished batch to
  `live.ndjson` in the output folder.
- `live_relay.py` runs on Windows, started by `detect.sh`, and posts each line
  to the hub. WSL's NAT networking can't reach the hub on `localhost`.
- The key: `Detections:IngestKey` in the hub's user secrets, and the same
  string in `~/.config/cellvit-live/key` in WSL. Without the file the run
  isn't live; `LIVE=0` turns it off anyway.

```bash
# once: a key for the hub, and the same one for detect.sh
key=$(python -c "import secrets; print(secrets.token_urlsafe(32))")
dotnet user-secrets set Detections:IngestKey "$key" --project realtime-hub
wsl -d Ubuntu-24.04 -- bash -c "mkdir -p ~/.config/cellvit-live && umask 077 && printf %s '$key' > ~/.config/cellvit-live/key"
```

In the AI panel each run is one layer, on or off. A live run's outlines
still have the cells CellViT++ finds twice where patches overlap until it
finishes. Loading the run's `_cells_for_app.geojson` then replaces it with
the cleaned one. **Open in Cell Count** saves the run to the collection you're in as
a cell count group, one count per class, with repeats a few pixels apart
dropped (up to 100,000 cells). **Open in Annotations** saves an annotation
per outline (up to 5,000), and each opens its panel on that group. Both save
only the types picked, if any are: on a whole slide, click Mitotic to save
just those. **Timings CSV** has every
batch's detect, send, hub and draw times.

## Area runs from the viewer

`runner.py` runs what people ask for in the AI panel: an area they've drawn,
with the model they pick. It needs the key above, and runs on Windows:

```bash
python scripts/run_all.py --detect     # with everything else
python scripts/cellvit/runner.py       # or on its own
```

It runs `detect.sh` with `AREA` set, one at a time, and the output goes in
`~/cellvit-output/<slide>-<head>-<first 8 of the run id>`. `detect.sh` waits if
another run has the GPU, including one started by hand. The same works by hand,
in level-0 pixels of the slide as the tiler serves it:

```bash
wsl -d Ubuntu-24.04 -e env AREA='[40000,60000,44000,60000,44000,64000,40000,64000]' bash scripts/cellvit/detect.sh ~/slides/003.mrxs lizard
```

The two NuCLS heads aren't offered: their checkpoints don't name their
classes, which CellViT++ needs. A new head goes in `CLASSIFIERS` in
`runner.py`. `area.py` (imported by CellViT++) picks the patches and cells.

## Z-stacks

```powershell
wsl -d Ubuntu-24.04 -- bash scripts/cellvit/stack.sh tiler/data/liver lizard
```

Runs every section of a volume `volume-prep` made, in slice order, and shows
them as one live run. Stop it whenever you like: sections already done are kept,
and running it again does the rest. Results are in
`~/cellvit-output/liver-lizard`, a folder per section. The pixel size comes from
the volume's `registration.json`, as CellViT++ can't read it from these TIFFs.

| Stack | Sections | One section | All of them |
|---|---|---|---|
| liver (0.274 µm/px) | 15 | 5.5 min, 49,000 cells | about 1 h 25 min |
| kliver (0.46 µm/px) | 47 | 7 min, 38,000 cells | about 5 h 30 min |

Timed on one section of each with lizard and scaled by the patches in the rest.
It shares the card with `detect.sh` by taking turns, so an area run asked for
meanwhile starts once the section in progress is done.

The hub forgets runs when it restarts. To put one back, from the repo root with
`CELLVIT_LIVE_KEY` set:

```powershell
python scripts/cellvit/live_relay.py tiler/data/detections/liver-lizard
```

None of the labels tried suit the mouse `liver` stack. On its liver lobe `pannuke` goes from
13% to 41% Neoplastic between neighbouring sections, and both it and `lizard` call
about 46% of cells connective. Go by where the cells are there, not their types.
For the intestine on the same slides use `lizard`, which is trained on human colon.

## Which slide file

Run CellViT++ on the slide file the viewer is showing (the tiler reads
`tiler/data` unless `Slides:DataPath` says otherwise), or the outlines land
in the wrong place. Copy slides into WSL first
(`cp -r /mnt/c/.../tiler/data/002.mrxs /mnt/c/.../tiler/data/002 ~/slides/`),
because reading them through `/mnt/c` is slow.

Classifier heads in `checkpoints/classifier/sam-h`: midog (`Mitotic`,
`Hard-Negative`), consep, lizard, nucls_main, nucls_super, ocelot, panoptils.
`pannuke` in place of a head keeps CellViT++'s own labels (`Neoplastic`,
`Inflammatory`, `Connective`, `Dead`, `Epithelial`). All of them find the same
cells and only label them differently.

## What the import needs, and why `cellvit_to_app.py` exists

- CellViT++ writes coordinates from the corner of openslide's bounds, the
  scanned area that MIRAX always records. The tiler serves the whole slide, so
  without the shift every dot lands in the empty corner. For 002 the shift is
  (+9153, +102664).
- It writes a bare list of features, one `MultiPoint` per class, with the
  class colour as `[r, g, b]`. The viewer's import reads that as one count per
  class, in its colour.
- It writes no per-cell scores, so the import's score cut-off has nothing to
  cut on. `type_prob` is lost inside CellViT++ anyway: the classifier step
  stores `int(probability)`, which is always 0
  (`postprocessing_cupy.py`, `convert_batch_to_graph_nodes`).

## Measured

| Slide | Size, µm/px | Result |
|---|---|---|
| 000 (CMU-1) | 7436 x 15494, 3.72 | Refused: CellViT++ needs under 0.75 µm/px. This copy is heavily downsampled |
| 002 | 72448 x 152080, 0.3225, tissue in a 10439 x 7641 box | 144 s for the whole run, 82 batches of 4 at 1.4-1.9 s each. 1824 cells, 9 `Mitotic` |

002 is not H&E (green and magenta), and CellViT++ is trained on H&E, so its
counts there show that the pipeline works, not that they're accurate. 0.3225 µm/px is
also rescaled to 0.25, which CellViT++ warns about. 003 (0.234 µm/px) is the
closest to what the model expects.

Peak VRAM wasn't measured: `rocm-smi` doesn't work under WSL. Batch 4 with
`--enforce_amp` ran without running out on the 16 GB card.

## Setup, as done on this machine

No Windows reboot at any point. `wsl --shutdown` only restarts WSL.

1. **Driver**: Adrenalin 26.11.2 was already installed, newer than the 26.2.2
   AMD lists for ROCm 7.2.1 on WSL. Nothing to install.
2. **Distro on F:**. C: had 20 GB free and ROCm plus PyTorch take about 30 GB.
   The first attempt filled C: to 1 GB and corrupted the distro's package database.
   ```powershell
   wsl --install -d Ubuntu-24.04 --location F:\WSL\Ubuntu-24.04 --no-launch
   ```
   It has since moved to D:, an SSD. F: is a hard drive, and every area run
   loads the code and model from it first. `wsl --terminate` isn't enough for
   the move, the disk stays in use until everything in WSL is shut down.
   ```powershell
   docker desktop stop
   wsl --shutdown
   wsl --manage Ubuntu-24.04 --move D:\WSL\Ubuntu-24.04
   docker desktop start
   ```
3. **`%UserProfile%\.wslconfig`**, then `wsl --shutdown`. Swap defaults to C:,
   so it's moved too:
   ```ini
   [wsl2]
   memory=24GB
   swap=16GB
   swapFile=F:\\WSL\\swap.vhdx
   ```
4. **ROCm 7.2.1 and librocdxg**, as root. `--no-dkms`: there's no kernel
   driver in WSL, `librocdxg` talks to the Windows driver instead.
   ```bash
   apt-get install -y build-essential git wget curl libopenslide0 libvips42 libsnappy-dev
   wget https://repo.radeon.com/amdgpu-install/7.2.1/ubuntu/noble/amdgpu-install_7.2.1.70201-1_all.deb
   apt-get install -y ./amdgpu-install_7.2.1.70201-1_all.deb && apt-get update
   amdgpu-install -y --usecase=rocm --no-dkms
   wget https://github.com/ROCm/librocdxg/releases/download/v1.2.2/rocdxg-roct_1.2.2_amd64.deb
   apt-get install -y ./rocdxg-roct_1.2.2_amd64.deb
   usermod -a -G render,video ewanm
   printf 'export HSA_ENABLE_DXG_DETECTION=1\nexport PATH=$PATH:/opt/rocm/bin\n' > /etc/profile.d/rocdxg.sh
   ```
   `rocminfo` then lists `gfx1101`, `AMD Radeon RX 7800 XT`.
5. **CellViT++ at `463c5c4` in a Python 3.10 venv** (its pins predate 3.12),
   with AMD's PyTorch 2.9.1 wheels. They're the "lw" builds, which load
   ROCm from `/opt/rocm`, so step 4 has to come first.
   ```bash
   curl -LsSf https://astral.sh/uv/install.sh | sh
   git clone https://github.com/TIO-IKIM/CellViT-plus-plus.git ~/CellViT-plus-plus && cd ~/CellViT-plus-plus
   git checkout 463c5c4 && uv venv --python 3.10 .venv
   R=https://repo.radeon.com/rocm/manylinux/rocm-rel-7.2.1
   uv pip install --python .venv/bin/python \
     "$R/torch-2.9.1%2Brocm7.2.1.lw.gitff65f5bc-cp310-cp310-linux_x86_64.whl" \
     "$R/torchvision-0.24.0%2Brocm7.2.1.gitb919bd0c-cp310-cp310-linux_x86_64.whl" \
     "$R/torchaudio-2.9.0%2Brocm7.2.1.gite3c6ee2b-cp310-cp310-linux_x86_64.whl" \
     "$R/triton-3.5.1%2Brocm7.2.1.gita272dfa8-cp310-cp310-linux_x86_64.whl"
   printf 'torch==2.9.1+rocm7.2.1.lw.gitff65f5bc\ntorchvision==0.24.0+rocm7.2.1.gitb919bd0c\ntorchaudio==2.9.0+rocm7.2.1.gite3c6ee2b\ntriton==3.5.1+rocm7.2.1.gita272dfa8\n' > /tmp/rocm-pins.txt
   uv pip install --python .venv/bin/python -r requirements.txt --constraint /tmp/rocm-pins.txt "sentry-sdk<2"
   # requirements.txt has both python-snappy and snappy (SnapPy, topology), and SnapPy overwrites it
   uv pip uninstall --python .venv/bin/python snappy python-snappy
   uv pip install --python .venv/bin/python --reinstall python-snappy==0.7.3
   git apply /mnt/c/Users/ewanm/Documents/Github/Diss-Project/scripts/cellvit/cellvit-rocm.patch
   patch -p1 -d .venv/lib/python3.10/site-packages < /mnt/c/Users/ewanm/Documents/Github/Diss-Project/scripts/cellvit/pathopatch-bounds.patch
   uvx gdown 1Q38iiKgjtnggtzjOsBfqG9HhKvWYmHox -O checkpoints/CellViT-SAM-H-x40-AMP.pth
   ```
6. **Check**: `.venv/bin/python check_environment.py` names the card with
   16.96 GB, then stops at its CuPy section. That's expected, see below.

## What the patches change, and why

`cellvit-rocm.patch` (the CellViT++ clone):

- **No CuPy.** AMD's `amd-cupy` 13.5.1 is built for ROCm 6 and fails on
  `libamdhip64.so.6`. CuPy's own `cupy-rocm-7-0` needs numpy 2, and CellViT++
  is pinned to numpy 1.23 (scipy 1.8.1, pandas 1.4.3, tensorflow 2.12).
  `cellvit/utils/array_backend.py` uses CuPy if it imports and numpy/scipy
  otherwise, and the seven `.get()` calls become `to_numpy()`, which also
  works with CuPy. The model still runs on the GPU. Only the labelling after it
  runs on the CPU. The CPU `DetectionCellPostProcessor` in the repo isn't a
  drop-in: it has no `wsi`, `classifier` or `binary`, which the batch actors use.
- **Ray sees no GPU.** Ray looks for `/dev/kfd` or the NVIDIA tools, and
  neither exists under WSL's DXG. Its actors ask for `num_gpus=0.1`, so they would never
  start. `ray.init` now gets `torch.cuda.device_count()`.
- **Actors that never start.** Each actor reserves 8 CPUs, and there are at least 4.
  On 12 cores only one starts, and the batches sent to the others wait forever.
  The CPUs are now split between the actors.
- **Empty batches.** A batch with no cells crashed on `torch.stack([])`
  before reaching the classifier.
- **Memory on big slides.** 003 is ~3,650 batches of ~830 cells, about three
  million before the repeats at patch edges go. `detect_cells.py` runs
  `inference_memory.py`, which kept every batch in Ray's object store until
  the end, each with a token per cell that only `--graph` uses: it filled
  24 GB, Ray spilled 19 GB to disk, and its out-of-memory guard kept killing
  the workers it needed to read them back. Then each cell's contour, as lists
  of Python ints, was ~7.5 KB, and the outputs were each written as one
  `ujson` string. Now each batch is collected as soon as its actor finishes
  (`ray.wait`) and its object freed, tokens are dropped unless `--graph` is
  on, contours are kept as `int32` arrays, and `cells.json` and
  `cells.geojson` are written a cell at a time. The output on 002 is
  identical to before.
- **Live output.** With `CELLVIT_LIVE_FILE` set, each collected batch also
  goes to `live_output.py`. Without it nothing else changes.
- **Area.** With `CELLVIT_AREA` set, only patches that touch it are run, and
  cells centred outside it are dropped. No patches with tissue exits with 3.

`pathopatch-bounds.patch` (installed `pathopatch` 1.0.2, unchanged in
1.0.10): the tissue mask came from `slide.get_thumbnail`, which covers
the whole slide, and was compared with DeepZoom levels made with
`limit_bounds=True`, which cover only the bounds. The two never match for a
slide with bounds, so every MIRAX slide failed its shape assertion. It now
reads the bounds region itself.

Its loader also drops patches that turn out to be mostly background, and
crashed if that was every patch in the last batch, which a small area can hit.

## Licence

Apache 2.0 with a Commons Clause: no commercial use without permission. Cite
both CellViT papers (see `LICENSE` in their repo).
