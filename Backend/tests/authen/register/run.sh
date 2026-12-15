#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 24 or newer, then run this script again." >&2
  exit 1
fi

exec node --test "$SCRIPT_DIR/api.test.js"
