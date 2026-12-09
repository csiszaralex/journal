#!/usr/bin/env bash
# Every page under src/app/(app) must call requirePageSession() itself: the
# layout's check does not keep the page's data out of an RSC response. See
# requirePageSession in src/lib/auth.ts for why.
#
# Usage: scripts/check-page-guards.sh
set -euo pipefail

missing=$(find 'src/app/(app)' -name 'page.tsx' -print0 \
  | xargs -0 grep -L 'await requirePageSession()' || true)

if [ -n "$missing" ]; then
  echo "These pages do not call requirePageSession():" >&2
  echo "$missing" >&2
  exit 1
fi
echo "page guards: every (app) page calls requirePageSession()"
