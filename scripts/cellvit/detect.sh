#!/usr/bin/env bash
# Run CellViT++ on one slide and write a file the viewer imports as cell counts.
# Runs in the Ubuntu-24.04 WSL distro set up as in README.md:
#
#   wsl -d Ubuntu-24.04 -- bash scripts/cellvit/detect.sh SLIDE [CLASSIFIER] [BATCH]
#
# CLASSIFIER is a head in checkpoints/classifier/sam-h (default midog).
# BATCH is patches per step (default 4, drop to 2 if the GPU runs out).
#
# With ~/.config/cellvit-live/key in place the run is also live: each batch
# shows in the viewer's AI panel as it finishes (docs/live-detection.md).
# LIVE=0 turns that off, SLIDE_ID names the slide if the tiler's id isn't the
# file name, HUB_URL points at a hub that isn't on localhost:5180.
set -euo pipefail

slide=$(realpath "$1")
head=${2:-midog}
batch=${3:-4}
scripts=$(dirname "$(dirname "$(realpath "$0")")")
cellvit=${CELLVIT_HOME:-$HOME/CellViT-plus-plus}
name=$(basename "${slide%.*}")
out=$HOME/cellvit-output/$name-$head
model="CellViT++ SAM-H x40"
live=$out/live.ndjson
live_key=$HOME/.config/cellvit-live/key
started=$(date +%s%3N)

cd "$cellvit"
mkdir -p "$out"
rm -f "$live"

relay=
finish_live() {
  # A run that died still ends, so the viewer doesn't wait on it forever.
  .venv/bin/python "$scripts/cellvit/live_output.py" close "$live" 2>/dev/null || true
  for _ in $(seq 60); do kill -0 "$relay" 2>/dev/null || return 0; sleep 1; done
  kill "$relay" 2>/dev/null || true
}
if [[ ${LIVE:-1} == 1 && -f $live_key ]] && command -v python.exe >/dev/null; then
  export PYTHONPATH="$scripts/cellvit${PYTHONPATH:+:$PYTHONPATH}"
  export CELLVIT_LIVE_FILE=$live CELLVIT_LIVE_SLIDE=${SLIDE_ID:-$name} CELLVIT_LIVE_MODEL=$model CELLVIT_LIVE_CLASSIFIER=$head
  CELLVIT_LIVE_OFFSET=$(.venv/bin/python -c 'import sys; sys.path.insert(0, sys.argv[1]); from cellvit_to_app import bounds_origin; print(*bounds_origin(sys.argv[2]), sep=",")' "$scripts" "$slide")
  export CELLVIT_LIVE_OFFSET
  # The relay runs on Windows, where the hub's localhost is.
  CELLVIT_LIVE_KEY=$(cat "$live_key") WSLENV=CELLVIT_LIVE_KEY \
    python.exe "$(wslpath -w "$scripts/cellvit/live_relay.py")" "$(wslpath -w "$live")" --hub "${HUB_URL:-http://localhost:5180}" &
  relay=$!
  trap finish_live EXIT
  echo "Live: batches go to ${HUB_URL:-http://localhost:5180} as slide ${SLIDE_ID:-$name}"
fi

# The checkpoints predate torch 2.6, when torch.load started refusing them by default.
export TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1 HSA_ENABLE_DXG_DETECTION=1
.venv/bin/python cellvit/detect_cells.py \
  --model checkpoints/CellViT-SAM-H-x40-AMP.pth \
  --classifier_path "checkpoints/classifier/sam-h/$head.pth" \
  --batch_size "$batch" --enforce_amp \
  --outdir "$out" --geojson \
  process_wsi --wsi_path "$slide"

run_id=$( [[ -f $live ]] && head -1 "$live" | .venv/bin/python -c 'import json, sys; print(json.load(sys.stdin)["runId"])' || cat /proc/sys/kernel/random/uuid)
finished=$(date +%s%3N)
convert() {
  .venv/bin/python "$scripts/cellvit_to_app.py" "$slide" "$out/$1" "$out/$2" \
    --run "runId=$run_id" "model=$model" "classifier=$head" "startedAt=$started" "finishedAt=$finished"
}
convert "${name}_cell_detection.geojson" "${name}_for_app.geojson"
convert "${name}_cells.geojson" "${name}_cells_for_app.geojson"
windows="\\\\wsl.localhost\\Ubuntu-24.04${out//\//\\}"
echo "Import as cell counts: $windows\\${name}_for_app.geojson"
echo "Load as cell outlines (AI panel): $windows\\${name}_cells_for_app.geojson"
