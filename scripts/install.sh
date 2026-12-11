#!/usr/bin/env bash
# Install the pinned Pi version and our plugin into it (one command):  scripts/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."
npm install -g @earendil-works/pi-coding-agent@1.8.0
pi install "$PWD/plugin"
pi list
