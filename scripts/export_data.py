"""Export the investor raw dataset to build/data.json for the dashboard.

What goes in (everything is encrypted with the password before it leaves this computer):
- Contacts keep their email addresses (Dhan, Dec 6: "put emails on the dashboard"), plus "Email on file" and the email status.
- Firms keep their general contact (often an info@ email).
- Internal CRM fields (Monday IDs, outreach status, last contact) are left out.
- The Matches tab (client startup work) is left out.

Usage: python -I scripts/export_data.py [path/to/Factor-Investor-Raw-Dataset.xlsx]
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = ROOT.parent / "investor-contacts" / "master" / "Factor-Investor-Raw-Dataset.xlsx"
OUT = ROOT / "build" / "data.json"


DROP = {
    "Firms": {"Monday Org ID", "Monday Cap ID", "Monday Status"},
    "Contacts": {"Monday Contact ID", "Monday Response Status", "Monday Last Contact"},
    "Deals": set(),
}


def clean(value):
    """Turn a cell into a JSON-friendly value and hide anything email-like."""
    if value is None:
        return None
    if isinstance(value, (dt.datetime, dt.date)):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
        return value
    return value


def read_table(wb, name: str) -> list[dict]:
    rows = list(wb[name].iter_rows(values_only=True))
    header = [h for h in rows[0]]
    out = []
    for raw in rows[1:]:
        if not any(v is not None for v in raw):
            continue
        rec = dict(zip(header, raw))
        out.append(rec)
    return out


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    if not src.exists():
        sys.exit(f"Data file not found: {src}")
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)

    # As-of date from the Read me title, e.g. "(as of December 6, 2026)"
    title = str(next(wb["Read me"].iter_rows(values_only=True))[0] or "")
    m = re.search(r"as of ([A-Za-z]+ \d{1,2}, \d{4})", title)
    as_of = m.group(1) if m else dt.date.today().strftime("%B %-d, %Y")

    firms_raw = read_table(wb, "Firms")
    contacts_raw = read_table(wb, "Contacts")
    deals_raw = read_table(wb, "Deals")
    glossary_raw = read_table(wb, "Glossary")

    firms = []
    for r in firms_raw:
        in_monday = r.get("In Monday")
        r["In Monday CRM"] = "No" if (in_monday in (None, "New")) else "Yes"
        rec = {k: clean(v) for k, v in r.items() if k not in DROP["Firms"]}
        firms.append(rec)

    contacts = []
    for r in contacts_raw:
        r["Email on file"] = "Yes" if r.get("Email") else "No"
        rec = {k: clean(v) for k, v in r.items() if k not in DROP["Contacts"]}
        contacts.append(rec)

    deals = [{k: clean(v) for k, v in r.items()} for r in deals_raw]
    glossary = [{k: clean(v) for k, v in r.items()} for r in glossary_raw]

    n_email = sum(1 for c in contacts if c.get("Email"))

    data = {
        "asOf": as_of,
        "firms": firms,
        "contacts": contacts,
        "deals": deals,
        "glossary": glossary,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Exported {len(firms):,} firms, {len(contacts):,} contacts, {len(deals):,} deals, "
        f"{len(glossary)} glossary rows (as of {as_of}). {n_email:,} contact emails included. -> {OUT.relative_to(ROOT)}"
    )


if __name__ == "__main__":
    main()
