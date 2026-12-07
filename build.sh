#!/usr/bin/env bash
# One command to refresh the dashboard:
#   ./build.sh [path/to/Factor-Investor-Raw-Dataset.xlsx]
# 1. Export the dataset (emails removed)  2. Lock it with the password  3. Run the safety check
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env.local ]]; then
  echo "STOP: .env.local is missing. Copy .env.example to .env.local and set DASHBOARD_PASSWORD." >&2
  exit 1
fi
set -a; source .env.local; set +a

PYTHON="${PYTHON:-../.venv/bin/python}"
"$PYTHON" -I scripts/export_data.py "$@"
node scripts/encrypt.mjs
"$PYTHON" -I scripts/safety_check.py
