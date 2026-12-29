#!/bin/zsh
set -eu
cd "$(dirname "$0")"
if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements.txt
fi
npm ci --ignore-scripts --no-audit
.venv/bin/python build_demo.py
.venv/bin/python publish.py
exec .venv/bin/python -m http.server 8741 --bind 127.0.0.1 --directory _public
