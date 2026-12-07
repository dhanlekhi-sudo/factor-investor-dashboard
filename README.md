# Factor Investor Database

A locked, searchable view of Factor's investor database: investor firms, the people at them, and their recent deals. It has tick-box filters, search, a details panel for every row, a Download button (pick the tabs you want and get one Excel file, one page per tab), a guided tour, and a Help & FAQ panel that explains each term.

## Open it

Go to the site link and type the password. Ask Factor for the password.

## How the data is protected

- **No emails on the site.** Email addresses are removed before anything leaves the data owner's computer. The site only shows whether an email is on file.
- **Everything else is encrypted.** The data is locked with AES-256-GCM. The key comes from the password through PBKDF2-SHA256 with 600,000 rounds, so guessing passwords is slow. This repo only holds the locked file (`docs/data.enc`), never the readable data.
- **Nothing leaves your browser.** The data is unlocked in your browser. The page loads nothing from other sites, sends nothing anywhere, saves nothing on your device unless you press Download, and is hidden from search engines. Excel files are built in the browser (`docs/xlsx.js`, no outside libraries) and never include emails.
- **It locks itself** after 30 minutes without use, or when you press Lock.
- **A safety check blocks bad commits.** Before every commit it scans the files and stops if it finds a data file, an email address, a record ID, a name from the dataset, or the password.

Anyone who has the password can see everything on the page, so share it only with people who should see the data. To cut someone off, change the password and rebuild.

## Update the data

1. Rebuild the investor files: `investor-contacts/scripts/run_all.sh` (in the parent folder).
2. In this folder, run `./build.sh`. It exports the data (emails removed), locks it, and runs the safety check.
3. Commit and push `docs/data.enc`.

## Change the password

1. Put the new password in `.env.local` (`DASHBOARD_PASSWORD=...`, at least 16 characters). This file is never committed.
2. Run `./build.sh`, then commit and push.
3. Share the new password with the people who need it.

## What's in the repo

| Path | What it is |
|---|---|
| `docs/index.html`, `docs/app.js`, `docs/style.css` | The site (served by GitHub Pages from `docs/`) |
| `docs/xlsx.js` | Builds the Excel download in the browser (no outside libraries) |
| `docs/data.enc` | The locked data |
| `scripts/export_data.py` | Reads the dataset and removes emails and internal CRM fields |
| `scripts/encrypt.mjs` | Locks the data with the password (Node's built-in crypto only) |
| `scripts/safety_check.py` | Blocks commits that contain readable data or secrets |
| `build.sh` | Runs all three steps |
| `.env.example` | Shows the one setting needed (the password) |
