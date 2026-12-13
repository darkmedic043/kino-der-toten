#!/bin/bash
# prep.sh: raw/*.png (gen.sh) -> the build's inputs here: <material>.jpg at 1024, the window/door atlases winat.jpg, doorat.jpg,
# and the signs and poster sheet at full size (on magenta, keyed out in the build)
cd "$(dirname "$0")"
WIN="win_curtain win_blind win_dark win_venetian win_net win_shop win_cracked win_paper"   # winat cells, left to right, top row first (build_fallow_map.py WIN_CELLS)
DOOR="door_panel door_glass door_plank door_metal"   # doorat cells (DOOR_CELLS)
for f in raw/*.png; do n=$(basename "$f" .png); case $n in win_*|door_*) continue;; sign_*|post_*) [ "$f" -nt "$n.jpg" ] && ffmpeg -v error -y -i "$f" -q:v 2 "$n.jpg" && echo "$n.jpg"; continue;; esac   # signs and posters: full size, keyed out by fallow_textures.signat
  [ "$f" -nt "$n.jpg" ] && ffmpeg -v error -y -i "$f" -vf scale=1024:1024:flags=lanczos -q:v 2 "$n.jpg" && echo "$n.jpg"; done
atlas() {   # atlas <out> <cols> <rows> <cell w> <cell h> <names...>
  out=$1 c=$2 r=$3 w=$4 h=$5; shift 5; args=() i=0 lay=()
  for n in "$@"; do f=raw/$n.png; [ -f "$f" ] || { echo "$out: missing $f"; return; }; args+=(-i "$f"); lay+=("$(( i % c * w ))_$(( i / c * h ))"); i=$((i+1)); done
  fc=""; for k in $(seq 0 $((i-1))); do fc+="[$k:v]scale=$w:$h:flags=lanczos,setsar=1[v$k];"; done
  for k in $(seq 0 $((i-1))); do fc+="[v$k]"; done; fc+="xstack=inputs=$i:layout=$(IFS='|'; echo "${lay[*]}")"
  ffmpeg -v error -y "${args[@]}" -filter_complex "$fc" -q:v 2 "$out" && echo "$out"
}
atlas winat.jpg 4 2 256 384 $WIN
atlas doorat.jpg 4 1 256 384 $DOOR
