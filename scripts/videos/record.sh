#!/usr/bin/env bash
# Records the website's terminal videos with VHS, from this checkout, on a throwaway machine.
#
#   scripts/videos/record.sh [recording...]
#
# Recordings (name: size preset, world scenario, where the website shows it):
#   preview-first      figure  preview   features page, "Under everything", in place of the static
#                                        `tack sync` preview
#   projects-explore   wide    explore   features page, part 02 Projects, under its figure
#
# Size presets, each rendered at twice the width the page shows it at:
#   figure  1240x880   font 24  shown 620x440 in a figure column, 12px text (~82 cols x 25 rows)
#   wide    2160x1320  font 30  shown 1080x660 across the page, 15px text (~116 cols x 31 rows)
# TACK_VIDEO_WIDTH, TACK_VIDEO_HEIGHT and TACK_VIDEO_FONT_SIZE override any preset.
#
# Each recording writes <name>.webm, <name>.mp4 and <name>-poster.png to TACK_VIDEO_OUT, by default
# apps/website/docs/public/videos/features, which Git ignores: the videos are never committed. A
# local build shows them with TACK_MEDIA_URL=/videos; upload.sh publishes them.
# TACK_VIDEO_LAB picks the lab folder (default: $TMPDIR/tack-video-lab); keep it outside every
# Tack checkout.
#
# 1. Builds the npm packages from this checkout, packs them and installs the tarballs into a
#    throwaway npm prefix, as `bun run install:local` does for the global one.
# 2. For each recording: rebuilds the world (setup-world.sh), puts theme.tape in front of the
#    recording's tape, fills the preset and runs VHS in a clean environment. An agent marker such as
#    CLAUDECODE, inherited from the shell that runs this, makes `tack explore` refuse to start
#    (apps/cli/src/cli/human/terminal-context.ts), so VHS starts under `env -i`.
#
# Needs: bun, node, npm, vhs (brew install vhs, which brings ffmpeg), tree (brew install tree).
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
checkout=$(cd "$here/../.." && pwd)
names=("$@")
[ ${#names[@]} -gt 0 ] || names=(preview-first projects-explore)
out=${TACK_VIDEO_OUT:-$checkout/apps/website/docs/public/videos/features}
lab=${TACK_VIDEO_LAB:-${TMPDIR:-/tmp}/tack-video-lab}

recording_of() {
  case $1 in
    preview-first) echo "figure preview" ;;
    projects-explore) echo "wide explore" ;;
    *) echo "unknown recording: $1" >&2; return 1 ;;
  esac
}
size_of() {
  case $1 in
    figure) echo "1240 880 24" ;;
    wide) echo "2160 1320 30" ;;
  esac
}
for name in "${names[@]}"; do recording_of "$name" >/dev/null; done
case $lab/ in
  "$checkout"/*) echo "the lab must be outside the checkout: $lab" >&2; exit 1 ;;
esac

rm -rf "$lab"
mkdir -p "$lab/tgz" "$out"
(cd "$checkout" && bun scripts/package/build.command.ts "$lab/pkg") >/dev/null
(cd "$lab/tgz" && npm pack "$lab/pkg/cli" "$lab/pkg/docs" --silent) >/dev/null
npm_config_prefix="$lab/prefix" npm install --global "$lab"/tgz/*.tgz --silent >/dev/null

bin="$lab/prefix/bin"
node_dir=$(dirname "$(command -v node)")
brew_dir=$(dirname "$(command -v vhs)")
"$bin/tack" --version | head -1

for name in "${names[@]}"; do
  read -r preset scenario <<<"$(recording_of "$name")"
  read -r width height font <<<"$(size_of "$preset")"
  width=${TACK_VIDEO_WIDTH:-$width}
  height=${TACK_VIDEO_HEIGHT:-$height}
  font=${TACK_VIDEO_FONT_SIZE:-$font}
  echo "$name: $preset ${width}x${height}, font ${font}, world $scenario"

  PATH="$bin:$PATH" "$here/setup-world.sh" "$lab/world" "$scenario" >/dev/null
  cat "$here/theme.tape" "$here/$name.tape" |
    sed -e "s/@NAME@/$name/g" -e "s/@WIDTH@/$width/" -e "s/@HEIGHT@/$height/" \
      -e "s/@FONT_SIZE@/$font/" -e "s/@PADDING@/$font/" >"$lab/$name.tape"
  (cd "$out" && env -i HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 \
    PATH="$bin:$node_dir:$brew_dir:/usr/local/bin:/usr/bin:/bin" \
    TACK_DEMO_LAB="$lab/world" TACK_DEMO_BIN="$bin" TACK_DEMO_NODE="$node_dir" \
    TACK_DEMO_RC="$here/session.zsh" vhs -q "$lab/$name.tape")
done
ls -l "$out"
