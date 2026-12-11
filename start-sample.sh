#!/bin/sh
# Starts made-up data: no options for the walk-through, --filled for a year of data.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js was not found. Install Node.js 22 or newer, then run this again."; exit 1; }
[ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22')" = "true" ] || { echo "Skallary needs Node.js 22 or newer. Install it, then run this again."; exit 1; }
exec node --import tsx scripts/start-sample.ts "$@"
