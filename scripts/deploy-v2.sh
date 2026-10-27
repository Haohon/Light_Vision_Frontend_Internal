#!/usr/bin/env bash
# Deploys the v2 frontend to the s5-web-v2 container (it serves ./dist on :4200).
#
#   scripts/deploy-v2.sh            build, swap in, check the live site
#   scripts/deploy-v2.sh rollback   put the previous build back
#
# The build goes to dist-next first and is swapped in only when it is
# complete, so the site never serves half a build. Asset files of the build
# being replaced are carried over: a browser still running the old page loads
# its chunks by their old names, and a missing chunk crashed it.
#
# One previous build is kept, outside this folder, for a rollback:
# /opt/s5/backups/frontend-previous. Until 27 Oct each deploy left a
# dist-prev-<time> folder here, eight of them in one day.
set -euo pipefail
cd "$(dirname "$0")/.."

PREVIOUS=/opt/s5/backups/frontend-previous
LIVE_URL=http://127.0.0.1:4200/v2/

served_bundle() { curl -s "$LIVE_URL" | grep -o 'assets/index-[^"]*\.js' | head -1; }

if [ "${1:-}" = rollback ]; then
  [ -f "$PREVIOUS/index.html" ] || { echo "no previous build in $PREVIOUS" >&2; exit 1; }
  rm -rf dist-rollback && cp -r "$PREVIOUS" dist-rollback
  cp -r --update=none dist/assets/. dist-rollback/assets/
  rm -rf "$PREVIOUS.tmp" && mv dist "$PREVIOUS.tmp" && mv dist-rollback dist
  rm -rf "$PREVIOUS" && mv "$PREVIOUS.tmp" "$PREVIOUS"
  echo "rolled back; now serving $(served_bundle)"
  exit 0
fi

ionice -c3 nice -n 10 npx vite build --outDir dist-next --emptyOutDir --logLevel warn
[ -f dist-next/index.html ] || { echo "build failed: no dist-next/index.html" >&2; exit 1; }
cp -r --update=none dist/assets/. dist-next/assets/

mkdir -p "$(dirname "$PREVIOUS")"
rm -rf "$PREVIOUS.tmp"
mv dist "$PREVIOUS.tmp"
mv dist-next dist
rm -rf "$PREVIOUS" && mv "$PREVIOUS.tmp" "$PREVIOUS"

built="$(grep -o 'assets/index-[^"]*\.js' dist/index.html | head -1)"
served="$(served_bundle)"
echo "built  $built"
echo "served $served"
[ "$built" = "$served" ] || { echo "the live site is not serving the new build yet" >&2; exit 1; }
