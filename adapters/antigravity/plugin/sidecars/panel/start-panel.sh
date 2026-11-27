#!/bin/sh
set -eu
PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
PLUGIN_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"

if [ -f "$PLUGIN_DIR/runtime/ui-server.mjs" ]; then
  exec node "$PLUGIN_DIR/runtime/ui-server.mjs"
elif [ -f "$HOME/.memory-cabinet/runtime/ui-server.mjs" ]; then
  exec node "$HOME/.memory-cabinet/runtime/ui-server.mjs"
else
  exec node "$PLUGIN_DIR/../../../packages/ui/server.mjs"
fi
