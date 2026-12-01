#!/bin/sh
set -eu
node /app/scripts/self-host-key.mjs "$@"
exec node /app/dist/cli/index.js "$@"
