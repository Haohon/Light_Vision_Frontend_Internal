#!/usr/bin/env bash
# Deploys the v2 frontend to the s5-web-v2 container (it serves ./dist on :4200).
#
#   scripts/deploy-v2.sh            build, swap in, check the live site
#   scripts/deploy-v2.sh rollback   put the previous build back
#
# The build goes to dist-next first and is swapped in only when it is
# complete, so the site never serves half a build. Asset files of the builds
# from the last KEEP_DAYS are carried over: a browser still running an older
# page loads its chunks by their old names, and a missing chunk crashed it.
# Each build lists its own files in dist/.builds/<epoch>.txt, which is how an
# older one is known to have aged out. (Until 30 Oct every older file was
# carried over for ever: dist/ had reached 107 MB, 30 builds deep.)
#
# One previous build is kept, outside this folder, for a rollback:
# /opt/s5/backups/frontend-previous. Until 27 Oct each deploy left a
# dist-prev-<time> folder here, eight of them in one day.
set -euo pipefail
cd "$(dirname "$0")/.."

PREVIOUS=/opt/s5/backups/frontend-previous
KEEP_DAYS=7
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

# This build's own files, recorded before older ones are added.
mkdir -p dist-next/.builds
ls dist-next/assets > "dist-next/.builds/$(date +%s).txt"

# Older builds' files, while their record is younger than KEEP_DAYS.
shopt -s nullglob
records=(dist/.builds/*.txt)
if [ "${#records[@]}" -eq 0 ] && [ -f dist/index.html ]; then
  # No records yet (the first deploy with them): the files the live page
  # loads -- its index and every chunk they name, followed through -- dated
  # by the live build.
  stamp="$(stat -c %Y dist/index.html)"
  mkdir -p dist/.builds
  node -e '
    const fs = require("fs");
    const dir = "dist/assets/";
    const names = new Set(fs.readdirSync(dir));
    const token = /[\w.-]+-[\w-]{8}\.(?:js|css|svg|png|jpe?g|webp|woff2?|ttf)/g;
    const seen = new Set();
    const queue = [...(fs.readFileSync("dist/index.html", "utf8").match(token) || [])];
    while (queue.length) {
      const name = queue.pop();
      if (seen.has(name) || !names.has(name)) continue;
      seen.add(name);
      if (/\.(js|css)$/.test(name)) queue.push(...(fs.readFileSync(dir + name, "utf8").match(token) || []));
    }
    process.stdout.write([...seen].join("\n") + "\n");
  ' > "dist/.builds/$stamp.txt"
  records=(dist/.builds/*.txt)
fi
cutoff=$(( $(date +%s) - KEEP_DAYS * 86400 ))
for record in "${records[@]}"; do
  [ "$(basename "$record" .txt)" -ge "$cutoff" ] || continue
  cp -p "$record" dist-next/.builds/
  while read -r name; do
    [ -n "$name" ] && [ -f "dist/assets/$name" ] && [ ! -e "dist-next/assets/$name" ] && cp -p "dist/assets/$name" dist-next/assets/
  done < "$record"
done
shopt -u nullglob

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
