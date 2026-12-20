#!/usr/bin/env bash
# Run CellViT++ on every section of a z-stack, shown in the viewer as one run.
#
#   wsl -d Ubuntu-24.04 -- bash scripts/cellvit/stack.sh FOLDER [CLASSIFIER] [BATCH]
#
# FOLDER is a volume volume-prep made, like tiler/data/liver, and CLASSIFIER is as
# in detect.sh. Sections that are
# already done are kept, so running it again after a stop carries on. Results go
# in ~/cellvit-output/FOLDER-CLASSIFIER, a folder per section. It's live if
# detect.sh would be, and LIVE, SLIDE_ID and HUB_URL do the same here.
set -euo pipefail

stack=$(realpath "$1")
head=${2:-midog}
batch=${3:-4}
# The model's own labels need no head.
classifier=()
[[ $head == pannuke ]] || classifier=(--classifier_path "checkpoints/classifier/sam-h/$head.pth")
scripts=$(dirname "$(realpath "$0")")
out=$HOME/cellvit-output/$(basename "$stack")-$head
live_key=$HOME/.config/cellvit-live/key

cd "${CELLVIT_HOME:-$HOME/CellViT-plus-plus}"
mkdir -p "$HOME/.cache"
# The checkpoints predate torch 2.6, when torch.load started refusing them by default.
export TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1 HSA_ENABLE_DXG_DETECTION=1
echo "Counting the patches in each section"
listed=$(PYTHONPATH=$PWD .venv/bin/python "$scripts/stack.py" "$stack" "$out" "${SLIDE_ID:-$(basename "$stack")}")
mapfile -t files < <(grep -A 10000 -m 1 -E '^[0-9.]+$' <<<"$listed")
mpp=${files[0]}
files=("${files[@]:1}")

export PYTHONPATH=$scripts CELLVIT_LIVE_SLIDE=${SLIDE_ID:-$(basename "$stack")}
export CELLVIT_LIVE_MODEL="CellViT++ SAM-H x40" CELLVIT_LIVE_CLASSIFIER=$head

finished() { tail -n 1 "$1" 2>/dev/null | grep -q '"type": *"finish".*"failed": *false'; }
# A section that didn't get to its end still has one, so the relay moves on.
ended() {
  .venv/bin/python "$scripts/live_output.py" close "$1" 2>/dev/null || true
  [[ -f $1 ]] || { mkdir -p "$(dirname "$1")"; echo '{"type":"finish","finishedAt":0,"failed":true,"cells":null}' > "$1"; }
}

# Before the relay starts, or it would take an old failure for this run's.
for file in "${files[@]}"; do
  live=$out/${file%.*}/live.ndjson
  finished "$live" || rm -f "$live"
done
relay=
finish() {
  for file in "${files[@]}"; do ended "$out/${file%.*}/live.ndjson"; done
  [[ -n $relay ]] || return 0
  for _ in $(seq 120); do kill -0 "$relay" 2>/dev/null || return 0; sleep 1; done
  kill "$relay" 2>/dev/null || true
}
trap finish EXIT
if [[ ${LIVE:-1} == 1 && -f $live_key ]] && command -v python.exe >/dev/null; then
  CELLVIT_LIVE_KEY=$(cat "$live_key") WSLENV=CELLVIT_LIVE_KEY \
    python.exe "$(wslpath -w "$scripts/live_relay.py")" "$(wslpath -w "$out")" --hub "${HUB_URL:-http://localhost:5180}" &
  relay=$!
fi

failed=0
for i in "${!files[@]}"; do
  section=$out/${files[i]%.*}
  live=$section/live.ndjson
  label="$((i + 1)) of ${#files[@]}, ${files[i]}"
  if finished "$live"; then echo "$label: already done"; continue; fi
  mkdir -p "$section"
  # One at a time with detect.sh, and between sections a run that's waiting gets its go.
  if ! (
    flock 9
    began=$SECONDS
    CELLVIT_LIVE_FILE=$live .venv/bin/python cellvit/detect_cells.py \
      --model checkpoints/CellViT-SAM-H-x40-AMP.pth \
      "${classifier[@]}" \
      --batch_size "$batch" --enforce_amp \
      --outdir "$section" --geojson \
      process_wsi --wsi_path "$stack/${files[i]}" \
      --wsi_properties "{\"slide_mpp\":$mpp,\"magnification\":20}" 9>&- > "$section/log" 2>&1 &&
      echo "$label: done in $((SECONDS - began))s"
  ) 9>"$HOME/.cache/cellvit-detect.lock"; then
    failed=$((failed + 1))
    ended "$live"
    echo "$label: failed, see $section/log"
  fi
done
echo "Results: \\\\wsl.localhost\\Ubuntu-24.04${out//\//\\}"
[[ $failed == 0 ]] || { echo "$failed failed. Run it again to retry them."; exit 1; }
