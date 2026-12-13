#!/bin/bash
# gen.sh <name>...: one gpt-image-2 image per name through Codex, saved as raw/<name>.png (prompts.json)
cd "$(dirname "$0")"; mkdir -p raw
C=$(ls -d ~/.codex/packages/app-server-daemon/releases/*/bin/codex | sort -V | tail -1)
for n in "$@"; do
  P=$(python3 -I -c "import json,sys;d=json.load(open('prompts.json'));n=sys.argv[1];print(d[n]+' '+d[{'win':'_style_win','door':'_style_door','sign':'_style_sign','post':'_style_post'}.get(n.split('_')[0],'_style')])" "$n")
  timeout 600 $C exec --skip-git-repo-check -s workspace-write -C "$PWD" "Use your built-in image generation tool to make exactly ONE image (square unless the description says portrait or landscape; portrait = 2:3, landscape = 3:2) from this description, then save it in the current directory as raw/$n.png and reply only with the path. Description: $P" > raw/$n.log 2>&1
  [ -f raw/$n.png ] && echo "$n ok" || echo "$n FAILED"
done
