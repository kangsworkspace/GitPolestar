#!/bin/zsh
# The pictures in README (npm run build first): docs/images/{ko,en}/{graph,predict,merge,start}.png
# ⛔ Throwaway repositories, a throwaway profile, the fake gh and a temp git config — nothing of this Mac.
#    Open every picture before publishing: check-public can't read what is drawn in them.
#   scripts/readme-images.sh [outdir]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/images}
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=$T/gitconfig TMPDIR=$T/
printf '[user]\n\tname = mina\n\temail = mina@shop-web.test\n[init]\n\tdefaultBranch = main\n' > "$T/gitconfig"
for LANG_ in ko en; do
  for SCENE in graph predict merge start; do
    R=""; W=""
    case $SCENE in
      graph) R=$(zsh "$HERE/smoke-repo.sh") ;;
      predict) R=$(zsh "$HERE/m4c-repo.sh") ;;
      merge) R=$(zsh "$HERE/conflict-repo.sh") ;;
      start) W=1 ;;
    esac
    G=$(mktemp -d); S=$(mktemp -d)
    cp "$HERE/fake-gh/sample-prs.json" "$G/prs.json"
    [[ $SCENE == start ]] && echo 1 > "$G/auth"
    FAKE_GH_DIR=$G TAIL_GH=$HERE/fake-gh/gh TAIL_LANG=$LANG_ TAIL_HOME=$T \
    TAIL_SMOKE_OUT=$S TAIL_SMOKE_REPO=$R TAIL_SMOKE_WELCOME=$W TAIL_SMOKE_README=$SCENE \
      "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$S/log.txt" 2>&1 &
    P=$!; for i in $(seq 60); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
    if [[ ! -f $S/$SCENE.png ]]; then echo "✕ $LANG_/$SCENE"; cat "$S/log.txt"; exit 1; fi
    mkdir -p "$OUT/$LANG_"
    cp "$S/$SCENE.png" "$OUT/$LANG_/$SCENE.png"
    echo "✓ $LANG_/$SCENE"
  done
done
