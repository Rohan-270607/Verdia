#!/bin/sh
# Mac and Linux: sh start.sh
cd "$(dirname "$0")" || exit 1
if [ ! -f .venv/ready ]; then
  echo "Setting up for the first time. This needs the internet once."
  python3 -m venv .venv && .venv/bin/python -m pip install --disable-pip-version-check -q -r requirements.txt && touch .venv/ready || exit 1
fi
exec .venv/bin/python run.py "$@"
