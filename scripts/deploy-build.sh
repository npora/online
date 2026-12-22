#!/usr/bin/env bash
set -euo pipefail
npm ci --ignore-scripts
npm ci --prefix request/website --ignore-scripts
node --test www/*.test.mjs react/worker.test.mjs scripts/{deploy-*,prepare-admin-assets,preview-admin}.test.mjs
node scripts/check-openapi.mjs
mkdir -p .build
for site in vue react request; do
  bash scripts/build-site.sh "$site" | tee ".build/$site.log"
  candidate="$(sed -n 's/^Candidate checkout: //p' ".build/$site.log")"
  test -d "$candidate"
  if [[ "$site" == request ]]; then
    export REQUEST_SOURCE_DIR="$candidate"
    export REQUEST_SITE_DIR="$candidate/.online/request/website"
    echo "REQUEST_SITE_DIR=$REQUEST_SITE_DIR" >> "$GITHUB_ENV"
  else
    export "${site^^}_DIST=$candidate/dist"
    echo "${site^^}_DIST=$candidate/dist" >> "$GITHUB_ENV"
  fi
done
npm audit --prefix "$REQUEST_SITE_DIR" --audit-level high
npm --prefix "$REQUEST_SITE_DIR" test
"$REQUEST_SITE_DIR/node_modules/.bin/playwright" install --with-deps chromium firefox webkit
npm --prefix "$REQUEST_SITE_DIR" run test:browser
node scripts/check-admin.mjs --demo
node scripts/check-www.mjs
# Bootstrap from trusted old pins only. Never execute the older online checkout.
if [[ -n "${PREVIOUS_SHA:-}" ]]; then
  [[ "$PREVIOUS_SHA" =~ ^[a-f0-9]{40}$ ]]
  git merge-base --is-ancestor "$PREVIOUS_SHA" HEAD
  for site in vue react; do
    git show "$PREVIOUS_SHA:$site/source.env" > ".build/$site.previous"
    if ! cmp -s ".build/$site.previous" "$site/source.env"; then
      cp ".build/$site.previous" "$site/source.env"
      bash scripts/build-site.sh "$site" | tee ".build/$site.previous.log"
      git restore "$site/source.env"
    fi
  done
fi
for site in vue react; do
  previous=""
  if [[ -f ".build/$site.previous.log" ]]; then
    previous="$(sed -n 's/^Candidate checkout: //p' ".build/$site.previous.log")/dist"
  fi
  var="${site^^}_DIST"
  node scripts/deploy-assets.mjs "$site" "${!var}" "$previous"
done
