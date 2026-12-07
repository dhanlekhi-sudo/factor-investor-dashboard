"""Safety check: make sure no readable investor data or secrets go into the repo.

Runs at the end of build.sh and before every commit (git pre-commit hook).
It scans every file git would commit and stops (exit 1) if it finds:
- a data file type (.xlsx, .csv, .pdf, data .json) or the .env.local secrets file
- an email address
- a Firm ID or Contact ID (INV-#### / CON-#####)
- a person's name or a firm name from the dataset, in plain text
- the dashboard password itself
- a locked data file that is not properly encrypted

Usage: python -I scripts/safety_check.py
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "build" / "data.json"
ENC = ROOT / "docs" / "data.enc"

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}")
ID_RE = re.compile(r"\b(INV-\d{4}|CON-\d{5})\b")
BAD_EXT = {".xlsx", ".xls", ".csv", ".pdf", ".tsv"}
ALLOWED_EMAILS = {"noreply@anthropic.com"}  # commit attribution only


def files_to_commit() -> list[Path]:
    try:
        out = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
            cwd=ROOT, capture_output=True, text=True, check=True,
        ).stdout
        return [ROOT / p for p in out.splitlines() if p and (ROOT / p).is_file()]
    except (subprocess.CalledProcessError, FileNotFoundError):
        # Not a git repo yet: scan everything except ignored folders/secrets.
        skip_dirs = {".git", "build", "node_modules"}
        files = []
        for p in ROOT.rglob("*"):
            if p.is_file() and not (set(p.relative_to(ROOT).parts) & skip_dirs) and p.name not in {".env.local", ".env"}:
                files.append(p)
        return files


def read_password() -> str:
    env = ROOT / ".env.local"
    if env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("DASHBOARD_PASSWORD="):
                return line.split("=", 1)[1].strip()
    return os.environ.get("DASHBOARD_PASSWORD", "")


def main() -> int:
    problems: list[str] = []
    files = files_to_commit()
    password = read_password()

    names: set[str] = set()
    if DATA.exists():
        data = json.loads(DATA.read_text(encoding="utf-8"))
        for c in data["contacts"]:
            n = (c.get("Full Name") or "").strip()
            if len(n) >= 6 and " " in n:
                names.add(n)
        for f in data["firms"]:
            n = (f.get("Firm") or "").strip()
            if len(n) >= 14:
                names.add(n)
    else:
        print("note: build/data.json not found, so the name check is skipped (run build.sh first).")

    for p in files:
        rel = p.relative_to(ROOT).as_posix()
        if p.name in {".env.local", ".env"}:
            problems.append(f"{rel}: secrets file would be committed")
            continue
        if p.suffix.lower() in BAD_EXT:
            problems.append(f"{rel}: data file type {p.suffix} is not allowed in the repo")
            continue
        if p.suffix.lower() == ".json":
            problems.append(f"{rel}: .json files are not allowed (plain data risk)")
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # binary (e.g. image): nothing readable to leak

        if rel == "docs/data.enc":
            try:
                payload = json.loads(text)
                ct = base64.b64decode(payload["ct"], validate=True)
                assert payload.get("cipher") == "AES-256-GCM" and payload.get("iter", 0) >= 600_000
                assert len(ct) > 1000
            except Exception as exc:  # noqa: BLE001 - any failure means "not safely locked"
                problems.append(f"{rel}: not a valid locked file ({exc})")
            continue

        for m in EMAIL_RE.finditer(text):
            if m.group(0).lower() not in ALLOWED_EMAILS:
                problems.append(f"{rel}: email address found ({m.group(0)})")
                break
        if ID_RE.search(text):
            problems.append(f"{rel}: Firm/Contact ID found ({ID_RE.search(text).group(0)})")
        if password and password in text:
            problems.append(f"{rel}: the dashboard password is written in this file")
        hits = [n for n in names if n in text]
        if hits:
            problems.append(f"{rel}: {len(hits)} names from the dataset in plain text, e.g. {hits[:3]}")

    if problems:
        print("SAFETY CHECK FAILED. Nothing should be committed until these are fixed:")
        for x in problems:
            print("  -", x)
        return 1
    print(f"Safety check passed: {len(files)} files scanned, no readable data or secrets.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
