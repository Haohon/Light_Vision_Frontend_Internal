#!/bin/sh
# Deploys the v2 frontend from inside the s5-web-v2 container, which serves
# ./dist on :4200 (added 7 Dec 2026):
#
#   docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh            build, swap in, check
#   docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh rollback   put the previous build back
#
# scripts/deploy-v2.sh does the same job but cannot run on this server: the
# host has no node_modules (they live in the container's volume) and the
# container (node:20-alpine) has no bash or curl. Do not use `npm run build`
# on the live server either: it starts with `rm -rf dist`, so /v2/ answers
# 404 for the ~26 s the build takes, and open pages lose their lazy chunks.
#
# The build goes to dist-next and is swapped in only when it is complete.
# Asset files younger than KEEP_DAYS are carried over (cp -p keeps their
# dates, so they age out), so a page loaded before the deploy still finds its
# chunks. The previous build is kept in node_modules/.cache/v2-previous,
# which git and ESLint ignore; the container's `npm ci` at start clears it.
set -eu
cd "$(dirname "$0")/.."

PREVIOUS=node_modules/.cache/v2-previous
KEEP_DAYS=7
LIVE_URL=http://127.0.0.1:4200/v2/

# On any exit: if a swap was cut short, put the live build back first.
cleanup() {
  if [ ! -d dist ] && [ -d dist-old ]; then mv dist-old dist; fi
  rm -rf dist-next dist-old dist-rollback
}
trap cleanup EXIT

bundle() { grep -o 'assets/index-[^"]*\.js' | head -1; }
own() {
  chown -R 1000:1000 "$1" 2>/dev/null || true
  chmod -R a+rwX "$1"
}
carry_assets() { # $1 = new build folder, $2 = find age test (may be empty)
  [ -d dist/assets ] || return 0
  # shellcheck disable=SC2086
  find dist/assets -type f $2 -exec cp -pn {} "$1/assets/" \;
}

# Swaps a complete build folder in for dist (two renames, microseconds
# apart) and keeps the build it replaces as the previous one.
swap_in() {
  rm -rf dist-old
  if [ -d dist ]; then mv dist dist-old; fi
  mv "$1" dist
  if [ -d dist-old ]; then
    rm -rf "$PREVIOUS"
    mkdir -p "$(dirname "$PREVIOUS")"
    mv dist-old "$PREVIOUS"
  fi
}

if [ "${1:-}" = rollback ]; then
  [ -f "$PREVIOUS/index.html" ] || {
    echo "no previous build in $PREVIOUS" >&2
    exit 1
  }
  rm -rf dist-rollback
  cp -a "$PREVIOUS" dist-rollback
  carry_assets dist-rollback ""
  own dist-rollback
  swap_in dist-rollback
else
  rm -rf dist-next
  ionice -c3 nice -n 10 npx vite build --outDir dist-next --emptyOutDir --logLevel warn
  [ -f dist-next/index.html ] || {
    echo "build failed: no dist-next/index.html" >&2
    exit 1
  }
  carry_assets dist-next "-mtime -$KEEP_DAYS"
  own dist-next
  swap_in dist-next
fi

built=$(bundle <dist/index.html)
served=$(wget -qO- "$LIVE_URL" | bundle)
echo "built  $built"
echo "served $served"
[ "$built" = "$served" ] || {
  echo "the live site is not serving the new build yet" >&2
  exit 1
}
