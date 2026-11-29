#!/bin/sh
set -eu
PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
PLUGIN_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

if [ -f "$PLUGIN_DIR/runtime/stop-sync.mjs" ]; then
  exec node "$PLUGIN_DIR/runtime/stop-sync.mjs"
elif [ -f "$HOME/.memory-cabinet/runtime/stop-sync.mjs" ]; then
  exec node "$HOME/.memory-cabinet/runtime/stop-sync.mjs"
else
  exec node "$SCRIPT_DIR/stop-sync.mjs"
fi
