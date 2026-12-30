#!/bin/bash
# Stands in for xcrun, for altool only. It never starts Apple's tool.
[ "$1" = altool ] || exec /usr/bin/xcrun "$@"
shift
ops="$(mktemp)"; printf '%s\n' "$FAKE_OPS_TEXT" | tr '|' '\n' > "$ops"
FAKE_OPS="$ops" FAKE_ARGS="$(mktemp)" exec "$FAKE" "$@"
