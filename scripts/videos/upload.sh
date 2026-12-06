#!/usr/bin/env bash
# Uploads rendered recordings to the media bucket, the Cloudflare R2 bucket the site's
# TACK_MEDIA_URL serves, through R2's S3-compatible API.
#
#   scripts/videos/upload.sh <features|guides> [--apply]
#
# Takes every <name>.webm, <name>.mp4 and <name>-poster.png in TACK_VIDEO_OUT, by default
# apps/website/docs/public/videos/<folder>, where record.sh writes them, and puts each one at
# <folder>/<file> in the bucket, with its content type and a cache lifetime. Without --apply it
# only lists what it would upload. A re-upload replaces the files under the same names.
#
# Environment, for --apply:
#   R2_ACCOUNT_ID         the Cloudflare account that holds the bucket
#   R2_ACCESS_KEY_ID      an R2 API token's access key: Object Read & Write, on this bucket only
#   R2_SECRET_ACCESS_KEY  that token's secret
#   TACK_MEDIA_BUCKET     the bucket (default: tackup-media)
#   TACK_MEDIA_ENDPOINT   the S3 endpoint (default: https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com)
#
# Needs: curl 7.75 or later, for --aws-sigv4.
set -euo pipefail

folder=${1:?pass the folder: features or guides}
apply=${2:-}
case $folder in
  features | guides) ;;
  *) echo "unknown folder: $folder (features or guides)" >&2; exit 1 ;;
esac
case $apply in
  "" | --apply) ;;
  *) echo "unknown option: $apply (only --apply)" >&2; exit 1 ;;
esac

here=$(cd "$(dirname "$0")" && pwd)
checkout=$(cd "$here/../.." && pwd)
source_dir=${TACK_VIDEO_OUT:-$checkout/apps/website/docs/public/videos/$folder}
bucket=${TACK_MEDIA_BUCKET:-tackup-media}
# A day in every cache, then a week served stale while the cache fetches the new file: a re-render
# reaches readers within a day without a purge.
cache_control="public, max-age=86400, stale-while-revalidate=604800"

content_type_of() {
  case $1 in
    *.webm) echo video/webm ;;
    *.mp4) echo video/mp4 ;;
    *-poster.png) echo image/png ;;
  esac
}

shopt -s nullglob
files=()
for file in "$source_dir"/*.webm "$source_dir"/*.mp4 "$source_dir"/*-poster.png; do
  files+=("$file")
done
if [ ${#files[@]} -eq 0 ]; then
  echo "no recordings in $source_dir: render them with scripts/videos/record.sh" >&2
  exit 1
fi

if [ "$apply" != --apply ]; then
  echo "Nothing was uploaded. ${#files[@]} files planned for bucket $bucket:"
  for file in "${files[@]}"; do
    printf '  put  %s/%s  %s  %s bytes\n' "$folder" "$(basename "$file")" \
      "$(content_type_of "$file")" "$(wc -c <"$file" | tr -d ' ')"
  done
  echo "Next: scripts/videos/upload.sh $folder --apply"
  exit 0
fi

: "${R2_ACCESS_KEY_ID:?set R2_ACCESS_KEY_ID}" "${R2_SECRET_ACCESS_KEY:?set R2_SECRET_ACCESS_KEY}"
if [ -z "${TACK_MEDIA_ENDPOINT:-}" ]; then
  : "${R2_ACCOUNT_ID:?set R2_ACCOUNT_ID}"
fi
endpoint=${TACK_MEDIA_ENDPOINT:-https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com}

for file in "${files[@]}"; do
  key="$folder/$(basename "$file")"
  # The credentials go to curl on its standard input, so they never show in the process list.
  printf 'user = "%s:%s"\n' "$R2_ACCESS_KEY_ID" "$R2_SECRET_ACCESS_KEY" |
    curl --config - --fail-with-body --silent --show-error --output /dev/null \
      --aws-sigv4 "aws:amz:auto:s3" \
      --header "Content-Type: $(content_type_of "$file")" \
      --header "Cache-Control: $cache_control" \
      --upload-file "$file" "$endpoint/$bucket/$key"
  echo "  put  $key"
done
echo "Uploaded ${#files[@]} files to bucket $bucket."
