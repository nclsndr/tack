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
# Each recording writes to TACK_VIDEO_OUT, by default apps/website/docs/public/videos/features,
# which Git ignores: the videos are never committed. A local build shows them with
# TACK_MEDIA_URL=/videos; upload.sh publishes them.
#   <name>.av1.mp4      SVT-AV1 preset 1, CRF 42, screen-content mode: the file AV1 browsers play
#   <name>.h264.mp4     x264 CRF 30, tune stillimage: the fallback for browsers without AV1
#   <name>-poster.webp  the poster, lossless
# Both videos keep only the frames that change (mpdecimate, variable frame rate), are 4:2:0 and are
# converted and tagged BT.709. The settings are the smallest that kept text as crisp as a lossless
# master, measured against AV1/VP9/H.264/HEVC at several quality levels; the next CRF steps up
# show ringing or bleeding colour around glyphs. TACK_VIDEO_REUSE_FRAMES=1 skips the build and the
# recording and re-encodes the frames already in the lab.
# TACK_VIDEO_LAB picks the lab folder (default: $TMPDIR/tack-video-lab); keep it outside every
# Tack checkout.
#
# 1. Builds the npm packages from this checkout, packs them and installs the tarballs into a
#    throwaway npm prefix, as `bun run install:local` does for the global one.
# 2. For each recording: rebuilds the world (setup-world.sh), puts theme.tape in front of the
#    recording's tape, fills the preset and runs VHS in a clean environment, in the recording's lab
#    folder: raw frames and the poster screenshot. Then encodes them into the output folder. An agent marker such as
#    CLAUDECODE, inherited from the shell that runs this, makes `tack explore` refuse to start
#    (apps/cli/src/cli/human/terminal-context.ts), so VHS starts under `env -i`.
#
# Needs: bun, node, npm, vhs (brew install vhs, which brings ffmpeg with libsvtav1 and libx264),
# tree and cwebp (brew install tree webp).
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
checkout=$(cd "$here/../.." && pwd)
names=("$@")
[ ${#names[@]} -gt 0 ] || names=(preview-first projects-explore)
out=${TACK_VIDEO_OUT:-$checkout/apps/website/docs/public/videos/features}
lab=${TACK_VIDEO_LAB:-${TMPDIR:-/tmp}/tack-video-lab}
reuse=${TACK_VIDEO_REUSE_FRAMES:-}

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

bin="$lab/prefix/bin"
node_dir=$(dirname "$(command -v node)")
brew_dir=$(dirname "$(command -v vhs)")
mkdir -p "$out"
if [ -z "$reuse" ]; then
  rm -rf "$lab"
  mkdir -p "$lab/tgz"
  (cd "$checkout" && bun scripts/package/build.command.ts "$lab/pkg") >/dev/null
  (cd "$lab/tgz" && npm pack "$lab/pkg/cli" "$lab/pkg/docs" --silent) >/dev/null
  npm_config_prefix="$lab/prefix" npm install --global "$lab"/tgz/*.tgz --silent >/dev/null
  "$bin/tack" --version | head -1
fi

# Composes VHS's two frame layers, restores the padding in the terminal background, keeps only the
# frames that change, and converts to BT.709 4:2:0, tagged on the frames so the encoders keep it.
compose() { # width height padding
  echo "[0][1]overlay,pad=$1:$2:$3:$3:color=0x011422,mpdecimate,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
}
level() { ffprobe -v error -select_streams v -show_entries stream=level -of csv=p=0 "$1"; }

for name in "${names[@]}"; do
  read -r preset scenario <<<"$(recording_of "$name")"
  read -r width height font <<<"$(size_of "$preset")"
  width=${TACK_VIDEO_WIDTH:-$width}
  height=${TACK_VIDEO_HEIGHT:-$height}
  font=${TACK_VIDEO_FONT_SIZE:-$font}
  echo "$name: $preset ${width}x${height}, font ${font}, world $scenario"

  run="$lab/$name"
  if [ -z "$reuse" ]; then
    PATH="$bin:$PATH" "$here/setup-world.sh" "$lab/world" "$scenario" >/dev/null
    rm -rf "$run"
    mkdir -p "$run"
    cat "$here/theme.tape" "$here/$name.tape" |
      sed -e "s/@NAME@/$name/g" -e "s/@WIDTH@/$width/" -e "s/@HEIGHT@/$height/" \
        -e "s/@FONT_SIZE@/$font/" -e "s/@PADDING@/$font/" >"$run/$name.tape"
    (cd "$run" && env -i HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 \
      PATH="$bin:$node_dir:$brew_dir:/usr/local/bin:/usr/bin:/bin" \
      TACK_DEMO_LAB="$lab/world" TACK_DEMO_BIN="$bin" TACK_DEMO_NODE="$node_dir" \
      TACK_DEMO_RC="$here/session.zsh" vhs -q "$name.tape")
  fi

  # H.264 level 4.0 holds 8192 macroblocks a frame; the wide preset needs 5.0.
  h264_level=4.0
  [ $((((width + 15) / 16) * ((height + 15) / 16))) -le 8192 ] || h264_level=5.0
  layers=(-framerate 30 -i "$run/frames/frame-text-%05d.png" -framerate 30 -i "$run/frames/frame-cursor-%05d.png")
  ffmpeg -loglevel error -nostats -y "${layers[@]}" -filter_complex "$(compose "$width" "$height" "$font")" \
    -fps_mode vfr -c:v libsvtav1 -preset 1 -crf 42 -g 300 -svtav1-params tune=0:scm=1 \
    -movflags +faststart -an "$out/$name.av1.mp4"
  ffmpeg -loglevel error -nostats -y "${layers[@]}" -filter_complex "$(compose "$width" "$height" "$font")" \
    -fps_mode vfr -c:v libx264 -preset slower -tune stillimage -crf 30 -g 300 \
    -profile:v high -level:v "$h264_level" -movflags +faststart -an "$out/$name.h264.mp4"
  cwebp -quiet -lossless -z 9 "$run/$name-poster.png" -o "$out/$name-poster.webp"
  printf '%s codecs: av01.0.%02dM.08, avc1.6400%02x\n' "$name" "$(level "$out/$name.av1.mp4")" \
    "$(level "$out/$name.h264.mp4")"
done
ls -l "$out"
