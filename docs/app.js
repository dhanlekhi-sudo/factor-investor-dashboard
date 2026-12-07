/* Factor Investor Database dashboard.
   All investor data arrives encrypted (data.enc) and is unlocked here, in the browser,
   with the password. Nothing is sent anywhere and nothing is stored on the device. */
"use strict";
(() => {
  // ---------- Small helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
  const fmt = (n) => (n == null || n === "" ? "" : Number(n).toLocaleString("en-US"));
  const isBlank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);
  const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const split = (s, sep) => (s ? [...new Set(String(s).split(sep).map((x) => x.trim()).filter(Boolean))] : []);
  const toArr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const parseDay = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    return m ? { y: +m[1], m: +m[2], d: +m[3], t: Date.UTC(+m[1], +m[2] - 1, +m[3]) } : null;
  };
  const fmtDate = (s, long) => {
    const p = parseDay(s);
    if (!p) return s || "";
    return `${(long ? MONTHS_LONG : MONTHS)[p.m - 1]} ${p.d}, ${p.y}`;
  };
  const safeUrl = (u) => {
    if (!u) return null;
    let s = String(u).trim();
    if (!/^https?:\/\//i.test(s)) {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return null;
      s = "https://" + s;
    }
    try {
      const url = new URL(s);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch {
      return null;
    }
  };

  const ICON = {
    check: '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
    chevR: '<svg class="chev-r" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5"/></svg>',
    x: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    ext: '<svg viewBox="0 0 16 16"><path d="M6.5 3.5h-3v9h9v-3M9.5 3.5h3v3M12.5 3.5L7.5 8.5"/></svg>',
    arrow: '<svg class="arrow" viewBox="0 0 16 16"><path d="M8 3v10M4 9l4 4 4-4"/></svg>',
    info: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><path d="M8 7.5V11M8 5h.01"/></svg>',
  };

  // ---------- Unlock ----------
  const lockForm = $("#lockForm");
  const pwInput = $("#pw");
  const unlockBtn = $("#unlockBtn");
  const lockErr = $("#lockErr");
  let payloadPromise = null;

  const supported = !!(window.crypto && crypto.subtle && window.DecompressionStream && window.TextEncoder);
  if (!supported) {
    lockErr.textContent = "This browser is too old to open the page. Please use a recent Chrome, Safari, Edge or Firefox.";
    unlockBtn.disabled = true;
  }

  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function loadPayload() {
    if (!payloadPromise) {
      payloadPromise = fetch("data.enc", { cache: "no-store" }).then((r) => {
        if (!r.ok) throw Object.assign(new Error("load"), { code: "load" });
        return r.json();
      });
      payloadPromise.catch(() => { payloadPromise = null; });
    }
    return payloadPromise;
  }

  async function unlock(password) {
    const p = await loadPayload();
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64(p.salt), iterations: p.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
    );
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(p.iv) }, key, b64(p.ct));
    } catch {
      throw Object.assign(new Error("bad"), { code: "bad" });
    }
    const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(stream).text());
  }

  lockForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = pwInput.value.trim();
    if (!pw || !supported) return;
    unlockBtn.classList.add("busy");
    unlockBtn.disabled = true;
    lockErr.textContent = "";
    try {
      const data = await unlock(pw);
      pwInput.value = "";
      start(data);
    } catch (err) {
      if (err && err.code === "bad") {
        lockErr.textContent = "That password didn't work. Please try again.";
        lockForm.classList.remove("shake");
        void lockForm.offsetWidth;
        lockForm.classList.add("shake");
        pwInput.select();
      } else {
        lockErr.textContent = "Couldn't load the data. Check your connection and try again.";
      }
    } finally {
      unlockBtn.classList.remove("busy");
      unlockBtn.disabled = false;
    }
  });
  pwInput.focus();

  function lockNow() {
    // Reloading wipes the unlocked data from memory and shows the lock screen again.
    location.reload();
  }

  // ---------- Data model ----------
  const SECTORS = ["Energy Generation", "Mobility", "Energy Storage", "Industrial Chemicals", "Materials", "Mining & Minerals"];
  const TAGS = ["Marine Energy", "Climate-only", "Generalist + climate", "Hardware / deep tech", "Infrastructure / projects", "Dual-use / defense", "Grant / non-dilutive", "LP / allocator"];
  const BANDS_F = ["Active investors", "Strong", "Possible", "Low"];
  const BANDS_C = ["Top contact", "Good", "OK", "Low"];
  const BAND_CLASS = { "Active investors": "b1", "Top contact": "b1", Strong: "b2", Good: "b2", Possible: "b3", OK: "b3", Low: "b4" };
  const STAGE_NAMES = { crowdfunding: "Crowdfunding", non_equity_assistance: "Non-equity help", PE: "Private equity" };
  const STAGE_ORDER = ["Seed", "Early", "Venture", "Growth", "Late", "Infrastructure", "Grant", "Debt", "Private equity", "Secondary", "Post-IPO", "Crowdfunding", "Non-equity help", "ICO"];
  const EMAIL_ORDER = ["Verified email", "Email from Monday CRM", "Email to double-check", "No email on file"];

  let DATA = null;
  let firmsById = new Map();
  let contactsByFirm = new Map();
  let dealsByFirm = new Map();
  let maxDealT = 0;

  const researchGroup = (s) => {
    if (!s) return "Not recorded";
    if (s.startsWith("Web checked")) return "Web checked";
    if (s.startsWith("Desk rated")) return "Desk rated (not verified)";
    if (/not found/i.test(s)) return "Not found on Crunchbase";
    return "Auto-scored from Crunchbase";
  };
  const emailGroup = (c) => {
    if (c["Email on file"] !== "Yes") return "No email on file";
    const s = c["Email Status"] || "";
    if (s === "Apollo verified") return "Verified email";
    if (s.startsWith("From Monday")) return "Email from Monday CRM";
    return "Email to double-check";
  };
  const group = (map, key, row) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  };

  function prepare() {
    firmsById = new Map(DATA.firms.map((f) => [f["Firm ID"], f]));
    contactsByFirm = new Map();
    dealsByFirm = new Map();
    for (const f of DATA.firms) {
      f._sectors = SECTORS.filter((s) => f[s] === "Yes");
      f._tags = TAGS.filter((t) => f[t] === "Yes");
      f._stages = [...new Set(split(f.Stage, ";").map((s) => STAGE_NAMES[s] || s))].sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b));
      f._types = split(f["Investor Category"], "/");
      f._loc = [f.City, f.Country].filter(Boolean).join(", ");
      f._hay = fold([f.Firm, f.Domain, f.Description, f["Score Reason"], f["Sub-sectors"], f.City, f.Country, f["Investor Category"],
        f["Top Industries Funded"], f["Recent Clean Deals"], f["Sectors Funded"], f._sectors.join(" "), f._tags.join(" "), f["Maritime Portfolio Examples"]].join(" "));
    }
    for (const c of DATA.contacts) {
      c._firm = firmsById.get(c["Firm ID"]) || null;
      c._email = emailGroup(c);
      c._hay = fold([c["Full Name"], c.Title, c.Firm, c.City, c["Deal Examples"], c["Latest Deal"], c["Role Type"], c.Email].join(" "));
      group(contactsByFirm, c["Firm ID"], c);
    }
    for (const d of DATA.deals) {
      d._firm = firmsById.get(d["Firm ID"]) || null;
      d._sectors = split(d["Factor Sectors"], ";");
      const p = parseDay(d["Deal Date"]);
      d._t = p ? p.t : null;
      if (d._t && d._t > maxDealT) maxDealT = d._t;
      d._hay = fold([d.Company, d.Firm, d["Company Industries"], d["Factor Sectors"]].join(" "));
      group(dealsByFirm, d["Firm ID"], d);
    }
  }

  // ---------- Cell renderers ----------
  const dash = (title) => `<span class="dash"${title ? ` title="${esc(title)}"` : ""}>—</span>`;
  const txt = (v, clamp) => (isBlank(v) ? dash() : clamp ? `<div class="clamp${clamp}">${esc(v)}</div>` : esc(v));
  const num = (v) => (isBlank(v) ? dash() : `<span class="num">${fmt(v)}</span>`);
  const tags = (arr, cls = "") => (arr && arr.length ? `<div class="tags">${arr.map((t) => `<span class="tag ${cls}">${esc(t)}</span>`).join("")}</div>` : dash());
  const pill = (score, band) =>
    score == null
      ? dash("Not scored yet")
      : `<span class="score-cell"><span class="pill ${BAND_CLASS[band] || "b4"}"><span class="dot"></span><span class="n">${esc(score)}</span></span>${band ? `<span class="band-txt t-${BAND_CLASS[band] || "b4"}">${esc(band)}</span>` : ""}</span>`;
  const firmLink = (id, name) => (id && firmsById.has(id) ? `<button class="link-btn" data-firm="${esc(id)}">${esc(name)}</button>` : txt(name));
  const yesNo = (v) => (v === "Yes" ? '<span class="tag yes">Yes</span>' : v === "No" ? '<span class="tag no">No</span>' : dash("Not known"));
  const cleanShare = (f) => {
    const p = f["Clean-Economy Share %"];
    if (!(f["Deals Checked"] >= 5) || p == null) return dash("Fewer than 5 recent deals checked");
    return `<span class="meter"><span class="num">${esc(p)}%</span><span class="meter-track"><span class="meter-fill" data-w="${esc(p)}"></span></span></span>`;
  };
  const shareMeter = (f, key) => {
    const p = f[key];
    if (!(f["Deals Checked"] >= 5) || p == null) return dash("Fewer than 5 recent deals checked");
    return `<span class="meter"><span class="num">${esc(p)}%</span><span class="meter-track"><span class="meter-fill" data-w="${esc(p)}"></span></span></span>`;
  };
  const EMAIL_OK = /^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/;
  const mailLink = (e) => (e && EMAIL_OK.test(e) ? `<a class="mail" href="mailto:${esc(e)}">${esc(e)}</a>` : esc(e || ""));
  const EMAIL_NOTE = { "Verified email": "verified", "Email from Monday CRM": "from Monday CRM", "Email to double-check": "check" };
  const emailCell = (c) =>
    c.Email ? `${mailLink(c.Email)}<div class="cell-sub">${esc(EMAIL_NOTE[c._email] || "")}</div>` : dash("No email on file");

  // ---------- Views: columns, filters, summary tiles ----------
  const VIEWS = {
    firms: {
      noun: "firms",
      search: "Search firms, sectors, cities…",
      data: () => DATA.firms,
      sort: { key: "Firm Score", dir: "desc" },
      cols: [
        { key: "Firm", label: "Firm", w: 230, min: 170, fixed: true, html: (f) => `<div class="cell-main">${esc(f.Firm)}</div>${f.Domain || f.Country ? `<div class="cell-sub">${esc([f.Domain, f.Country].filter(Boolean).join(" · "))}</div>` : ""}` },
        { key: "Firm Score", label: "Score", w: 140, min: 112, tip: "Firm Score 0-100: how good a fit this investor is for clean-economy startups.", html: (f) => pill(f["Firm Score"], f["Firm Score Band"]) },
        { key: "Score Reason", label: "Why this score", w: 280, min: 170, clamp: 3 },
        { key: "Investor Category", label: "Investor type", w: 150, min: 110, clamp: 2 },
        { key: "_sectors", label: "Factor sectors", w: 200, min: 130, html: (f) => tags(f._sectors), sort: (f) => f._sectors.length || null },
        { key: "_tags", label: "Focus", w: 190, min: 120, html: (f) => tags(f._tags, "t2"), sort: (f) => f._tags.length || null },
        { key: "_stages", label: "Stage", w: 150, hidden: true, html: (f) => txt(f._stages.join(", ")), sort: (f) => f._stages.join(", ") || null },
        { key: "_loc", label: "Location", w: 160, hidden: true, clamp: 2 },
        { key: "Number of Investments", label: "Investments", w: 112, r: true, hidden: true, html: (f) => num(f["Number of Investments"]) },
        { key: "Clean-Economy Share %", label: "Clean-economy share", w: 150, r: true, hidden: true, tip: "Share of the firm's recent deals in clean-economy companies (5+ deals checked).", html: cleanShare, sort: (f) => (f["Deals Checked"] >= 5 ? f["Clean-Economy Share %"] : null) },
        { key: "Contacts", label: "Contacts", w: 90, min: 78, r: true, html: (f) => num(f.Contacts) },
        { key: "Factor Fit Share %", label: "Factor fit share", w: 140, r: true, hidden: true, tip: "Share of recent deals in clean-economy or eco-friendly Factor-sector companies (5+ deals checked).", html: (f) => shareMeter(f, "Factor Fit Share %"), sort: (f) => (f["Deals Checked"] >= 5 ? f["Factor Fit Share %"] : null) },
        { key: "Fund Structure", label: "Fund structure", w: 170, hidden: true },
        { key: "AUM / Fund Size", label: "Fund size", w: 200, hidden: true, clamp: 2 },
        { key: "Latest Fund (Crunchbase)", label: "Latest fund", w: 150, hidden: true },
        { key: "Recent Clean Deals", label: "Recent clean deals", w: 240, hidden: true, clamp: 2 },
        { key: "Description", label: "Description", w: 340, hidden: true, clamp: 3 },
        { key: "Sub-sectors", label: "Sub-sectors", w: 220, hidden: true, clamp: 2 },
        { key: "Top Industries Funded", label: "Top industries funded", w: 240, hidden: true, clamp: 2 },
        { key: "Deal-Leading Partners", label: "Deal-leading partners", w: 130, r: true, hidden: true, html: (f) => num(f["Deal-Leading Partners"]) },
        { key: "In Monday CRM", label: "In Monday", w: 100, hidden: true, html: (f) => yesNo(f["In Monday CRM"]) },
        { key: "Research Status", label: "How it was checked", w: 180, hidden: true, html: (f) => txt(researchGroup(f["Research Status"])) },
        { key: "Sources", label: "Sources", w: 240, hidden: true, clamp: 2 },
      ],
      filters: [
        { id: "band", label: "Score band", help: "Firm score bands", get: (f) => f["Firm Score Band"] || "Not scored", order: [...BANDS_F, "Not scored"], dots: true },
        { id: "minScore", type: "range", label: "Minimum score", help: "Firm Score", get: (f) => f["Firm Score"] },
        { id: "sector", label: "Factor sectors", help: "Factor sectors", get: (f) => f._sectors, order: SECTORS, mode: true },
        { id: "tag", label: "Focus", help: "Focus tags", get: (f) => f._tags, order: TAGS, mode: true },
        { id: "type", label: "Investor type", help: "Terms", get: (f) => (f._types.length ? f._types : ["Not listed"]), limit: 7 },
        { id: "stage", label: "Stage", help: "Terms", get: (f) => (f._stages.length ? f._stages : ["Not listed"]), order: STAGE_ORDER, limit: 6, mode: true },
        { id: "fund", label: "Fund structure", help: "Terms", get: (f) => f["Fund Structure"] || "Unknown", limit: 6 },
        { id: "country", label: "Country", get: (f) => f.Country || "Not listed", limit: 7, closed: true },
        { id: "people", label: "People", get: (f) => [f.Contacts > 0 ? "Has contacts" : "No contacts yet", f["Deal-Leading Partners"] > 0 ? "Has deal-leading partners" : null].filter(Boolean) },
        { id: "monday", label: "In Monday CRM", help: "Terms", get: (f) => f["In Monday CRM"], order: ["Yes", "No"], closed: true },
        { id: "research", label: "How it was checked", help: "Terms", get: (f) => researchGroup(f["Research Status"]), closed: true },
      ],
      stats: (rows, all) => [
        { label: "Firms", value: rows.length, sub: `of ${fmt(all.length)}` },
        { label: "Active investors", dot: "b1", value: rows.filter((f) => f["Firm Score Band"] === "Active investors").length, toggle: ["band", "Active investors"], sub: "score 80+" },
        { label: "Strong", dot: "b2", value: rows.filter((f) => f["Firm Score Band"] === "Strong").length, toggle: ["band", "Strong"], sub: "score 60–79" },
        { label: "With contacts", value: rows.filter((f) => f.Contacts > 0).length, toggle: ["people", "Has contacts"], sub: `${fmt(rows.reduce((s, f) => s + (f.Contacts || 0), 0))} people` },
      ],
    },

    contacts: {
      noun: "people",
      search: "Search people, titles, firms…",
      data: () => DATA.contacts,
      sort: { key: "Contact Score", dir: "desc" },
      cols: [
        { key: "Full Name", label: "Name", w: 200, min: 150, fixed: true, html: (c) => `<div class="cell-main">${esc(c["Full Name"])}${c.LinkedIn ? '<span class="li" title="LinkedIn on file">in</span>' : ""}</div>${c.City ? `<div class="cell-sub">${esc(c.City)}</div>` : ""}` },
        { key: "Title", label: "Title", w: 200, min: 130, clamp: 2 },
        { key: "Firm", label: "Firm", w: 190, min: 130, html: (c) => firmLink(c["Firm ID"], c.Firm) },
        { key: "Contact Score", label: "Score", w: 145, min: 132, tip: "Contact Score 0-100: how good this person is to reach out to.", html: (c) => pill(c["Contact Score"], c["Contact Score Band"]) },
        { key: "Role Type", label: "Role", w: 140, hidden: true },
        { key: "Email", label: "Email", w: 230, min: 160, html: emailCell, sort: (c) => c.Email || null },
        { key: "Deals Led (since Aug 2025)", label: "Deals led", w: 90, min: 78, r: true, tip: "Deals this person led since Aug 2025 (Crunchbase).", html: (c) => num(c["Deals Led (since Aug 2025)"]) },
        { key: "Deal Examples", label: "Deal examples", w: 220, hidden: true, clamp: 2 },
        { key: "_firmScore", label: "Firm score", w: 145, min: 112, html: (c) => (c._firm ? pill(c._firm["Firm Score"], c._firm["Firm Score Band"]) : dash()), sort: (c) => (c._firm ? c._firm["Firm Score"] : null) },
        { key: "Latest Deal", label: "Latest deal", w: 170, hidden: true, clamp: 2 },
        { key: "Sources", label: "Sources", w: 180, hidden: true, clamp: 2 },
      ],
      filters: [
        { id: "band", label: "Contact score band", help: "Contact score bands", get: (c) => c["Contact Score Band"] || "Not scored", order: [...BANDS_C, "Not scored"], dots: true },
        { id: "minScore", type: "range", label: "Minimum score", help: "Contact Score", get: (c) => c["Contact Score"] },
        { id: "email", label: "Email", help: "Terms", get: (c) => c._email, order: EMAIL_ORDER },
        { id: "role", label: "Role", get: (c) => c["Role Type"] || "Not listed", order: ["Investment team", "Other", "Not listed"] },
        { id: "deals", label: "Deal activity", get: (c) => (c["Deals Led (since Aug 2025)"] > 0 ? "Led a deal since Aug 2025" : "No recent deal on record") },
        { id: "firmBand", label: "Firm score band", help: "Firm score bands", get: (c) => (c._firm && c._firm["Firm Score Band"]) || "Not scored", order: [...BANDS_F, "Not scored"], dots: true },
        { id: "firmSector", label: "Firm's sectors", help: "Factor sectors", get: (c) => (c._firm ? c._firm._sectors : []), order: SECTORS, mode: true },
        { id: "source", label: "Source", get: (c) => split(c.Sources, ";"), closed: true },
      ],
      stats: (rows, all) => [
        { label: "People", value: rows.length, sub: `of ${fmt(all.length)}` },
        { label: "Top contacts", dot: "b1", value: rows.filter((c) => c["Contact Score Band"] === "Top contact").length, toggle: ["band", "Top contact"], sub: "score 80+" },
        { label: "Verified email", value: rows.filter((c) => c._email === "Verified email").length, toggle: ["email", "Verified email"], sub: "on file, checked" },
        { label: "Led a recent deal", value: rows.filter((c) => c["Deals Led (since Aug 2025)"] > 0).length, toggle: ["deals", "Led a deal since Aug 2025"], sub: "since Aug 2025" },
      ],
    },

    deals: {
      noun: "deals",
      search: "Search companies, industries, investors…",
      data: () => DATA.deals,
      sort: { key: "Deal Date", dir: "desc" },
      cols: [
        { key: "Deal Date", label: "Date", w: 110, min: 96, html: (d) => txt(fmtDate(d["Deal Date"])), sort: (d) => d._t },
        { key: "Company", label: "Company", w: 200, min: 130, fixed: true, html: (d) => `<div class="cell-main">${esc(d.Company)}</div>` },
        { key: "Firm", label: "Investor", w: 200, min: 130, html: (d) => firmLink(d["Firm ID"], d.Firm) },
        { key: "Company Industries", label: "Industries", w: 300, min: 170, clamp: 2 },
        { key: "Clean Economy?", label: "Clean economy", w: 110, min: 96, html: (d) => yesNo(d["Clean Economy?"]) },
        { key: "_sectors", label: "Factor sectors", w: 200, min: 130, html: (d) => tags(d._sectors), sort: (d) => d._sectors.join(", ") || null },
        { key: "_firmScore", label: "Investor score", w: 145, hidden: true, html: (d) => (d._firm ? pill(d._firm["Firm Score"], d._firm["Firm Score Band"]) : dash()), sort: (d) => (d._firm ? d._firm["Firm Score"] : null) },
      ],
      filters: [
        { id: "when", type: "radio", label: "When", options: [["any", "Any time"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["180", "Last 6 months"]], def: "any", test: (d, r) => d._t != null && d._t >= maxDealT - Number(r) * 864e5 },
        { id: "clean", label: "Clean economy", help: "Terms", get: (d) => d["Clean Economy?"] || "Not known", order: ["Yes", "No", "Not known"] },
        { id: "sector", label: "Factor sectors", help: "Factor sectors", get: (d) => (d._sectors.length ? d._sectors : ["None"]), order: [...SECTORS, "None"], mode: true },
        { id: "firmBand", label: "Investor score band", help: "Firm score bands", get: (d) => (d._firm && d._firm["Firm Score Band"]) || "Not scored", order: [...BANDS_F, "Not scored"], dots: true },
      ],
      stats: (rows, all) => {
        const latest = rows.reduce((m, d) => (d._t && d._t > m.t ? { t: d._t, s: d["Deal Date"] } : m), { t: 0, s: null });
        return [
          { label: "Deals", value: rows.length, sub: `of ${fmt(all.length)}` },
          { label: "Clean-economy deals", dot: "b1", value: rows.filter((d) => d["Clean Economy?"] === "Yes").length, toggle: ["clean", "Yes"], sub: "company is clean-economy" },
          { label: "Investors", value: new Set(rows.map((d) => d["Firm ID"])).size, sub: "firms in these deals" },
          { label: "Latest deal", text: latest.s ? fmtDate(latest.s) : "—", sub: "most recent date" },
        ];
      },
    },
  };

  // ---------- State ----------
  const state = { view: "firms" };
  function freshState(v) {
    const cfg = VIEWS[v];
    return {
      search: "", tokens: [], sel: {}, mode: {}, range: {}, radio: {}, showAll: {},
      closed: Object.fromEntries(cfg.filters.map((f) => [f.id, true])), // every filter group starts minimized
      sort: { ...cfg.sort },
      cols: new Set(cfg.cols.filter((c) => !c.hidden).map((c) => c.key)),
    };
  }
  const S = () => state[state.view];
  const cfg = () => VIEWS[state.view];

  function rowVals(row, f, v = state.view) {
    const cache = row._fv || (row._fv = {});
    const k = v + ":" + f.id;
    if (!(k in cache)) cache[k] = toArr(f.get(row));
    return cache[k];
  }

  function passes(row, skipId, v = state.view) {
    const st = state[v];
    if (!st) return true;
    for (const t of st.tokens) if (!row._hay.includes(t)) return false;
    for (const f of VIEWS[v].filters) {
      if (f.id === skipId) continue;
      if (f.type === "range") {
        const m = st.range[f.id];
        if (m > 0 && !((f.get(row) ?? -1) >= m)) return false;
      } else if (f.type === "radio") {
        const r = st.radio[f.id];
        if (r && r !== f.def && !f.test(row, r)) return false;
      } else {
        const sel = st.sel[f.id];
        if (!sel || !sel.size) continue;
        const vals = rowVals(row, f, v);
        if (st.mode[f.id] === "all") {
          for (const s of sel) if (!vals.includes(s)) return false;
        } else if (!vals.some((x) => sel.has(x))) return false;
      }
    }
    return true;
  }

  function activeCount(st = S()) {
    let n = st.tokens.length ? 1 : 0;
    for (const f of cfg().filters) {
      if (f.type === "range") n += st.range[f.id] > 0 ? 1 : 0;
      else if (f.type === "radio") n += st.radio[f.id] && st.radio[f.id] !== f.def ? 1 : 0;
      else n += st.sel[f.id] ? st.sel[f.id].size : 0;
    }
    return n;
  }

  // ---------- Filters (sidebar) ----------
  const filtersEl = $("#filters");
  const optionCache = {};

  function optionsFor(f) {
    const key = state.view + ":" + f.id;
    if (optionCache[key]) return optionCache[key];
    const counts = new Map();
    for (const row of cfg().data()) for (const v of rowVals(row, f)) counts.set(v, (counts.get(v) || 0) + 1);
    const order = f.order || [];
    const vals = [...counts.keys()].sort((a, b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      if (a === "Not listed" || a === "Unknown") return 1;
      if (b === "Not listed" || b === "Unknown") return -1;
      return counts.get(b) - counts.get(a);
    });
    return (optionCache[key] = vals);
  }

  const optHtml = (f, v, radio) => {
    const dot = f.dots ? `<span class="stat-dot ${BAND_CLASS[v] || "none"}"></span>` : "";
    return `<button class="opt${radio ? " radio" : ""}" role="${radio ? "radio" : "checkbox"}" aria-checked="false" data-f="${esc(f.id)}" data-v="${esc(v)}">
      <span class="box">${ICON.check}</span>${dot}<span class="lbl">${esc(v)}</span><span class="cnt"></span></button>`;
  };

  function groupBodyHtml(f) {
    const st = S();
    if (f.type === "range") {
      const v = st.range[f.id] || 0;
      return `<div class="range"><div class="range-row"><span>At least</span><b data-range-val="${esc(f.id)}">${v ? v : "Any"}</b></div>
        <input type="range" min="0" max="100" step="5" value="${v}" data-range="${esc(f.id)}" aria-label="${esc(f.label)}"></div>`;
    }
    if (f.type === "radio") return f.options.map(([val, lbl]) => optHtml(f, lbl, true).replace(`data-v="${esc(lbl)}"`, `data-v="${esc(val)}"`)).join("");
    const opts = optionsFor(f);
    const sel = st.sel[f.id] || new Set();
    const limit = f.limit && !st.showAll[f.id] ? f.limit : Infinity;
    const shown = opts.filter((v, i) => i < limit || sel.has(v));
    let html = "";
    if (f.mode) {
      const m = st.mode[f.id] === "all" ? "all" : "any";
      html += `<div class="mode" role="group" aria-label="Match"><button data-mode="${esc(f.id)}" data-m="any" aria-pressed="${m === "any"}">Any</button><button data-mode="${esc(f.id)}" data-m="all" aria-pressed="${m === "all"}">All</button></div>`;
    }
    html += shown.map((v) => optHtml(f, v)).join("");
    if (opts.length > shown.length || (st.showAll[f.id] && f.limit && opts.length > f.limit)) {
      html += `<button class="text-btn more-btn" data-more="${esc(f.id)}">${st.showAll[f.id] ? "Show fewer" : `Show all ${opts.length}`}</button>`;
    }
    return html;
  }

  function renderFilters() {
    const st = S();
    filtersEl.innerHTML = cfg().filters.map((f) => `
      <div class="fgroup${st.closed[f.id] ? " closed" : ""}" data-group="${esc(f.id)}">
        <div class="fgroup-top">
          <button class="fgroup-head" data-toggle="${esc(f.id)}" aria-expanded="${!st.closed[f.id]}">
            ${ICON.chev}<span class="fgroup-title">${esc(f.label)}</span><span class="fgroup-badge" hidden></span>
          </button>
          ${f.help ? `<button class="info-btn" data-help="${esc(f.help)}" aria-label="What does ${esc(f.label)} mean?" title="What does this mean?">?</button>` : ""}
        </div>
        <div class="fgroup-body"><div class="fgroup-inner" data-body="${esc(f.id)}">${groupBodyHtml(f)}</div></div>
      </div>`).join("");
  }

  function refreshFilters() {
    const st = S();
    const data = cfg().data();
    for (const f of cfg().filters) {
      const groupEl = filtersEl.querySelector(`[data-group="${CSS.escape(f.id)}"]`);
      if (!groupEl) continue;
      let selCount = 0;
      if (f.type === "range") {
        selCount = st.range[f.id] > 0 ? 1 : 0;
      } else if (f.type === "radio") {
        const cur = st.radio[f.id] || f.def;
        const base = data.filter((r) => passes(r, f.id));
        for (const el of groupEl.querySelectorAll(".opt")) {
          const val = el.dataset.v;
          el.setAttribute("aria-checked", String(val === cur));
          const n = val === f.def ? base.length : base.filter((r) => f.test(r, val)).length;
          el.querySelector(".cnt").textContent = fmt(n);
          el.classList.toggle("zero", n === 0 && val !== cur);
        }
        selCount = cur !== f.def ? 1 : 0;
      } else {
        const counts = new Map();
        for (const r of data) if (passes(r, f.id)) for (const v of rowVals(r, f)) counts.set(v, (counts.get(v) || 0) + 1);
        const sel = st.sel[f.id] || new Set();
        for (const el of groupEl.querySelectorAll(".opt")) {
          const v = el.dataset.v;
          const n = counts.get(v) || 0;
          const on = sel.has(v);
          el.setAttribute("aria-checked", String(on));
          el.querySelector(".cnt").textContent = fmt(n);
          el.classList.toggle("zero", n === 0 && !on);
        }
        selCount = sel.size;
      }
      const badge = groupEl.querySelector(".fgroup-badge");
      badge.hidden = !selCount;
      badge.textContent = selCount;
    }
    const n = activeCount();
    $("#clearAll").disabled = n === 0;
    $("#clearCount").textContent = n ? `(${n})` : "";
    const fc = $("#filterCount");
    fc.hidden = n === 0;
    fc.textContent = n;
  }

  filtersEl.addEventListener("click", (e) => {
    const st = S();
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.toggle) {
      const id = t.dataset.toggle;
      st.closed[id] = !st.closed[id];
      const g = t.closest(".fgroup");
      g.classList.toggle("closed", st.closed[id]);
      t.setAttribute("aria-expanded", String(!st.closed[id]));
    } else if (t.dataset.help) {
      openHelp(t.dataset.help);
    } else if (t.dataset.more) {
      const id = t.dataset.more;
      st.showAll[id] = !st.showAll[id];
      const f = cfg().filters.find((x) => x.id === id);
      filtersEl.querySelector(`[data-body="${CSS.escape(id)}"]`).innerHTML = groupBodyHtml(f);
      refreshFilters();
    } else if (t.dataset.mode) {
      st.mode[t.dataset.mode] = t.dataset.m;
      $$(`[data-mode="${CSS.escape(t.dataset.mode)}"]`, filtersEl).forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
      update();
    } else if (t.classList.contains("opt")) {
      const id = t.dataset.f, v = t.dataset.v;
      const f = cfg().filters.find((x) => x.id === id);
      if (f.type === "radio") {
        st.radio[id] = v;
      } else {
        const sel = st.sel[id] || (st.sel[id] = new Set());
        sel.has(v) ? sel.delete(v) : sel.add(v);
      }
      update();
    }
  });

  let rangeFrame = 0;
  filtersEl.addEventListener("input", (e) => {
    const t = e.target;
    if (!t.dataset.range) return;
    const id = t.dataset.range;
    S().range[id] = Number(t.value);
    filtersEl.querySelector(`[data-range-val="${CSS.escape(id)}"]`).textContent = Number(t.value) ? t.value : "Any";
    cancelAnimationFrame(rangeFrame);
    rangeFrame = requestAnimationFrame(() => update());
  });

  // ---------- Summary tiles + chips ----------
  const statsEl = $("#stats");
  const chipsEl = $("#chips");

  function renderStats(rows) {
    const st = S();
    statsEl.innerHTML = cfg().stats(rows, cfg().data()).map((s) => {
      const on = s.toggle && st.sel[s.toggle[0]] && st.sel[s.toggle[0]].has(s.toggle[1]);
      const tag = s.toggle ? "button" : "div";
      const attrs = s.toggle ? ` data-sf="${esc(s.toggle[0])}" data-sv="${esc(s.toggle[1])}" aria-pressed="${!!on}" title="${on ? "Remove this filter" : "Show only these"}"` : "";
      return `<${tag} class="stat${on ? " on" : ""}"${attrs}>
        <div class="stat-label">${s.dot ? `<span class="stat-dot ${s.dot}"></span>` : ""}${esc(s.label)}</div>
        <div class="stat-value">${s.text != null ? esc(s.text) : fmt(s.value)}</div>
        <div class="stat-sub">${esc(s.sub || "")}</div></${tag}>`;
    }).join("");
  }
  statsEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sf]");
    if (!t) return;
    const st = S();
    const sel = st.sel[t.dataset.sf] || (st.sel[t.dataset.sf] = new Set());
    sel.has(t.dataset.sv) ? sel.delete(t.dataset.sv) : sel.add(t.dataset.sv);
    update();
  });

  function renderChips() {
    const st = S();
    const chips = [];
    if (st.search.trim()) chips.push({ k: "Search", v: `“${st.search.trim()}”`, clear: { search: 1 } });
    for (const f of cfg().filters) {
      if (f.type === "range" && st.range[f.id] > 0) chips.push({ k: f.label, v: `${st.range[f.id]}+`, clear: { range: f.id } });
      else if (f.type === "radio" && st.radio[f.id] && st.radio[f.id] !== f.def) chips.push({ k: f.label, v: f.options.find((o) => o[0] === st.radio[f.id])[1], clear: { radio: f.id } });
      else if (st.sel[f.id]) {
        const all = st.mode[f.id] === "all" && st.sel[f.id].size > 1;
        for (const v of st.sel[f.id]) chips.push({ k: f.label + (all ? " (all)" : ""), v, clear: { sel: f.id, v } });
      }
    }
    chipsEl.innerHTML = chips.map((c, i) => `<span class="fchip"><span class="k">${esc(c.k)}:</span> ${esc(c.v)}<button data-chip="${i}" aria-label="Remove ${esc(c.k)} ${esc(c.v)}">${ICON.x}</button></span>`).join("") +
      (chips.length ? '<button class="text-btn chips-clear" data-clear-all="1">Clear all</button>' : "");
    chipsEl._chips = chips;
  }
  chipsEl.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-all]")) { clearAll(); return; }
    const b = e.target.closest("[data-chip]");
    if (!b) return;
    const c = chipsEl._chips[+b.dataset.chip].clear;
    const st = S();
    if (c.search) { st.search = ""; searchEl.value = ""; }
    if (c.range) st.range[c.range] = 0;
    if (c.radio) st.radio[c.radio] = null;
    if (c.sel) st.sel[c.sel].delete(c.v);
    if (c.range) syncRange(c.range);
    update();
  });
  function syncRange(id) {
    const input = filtersEl.querySelector(`[data-range="${CSS.escape(id)}"]`);
    if (input) input.value = S().range[id] || 0;
    const lbl = filtersEl.querySelector(`[data-range-val="${CSS.escape(id)}"]`);
    if (lbl) lbl.textContent = S().range[id] ? S().range[id] : "Any";
  }

  // Back to the default table: no filters or search, default sort and default columns.
  function clearAll() {
    const st = S();
    st.search = ""; st.tokens = []; st.sel = {}; st.mode = {}; st.range = {}; st.radio = {}; st.showAll = {};
    st.sort = { ...cfg().sort };
    st.cols = new Set(cfg().cols.filter((c) => !c.hidden).map((c) => c.key));
    searchEl.value = "";
    closeCols();
    renderFilters();
    update();
  }
  $("#clearAll").addEventListener("click", clearAll);
  $("#emptyClear").addEventListener("click", clearAll);

  // ---------- Table ----------
  const grid = $("#grid");
  const colsEl = $("#cols");
  const thead = $("#thead");
  const tbody = $("#tbody");
  const scrollEl = $("#tableScroll");
  const sentinel = $("#sentinel");
  const emptyEl = $("#empty");
  const PAGE = 60;
  let rows = [];
  let shown = 0;

  const visibleCols = () => cfg().cols.filter((c) => c.fixed || S().cols.has(c.key));

  function sortRows() { sortList(rows); }
  function sortList(list, v = state.view) {
    const { key, dir } = (state[v] && state[v].sort) || VIEWS[v].sort;
    const col = VIEWS[v].cols.find((c) => c.key === key);
    const get = (col && col.sort) || ((r) => r[key]);
    const mul = dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      const x = get(a), y = get(b);
      const xb = x == null || x === "", yb = y == null || y === "";
      if (xb || yb) return xb && yb ? 0 : xb ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { sensitivity: "base", numeric: true });
      return c * mul;
    });
  }

  function cellHtml(c, r) {
    if (c.html) return c.html(r);
    return txt(r[c.key], c.clamp);
  }

  function renderHead() {
    const cols = visibleCols();
    const { key, dir } = S().sort;
    // Columns share the available width (so the table fits and text wraps);
    // only when the screen is narrower than every column's minimum does it scroll sideways.
    const total = cols.reduce((s, c) => s + c.w, 0);
    colsEl.innerHTML = cols.map(() => "<col>").join("");
    $$("col", colsEl).forEach((el, i) => { el.style.width = ((cols[i].w / total) * 100).toFixed(3) + "%"; });
    grid.style.minWidth = cols.reduce((s, c) => s + (c.min || Math.round(c.w * 0.6)), 0) + "px";
    thead.innerHTML = `<tr>${cols.map((c) => `<th class="sortable${c.r ? " r" : ""}${c.key === key ? ` sorted ${dir}` : ""}" data-sort="${esc(c.key)}"${c.tip ? ` title="${esc(c.tip)}"` : ""} aria-sort="${c.key === key ? (dir === "asc" ? "ascending" : "descending") : "none"}"><span class="th">${esc(c.label)}${ICON.arrow}</span></th>`).join("")}</tr>`;
  }

  function appendRows() {
    if (shown >= rows.length) return;
    const cols = visibleCols();
    const slice = rows.slice(shown, shown + PAGE);
    const html = slice.map((r, j) => `<tr class="new" data-i="${shown + j}">${cols.map((c) => `<td${c.r ? ' class="r"' : ""}>${cellHtml(c, r)}</td>`).join("")}</tr>`).join("");
    tbody.insertAdjacentHTML("beforeend", html);
    shown += slice.length;
    requestAnimationFrame(() => {
      $$(".meter-fill:not([data-done])", tbody).forEach((el) => { el.dataset.done = "1"; el.style.width = Math.min(100, Number(el.dataset.w) || 0) + "%"; });
      // Keep filling if the screen is taller than what we've drawn.
      const sb = scrollEl.getBoundingClientRect();
      if (shown < rows.length && sentinel.getBoundingClientRect().top < sb.bottom + 400) appendRows();
    });
  }

  function renderTable() {
    renderHead();
    tbody.innerHTML = "";
    shown = 0;
    scrollEl.scrollTop = 0;
    emptyEl.hidden = rows.length > 0;
    appendRows();
  }

  new IntersectionObserver((entries) => {
    if (entries.some((en) => en.isIntersecting)) appendRows();
  }, { root: scrollEl, rootMargin: "600px" }).observe(sentinel);

  thead.addEventListener("click", (e) => {
    const th = e.target.closest("[data-sort]");
    if (!th) return;
    const st = S();
    const k = th.dataset.sort;
    if (st.sort.key === k) st.sort.dir = st.sort.dir === "asc" ? "desc" : "asc";
    else {
      const col = cfg().cols.find((c) => c.key === k);
      st.sort = { key: k, dir: col.r || /Score|Date/.test(k) || k.startsWith("_firm") ? "desc" : "asc" };
    }
    sortRows();
    renderTable();
  });

  tbody.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const firmBtn = e.target.closest("[data-firm]");
    if (firmBtn) {
      e.stopPropagation();
      openDetail("firm", firmsById.get(firmBtn.dataset.firm));
      return;
    }
    const tr = e.target.closest("tr[data-i]");
    if (!tr) return;
    const r = rows[+tr.dataset.i];
    openDetail(state.view === "firms" ? "firm" : state.view === "contacts" ? "contact" : "deal", r);
  });

  // ---------- Update cycle ----------
  function update() {
    const st = S();
    st.tokens = fold(st.search).split(/\s+/).filter(Boolean);
    rows = cfg().data().filter((r) => passes(r));
    sortRows();
    refreshFilters();
    renderStats(rows);
    renderChips();
    renderTable();
  }

  // ---------- Search ----------
  const searchEl = $("#search");
  let searchTimer = 0;
  searchEl.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { S().search = searchEl.value; update(); }, 120);
  });
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing && DATA) {
      e.preventDefault();
      searchEl.focus();
      searchEl.select();
    }
    if (e.key === "Escape") {
      if (!dlPop.hidden) closeDl();
      else if (!colsPop.hidden) closeCols();
      else if (helpEl.classList.contains("on") || sheetEl.classList.contains("on")) closeSheets();
      else if (sidebar.classList.contains("on")) closeSidebar();
    }
  });

  // ---------- Tabs ----------
  const tabs = $$(".segmented [data-view]");
  const thumb = $(".seg-thumb");
  function moveThumb() {
    const b = tabs.find((t) => t.dataset.view === state.view);
    if (!b) return;
    thumb.style.width = b.offsetWidth + "px";
    thumb.style.transform = `translateX(${b.offsetLeft}px)`;
  }
  window.addEventListener("resize", moveThumb);

  function setView(v, first) {
    if (!state[v]) state[v] = freshState(v);
    state.view = v;
    tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.view === v)));
    moveThumb();
    searchEl.value = S().search;
    searchEl.placeholder = cfg().search;
    closeCols();
    closeDl();
    const go = () => { renderFilters(); update(); grid.classList.remove("fading"); };
    if (first) go();
    else { grid.classList.add("fading"); setTimeout(go, 160); }
  }
  tabs.forEach((t) => t.addEventListener("click", () => { if (t.dataset.view !== state.view) setView(t.dataset.view); }));

  // ---------- Columns menu ----------
  const colsBtn = $("#colsBtn");
  const colsPop = $("#colsPop");
  function renderCols() {
    const st = S();
    colsPop.innerHTML = `<div class="pop-title">Show columns</div>` +
      cfg().cols.filter((c) => !c.fixed).map((c) => `<button class="opt" role="checkbox" aria-checked="${st.cols.has(c.key)}" data-col="${esc(c.key)}"><span class="box">${ICON.check}</span><span class="lbl">${esc(c.label)}</span></button>`).join("") +
      `<button class="text-btn more-btn" data-reset="1">Reset to default</button>`;
  }
  function closeCols() { colsPop.hidden = true; colsBtn.setAttribute("aria-expanded", "false"); }
  colsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (colsPop.hidden) { closeDl(); renderCols(); colsPop.hidden = false; colsBtn.setAttribute("aria-expanded", "true"); }
    else closeCols();
  });
  colsPop.addEventListener("click", (e) => {
    e.stopPropagation();
    const b = e.target.closest("button");
    if (!b) return;
    const st = S();
    if (b.dataset.reset) st.cols = new Set(cfg().cols.filter((c) => !c.hidden).map((c) => c.key));
    else if (b.dataset.col) st.cols.has(b.dataset.col) ? st.cols.delete(b.dataset.col) : st.cols.add(b.dataset.col);
    renderCols();
    renderTable();
  });
  document.addEventListener("click", (e) => { if (!colsPop.hidden && !e.target.closest(".col-wrap")) closeCols(); });

  // ---------- Download Excel ----------
  const dlBtn = $("#dlBtn");
  const dlPop = $("#dlPop");
  const VIEW_ORDER = ["firms", "contacts", "deals"];
  const VIEW_LABEL = { firms: "Firms", contacts: "Contacts", deals: "Deals" };
  const dl = { pick: new Set(), useFilters: true };

  // Plain-English list of the filters someone has set on a table (empty = none).
  function filterList(v) {
    const st = state[v];
    if (!st) return [];
    const out = [];
    if (st.search && st.search.trim()) out.push(`Search “${st.search.trim()}”`);
    for (const f of VIEWS[v].filters) {
      if (f.type === "range") { if (st.range[f.id] > 0) out.push(`${f.label} ${st.range[f.id]}+`); }
      else if (f.type === "radio") {
        const r = st.radio[f.id];
        if (r && r !== f.def) out.push(`${f.label}: ${f.options.find((o) => o[0] === r)[1]}`);
      } else if (st.sel[f.id] && st.sel[f.id].size) {
        const all = st.mode[f.id] === "all" && st.sel[f.id].size > 1;
        out.push(`${f.label}${all ? " (all of)" : ""}: ${[...st.sel[f.id]].join(", ")}`);
      }
    }
    return out;
  }
  const exportList = (v) => {
    const data = VIEWS[v].data();
    return sortList(dl.useFilters ? data.filter((r) => passes(r, null, v)) : data.slice(), v);
  };

  function renderDl() {
    const anyFilters = VIEW_ORDER.some((v) => filterList(v).length);
    dlPop.innerHTML = `<div class="pop-title">Download Excel</div>
      <p class="pop-sub">Tick the tabs you want. Each one becomes its own page in the file.</p>` +
      VIEW_ORDER.map((v) => {
        const fl = filterList(v);
        const total = VIEWS[v].data().length;
        const n = dl.useFilters && fl.length ? VIEWS[v].data().filter((r) => passes(r, null, v)).length : total;
        const note = !fl.length ? "No filters: full table"
          : dl.useFilters ? `Filters on: ${fl.join(" · ")}` : `Filters set but not used: ${fl.join(" · ")}`;
        return `<button class="opt dl-opt" role="checkbox" aria-checked="${dl.pick.has(v)}" data-dl="${v}">
          <span class="box">${ICON.check}</span>
          <span class="dl-main"><span class="dl-name">${VIEW_LABEL[v]}</span>
          <span class="dl-meta">${n === total ? `${fmt(total)} rows` : `${fmt(n)} of ${fmt(total)} rows`}</span>
          <span class="dl-filters${fl.length && dl.useFilters ? " on" : ""}">${esc(note)}</span></span></button>`;
      }).join("") +
      `<div class="dl-sep"></div>
      <button class="opt" role="checkbox" aria-checked="${dl.useFilters && anyFilters}" data-dl-filters="1"${anyFilters ? "" : " disabled"}>
        <span class="box">${ICON.check}</span><span class="lbl">Use my filters${anyFilters ? "" : " (none set)"}</span></button>
      <p class="pop-note">Contacts include emails, so keep downloaded files within Factor.</p>
      <button class="btn-primary dl-go"${dl.pick.size ? "" : " disabled"}>${dl.pick.size ? `Download ${dl.pick.size} ${dl.pick.size === 1 ? "tab" : "tabs"}` : "Pick at least one tab"}</button>`;
  }
  function closeDl() { dlPop.hidden = true; dlBtn.setAttribute("aria-expanded", "false"); }
  dlBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!dlPop.hidden) return closeDl();
    closeCols();
    dl.pick = new Set([state.view]);
    dl.useFilters = true;
    renderDl();
    dlPop.hidden = false;
    dlBtn.setAttribute("aria-expanded", "true");
  });
  dlPop.addEventListener("click", async (e) => {
    e.stopPropagation();
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.dl) { dl.pick.has(b.dataset.dl) ? dl.pick.delete(b.dataset.dl) : dl.pick.add(b.dataset.dl); renderDl(); }
    else if (b.dataset.dlFilters) { dl.useFilters = !dl.useFilters; renderDl(); }
    else if (b.classList.contains("dl-go")) await downloadExcel(b);
  });
  document.addEventListener("click", (e) => { if (!dlPop.hidden && !e.target.closest(".dl-wrap")) closeDl(); });

  async function downloadExcel(btn) {
    if (!window.FactorXLSX) return;
    const views = VIEW_ORDER.filter((v) => dl.pick.has(v));
    btn.classList.add("busy");
    btn.disabled = true;
    try {
      const sheets = views.map((v) => {
        const list = exportList(v);
        const keys = Object.keys(VIEWS[v].data()[0]).filter((k) => !k.startsWith("_"));
        const widths = keys.map((k) => {
          let w = k.length;
          for (const r of list.slice(0, 40)) w = Math.max(w, String(r[k] ?? "").length);
          return Math.max(10, Math.min(50, w + 2));
        });
        return { name: VIEW_LABEL[v], header: true, freeze: true, filter: true, widths, rows: [keys, ...list.map((r) => keys.map((k) => r[k] ?? ""))] };
      });
      const blob = await window.FactorXLSX.build(sheets);
      const filtered = dl.useFilters && views.some((v) => filterList(v).length);
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const name = `Factor-Investors-${views.map((v) => VIEW_LABEL[v]).join("-")}${filtered ? "-filtered" : ""}-${day}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      closeDl();
    } finally {
      btn.classList.remove("busy");
      btn.disabled = false;
    }
  }

  // ---------- Sheets (details + help) ----------
  const sheetEl = $("#sheet");
  const sheetBody = $("#sheetBody");
  const sheetBack = $("#sheetBack");
  const helpEl = $("#help");
  const scrim = $("#scrim");
  const sidebar = $("#sidebar");
  let stack = [];
  let lastFocus = null;

  function showSheet(el) {
    if (!sheetEl.classList.contains("on") && !helpEl.classList.contains("on")) lastFocus = document.activeElement;
    [sheetEl, helpEl].forEach((s) => {
      const on = s === el;
      s.classList.toggle("on", on);
      s.setAttribute("aria-hidden", String(!on));
    });
    scrim.classList.add("on");
    closeSidebar(true);
  }
  function closeSheets() {
    [sheetEl, helpEl].forEach((s) => { s.classList.remove("on"); s.setAttribute("aria-hidden", "true"); });
    scrim.classList.remove("on");
    stack = [];
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  scrim.addEventListener("click", () => { closeSheets(); closeSidebar(); });
  $("#sheetClose").addEventListener("click", closeSheets);
  $("#helpClose").addEventListener("click", closeSheets);
  sheetBack.addEventListener("click", () => { stack.pop(); renderSheet(); });

  function openDetail(kind, row, push) {
    if (!row) return;
    if (!push) stack = [];
    stack.push({ kind, row });
    renderSheet();
    showSheet(sheetEl);
  }

  function renderSheet() {
    const top = stack[stack.length - 1];
    if (!top) return closeSheets();
    pendingLists.length = 0;
    sheetBody.innerHTML = DETAIL[top.kind](top.row);
    attachLists();
    sheetBack.hidden = stack.length < 2;
    sheetBody.classList.remove("swap");
    void sheetBody.offsetWidth;
    sheetBody.classList.add("swap");
    sheetBody.scrollTop = 0;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $$(".bar-fill", sheetBody).forEach((el) => { el.style.width = Math.min(100, Number(el.dataset.w) || 0) + "%"; });
    }));
    $("#sheetClose").focus({ preventScroll: true });
  }

  sheetBody.addEventListener("click", (e) => {
    const cp = e.target.closest("[data-copy]");
    if (cp) {
      e.stopPropagation();
      const done = () => { cp.textContent = "Copied"; setTimeout(() => { cp.textContent = "Copy"; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(cp.dataset.copy).then(done, () => { cp.textContent = "Select and copy"; });
      return;
    }
    const b = e.target.closest("[data-open]");
    if (!b) return;
    const [kind, idx] = b.dataset.open.split(":");
    const list = b.closest("[data-list]");
    const src = list ? list._rows : null;
    if (kind === "firm") openDetail("firm", firmsById.get(idx), true);
    else if (src) openDetail(kind, src[+idx], true);
  });

  // Detail building blocks
  const linkBtn = (href, label) => {
    const u = safeUrl(href);
    return u ? `<a class="d-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}${ICON.ext}</a>` : "";
  };
  const fact = (k, v) => (isBlank(v) ? "" : `<div class="fact"><div class="fact-k">${esc(k)}</div><div class="fact-v">${v}</div></div>`);
  const section = (title, inner) => (inner ? `<div class="d-section"><h3 class="d-h">${esc(title)}</h3>${inner}</div>` : "");
  const NICE = { Money: "Real money" };
  function bars(breakdown) {
    if (!breakdown) return "";
    const parts = String(breakdown).split("·").map((s) => s.trim()).filter(Boolean);
    return `<div class="bars">${parts.map((p) => {
      const m = /^(.+?)\s+(\d+)\s*\/\s*(\d+)\s*(?:\((.+)\))?$/.exec(p);
      if (!m) return `<div class="bar-note">${esc(p)}</div>`;
      const [, label, got, max, note] = m;
      const pct = (Number(got) / Number(max)) * 100;
      return `<div class="bar-row"><span class="bar-label">${esc(NICE[label] || label)}</span><span class="bar-track"><span class="bar-fill" data-w="${pct}"></span></span><span class="bar-val">${esc(got)} / ${esc(max)}</span>${note ? `<span class="bar-note">${esc(note)}</span>` : ""}</div>`;
    }).join("")}</div>`;
  }
  const scoreCard = (score, band, breakdown, reason) =>
    score == null
      ? `<div class="d-card"><p class="d-text">Not scored yet.</p></div>`
      : `<div class="d-card"><div class="score-head"><div class="score-big">${esc(score)}<small> / 100</small></div>${band ? `<span class="pill ${BAND_CLASS[band] || "b4"}"><span class="dot"></span>${esc(band)}</span>` : ""}</div>${bars(breakdown)}${reason ? `<p class="d-text d-reason">${esc(reason)}</p>` : ""}</div>`;

  let listSeq = 0;
  const pendingLists = [];
  function listHtml(rowsArr, kind, itemFn, max) {
    if (!rowsArr || !rowsArr.length) return "";
    const id = "l" + ++listSeq;
    pendingLists.push([id, rowsArr]);
    const items = rowsArr.slice(0, max || rowsArr.length);
    return `<div class="list" data-list="${id}">${items.map((r, i) => `<button class="list-item" data-open="${kind}:${i}">${itemFn(r)}${ICON.chevR}</button>`).join("")}${rowsArr.length > items.length ? `<div class="list-more">and ${fmt(rowsArr.length - items.length)} more</div>` : ""}</div>`;
  }
  // Attach row arrays to rendered lists (so clicks can find them).
  function attachLists() {
    while (pendingLists.length) {
      const [id, arr] = pendingLists.shift();
      const el = sheetBody.querySelector(`[data-list="${id}"]`);
      if (el) el._rows = arr;
    }
  }

  const DETAIL = {
    firm(f) {
      const id = f["Firm ID"];
      const people = (contactsByFirm.get(id) || []).slice().sort((a, b) => (b["Contact Score"] ?? -1) - (a["Contact Score"] ?? -1));
      const deals = (dealsByFirm.get(id) || []).slice().sort((a, b) => (b._t || 0) - (a._t || 0));
      const gc = f["General Contact"];
      const gcUrl = safeUrl(gc);
      const facts = [
        fact("Investor type", esc(f["Investor Category"])),
        fact("Fund structure", esc(f["Fund Structure"])),
        fact("Stage", esc(f._stages.join(", "))),
        fact("Location", esc(f._loc)),
        fact("Fund size", esc(f["AUM / Fund Size"])),
        fact("Latest fund", esc(f["Latest Fund (Crunchbase)"])),
        fact("Investments", f["Number of Investments"] != null ? fmt(f["Number of Investments"]) : ""),
        fact("Recent deals checked", f["Deals Checked"] ? fmt(f["Deals Checked"]) : ""),
        fact("Clean-economy share", f["Deals Checked"] >= 5 && f["Clean-Economy Share %"] != null ? `${esc(f["Clean-Economy Share %"])}%` : ""),
        fact("Factor fit share", f["Deals Checked"] >= 5 && f["Factor Fit Share %"] != null ? `${esc(f["Factor Fit Share %"])}%` : ""),
        fact("Industrial share", f["Deals Checked"] >= 5 && f["Industrial Share %"] != null ? `${esc(f["Industrial Share %"])}%` : ""),
        fact("In Monday CRM", esc(f["In Monday CRM"])),
        fact("General contact", gc ? (EMAIL_OK.test(gc) ? mailLink(gc) : gcUrl ? `<a href="${esc(gcUrl)}" target="_blank" rel="noopener noreferrer">Contact form</a>` : esc(gc)) : ""),
      ].join("");
      const chips = (f._sectors.length || f._tags.length) ? `${f._sectors.length ? tags(f._sectors) : ""}${f._tags.length ? `<div class="tags tags-gap">${f._tags.map((t) => `<span class="tag t2">${esc(t)}</span>`).join("")}</div>` : ""}` : "";
      const funds = [
        f["Sub-sectors"] ? `<p class="d-text"><b>Sub-sectors:</b> ${esc(f["Sub-sectors"])}</p>` : "",
        f["Sectors Funded"] ? `<p class="d-text"><b>Factor sectors funded:</b> ${esc(f["Sectors Funded"])}</p>` : "",
        f["Top Industries Funded"] ? `<p class="d-text"><b>Top industries funded:</b> ${esc(f["Top Industries Funded"])}</p>` : "",
        f["Recent Clean Deals"] ? `<p class="d-text"><b>Recent clean deals:</b> ${esc(f["Recent Clean Deals"])}</p>` : "",
      ].join("");
      const maritime = f["Maritime Rank"] || f["Maritime Portfolio Examples"]
        ? `<p class="d-text">${f["Maritime Rank"] ? `Rank ${esc(f["Maritime Rank"])} on the maritime investor list. ` : ""}${f["Maritime Portfolio Examples"] ? `Portfolio: ${esc(f["Maritime Portfolio Examples"])}` : ""}</p>` : "";
      return `
        <p class="d-eyebrow">Investor firm</p>
        <h2 class="d-title">${esc(f.Firm)}</h2>
        <p class="d-sub">${esc([f["Investor Category"], f._loc].filter(Boolean).join(" · "))}</p>
        <div class="d-links">${linkBtn(f.Website || f.Domain, "Website")}${linkBtn(f["Crunchbase URL"], "Crunchbase")}</div>
        ${section("Firm score", scoreCard(f["Firm Score"], f["Firm Score Band"], f["Score Breakdown"], f["Score Reason"]))}
        ${section("Key facts", facts ? `<div class="facts">${facts}</div>` : "")}
        ${section("Sectors and focus", chips)}
        ${section("About", f.Description ? `<p class="d-text">${esc(f.Description)}</p>` : "")}
        ${section("What they fund", funds ? `<div class="d-stack">${funds}</div>` : "")}
        ${section(`People (${people.length})`, listHtml(people, "contact", (c) => `<span class="list-main"><span class="list-title">${esc(c["Full Name"])}</span><span class="list-sub">${esc(c.Title || c["Role Type"] || "Title not listed")}${c.Email ? ` · ${esc(c.Email)}` : ""}</span></span>${pill(c["Contact Score"], c["Contact Score Band"])}`))}
        ${section(`Recent deals (${deals.length})`, listHtml(deals, "deal", (d) => `<span class="list-main"><span class="list-title">${esc(d.Company)}</span><span class="list-sub">${esc(fmtDate(d["Deal Date"]))}${d._sectors.length ? " · " + esc(d._sectors.join(", ")) : ""}</span></span>${d["Clean Economy?"] === "Yes" ? '<span class="tag yes">Clean</span>' : ""}`, 25))}
        ${section("Maritime", maritime)}
        ${section("Sources and research", `<p class="d-text d-small">${esc(researchGroup(f["Research Status"]))}${f.Sources ? ` · ${esc(f.Sources)}` : ""}</p>`)}`;
    },

    contact(c) {
      const f = c._firm;
      const facts = [
        fact("Role", esc(c["Role Type"])),
        fact("Email", c.Email ? `${mailLink(c.Email)} <button class="copy-btn" data-copy="${esc(c.Email)}">Copy</button><div class="cell-sub">${esc(c["Email Status"] || "")}</div>` : "None on file"),
        fact("Deals led since Aug 2025", c["Deals Led (since Aug 2025)"] != null ? fmt(c["Deals Led (since Aug 2025)"]) : "0"),
        fact("Latest deal", esc(c["Latest Deal"])),
        fact("City", esc(c.City)),
        fact("Sources", esc(c.Sources)),
      ].join("");
      return `
        <p class="d-eyebrow">Contact</p>
        <h2 class="d-title">${esc(c["Full Name"])}</h2>
        <p class="d-sub">${esc(c.Title || "Title not listed")}${c.Firm ? ` · ${esc(c.Firm)}` : ""}</p>
        <div class="d-links">${linkBtn(c.LinkedIn, "LinkedIn")}${linkBtn(c["Crunchbase Person"], "Crunchbase")}</div>
        ${section("Contact score", scoreCard(c["Contact Score"], c["Contact Score Band"], c["Contact Score Breakdown"]))}
        ${section("Key facts", `<div class="facts">${facts}</div>`)}
        ${section("Deal examples", c["Deal Examples"] ? `<p class="d-text">${esc(c["Deal Examples"])}</p>` : "")}
        ${section("Firm", f ? `<div class="list"><button class="list-item" data-open="firm:${esc(f["Firm ID"])}"><span class="list-main"><span class="list-title">${esc(f.Firm)}</span><span class="list-sub">${esc(f["Investor Category"] || "")}</span></span>${pill(f["Firm Score"], f["Firm Score Band"])}${ICON.chevR}</button></div>` : "")}`;
    },

    deal(d) {
      const f = d._firm;
      const facts = [
        fact("Date", esc(fmtDate(d["Deal Date"], true))),
        fact("Clean economy", esc(d["Clean Economy?"] || "Not known")),
        fact("Factor sectors", esc(d._sectors.join(", ") || "None")),
      ].join("");
      const inds = split(d["Company Industries"], ";");
      return `
        <p class="d-eyebrow">Deal</p>
        <h2 class="d-title">${esc(d.Company)}</h2>
        <p class="d-sub">${esc(fmtDate(d["Deal Date"], true))}${d.Firm ? ` · backed by ${esc(d.Firm)}` : ""}</p>
        <div class="d-links">${linkBtn(d["Company Crunchbase URL"], "Company on Crunchbase")}</div>
        ${section("Key facts", `<div class="facts">${facts}</div>`)}
        ${section("Industries", inds.length ? tags(inds, "t2") : "")}
        ${section("Investor", f ? `<div class="list"><button class="list-item" data-open="firm:${esc(f["Firm ID"])}"><span class="list-main"><span class="list-title">${esc(f.Firm)}</span><span class="list-sub">${esc(f["Investor Category"] || "")}</span></span>${pill(f["Firm Score"], f["Firm Score Band"])}${ICON.chevR}</button></div>` : "")}`;
    },
  };

  // ---------- Help & FAQ ----------
  const helpBody = $("#helpBody");
  const helpSearch = $("#helpSearch");
  let HELP = [];

  function buildHelp() {
    const n = (x) => fmt(x.length);
    const using = [
      ["What is this?", `Factor's investor database: ${n(DATA.firms)} investor firms, ${n(DATA.contacts)} people and ${n(DATA.deals)} recent deals, each scored for how well they fit clean-economy startups. Data as of ${esc(DATA.asOf)}.`],
      ["How do I find the right investors?", "Tick boxes on the left to narrow the list. Ticks in the same group mean “any of these”. Ticks in different groups must all match. Use the search box for names, cities, sectors or companies (press / to jump to it). The tiles at the top are shortcuts: click one to filter by it."],
      ["What do “Any” and “All” mean?", "Some groups (sectors, focus, stage) have an Any / All switch. Any shows rows that match at least one tick. All shows only rows that match every tick, for example firms that fund both Energy Storage and Materials."],
      ["How do I see everything about one firm?", "Click its row. A panel opens with the score breakdown, key facts, its people and its recent deals. Click a person or a deal to go deeper, and Back to return. In the Contacts and Deals tables, click a firm name to jump straight to that firm."],
      ["Is there a quick walkthrough?", "Yes. Press “Take the tour” at the bottom left (or at the top of this panel). It highlights each part of the dashboard with a short note. Use Next and Back, or the arrow keys."],
      ["Can I download the data?", "Yes. Press Download at the top and tick the tabs you want (Firms, Contacts, Deals). Each one becomes its own page in one Excel file. The panel shows how many rows each tab has and which filters are on; untick “Use my filters” to download the full tables. Contacts include emails, so keep downloaded files within Factor."],
      ["Can I change the columns or the order?", "Yes. Use Columns at the top right to show or hide columns. Click a column title to sort by it, and click again to flip the order."],
      ["Where are the email addresses?", "In the Contacts table, in each firm's People list and on each person's panel. Click an email to write to them, or press Copy. Under each email: “verified” means Apollo checked it, “from Monday CRM” means it came from Factor's CRM, “check” means it needs a second look."],
      ["Is the data safe?", "Yes. The data is locked with AES-256 encryption and only opens in your browser with the password. Nothing you do here is sent anywhere, and nothing is saved on your device unless you press Download. The page locks itself after 30 minutes without use, or when you press Lock. Please keep the password within Factor."],
      ["Where does the data come from?", "The Elemental and CTVC investor lists, Factor's Monday CRM, a maritime investor list, Crunchbase (funds, deal counts, deals, partners, industries), Apollo (email checks) and each firm's own website."],
    ];
    const extras = [
      ["Clean-economy share", "For firms where 5 or more recent deals were checked: the share of their last ~25 deals that went to clean-economy companies. Firms with fewer checked deals show a dash."],
      ["Factor fit share", "Like clean-economy share, but also counts eco-friendly deals in Factor's sectors: EVs, charging, electric aviation and rail count as Mobility; plain aviation, logistics or oil and gas don't. This is the number the Firm Score uses when 5 or more deals were checked."],
      ["Industrial share", "Like clean-economy share, but for industrial companies (manufacturing, materials, heavy industry)."],
      ["Recent deals checked", "How many of the firm's recent deals (since Dec 2025) were looked up on Crunchbase."],
      ["Deal-leading partners", "People at the firm who personally led a deal since Aug 2025, according to Crunchbase."],
      ["How it was checked", "Auto-scored from Crunchbase: scored from Crunchbase data using set rules. Web checked: confirmed on the firm's own website. Desk rated (not verified): scored from research, not yet confirmed on the website."],
      ["In Monday CRM", "Yes if the firm is already in Factor's Monday.com CRM."],
      ["Email (contacts table)", "Verified: checked by Apollo. From Monday: came from Factor's CRM and was not re-checked. Check: found by Apollo but needs a second look."],
    ];
    const SECTION_OF = { "Firm Score": "Firm Score", "Firm Score Band": "Firm score bands", "Contact Score": "Contact Score", "Contact Score Band": "Contact score bands", Sector: "Factor sectors", "Focus Tag": "Focus tags", Term: "Terms" };
    const ORDER = ["Using this dashboard", "Firm Score", "Firm score bands", "Contact Score", "Contact score bands", "Factor sectors", "Focus tags", "Terms"];
    const items = using.map(([q, a]) => ({ sec: "Using this dashboard", q, a }));
    for (const g of DATA.glossary || []) {
      const sec = SECTION_OF[g.Type] || "Terms";
      let q = String(g.Value || "");
      if (q === "0-100") q = `What is the ${g.Type}?`;
      if (q === "(blank)") q = "No score (blank)";
      items.push({ sec, q, a: esc(g.Meaning || "") });
    }
    for (const [q, a] of extras) items.push({ sec: "Terms", q, a });
    HELP = ORDER.map((sec) => ({ sec, items: items.filter((i) => i.sec === sec) })).filter((s) => s.items.length);
  }

  function renderHelp(query = "") {
    const toks = fold(query).split(/\s+/).filter(Boolean);
    const match = (i) => toks.every((t) => fold(i.q + " " + i.a).includes(t));
    const secs = HELP.map((s) => ({ ...s, items: s.items.filter(match) })).filter((s) => s.items.length);
    helpBody.innerHTML = secs.length
      ? secs.map((s) => `<section class="help-sec" data-sec="${esc(s.sec)}"><h3>${esc(s.sec)}</h3>${s.items.map((i) => `
          <div class="qa${toks.length ? " open" : ""}"><button class="qa-q" aria-expanded="${!!toks.length}">${esc(i.q)}${ICON.chev}</button>
          <div class="qa-a"><div><p>${i.a}</p></div></div></div>`).join("")}</section>`).join("")
      : `<p class="help-empty">No help topics match “${esc(query)}”.</p>`;
  }
  helpBody.addEventListener("click", (e) => {
    const b = e.target.closest(".qa-q");
    if (!b) return;
    const qa = b.parentElement;
    qa.classList.toggle("open");
    b.setAttribute("aria-expanded", String(qa.classList.contains("open")));
  });
  helpSearch.addEventListener("input", () => renderHelp(helpSearch.value));

  function openHelp(sectionName) {
    helpSearch.value = "";
    renderHelp();
    showSheet(helpEl);
    helpBody.scrollTop = 0;
    if (!sectionName) return;
    const sec = helpBody.querySelector(`[data-sec="${CSS.escape(sectionName)}"]`);
    if (!sec) return;
    $$(".qa", sec).forEach((qa) => { qa.classList.add("open", "flash"); qa.querySelector(".qa-q").setAttribute("aria-expanded", "true"); });
    setTimeout(() => sec.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }
  $("#helpBtn").addEventListener("click", () => openHelp());

  // ---------- Guided tour ----------
  const TOUR = [
    { sel: ".segmented", title: "Three tables", text: "Switch between Firms, Contacts and Deals. Each table keeps its own filters." },
    { sel: "#stats", title: "Quick totals", text: "These numbers update as you filter. Click a tile, like Active investors, to filter by it." },
    { sel: "#sidebar .search", side: true, title: "Search", text: "Type a firm, person, city, sector or company. Press / on your keyboard to jump here." },
    { sel: "#filters", side: true, title: "Filters", text: "Open a group and tick boxes. Ticks in one group mean “any of these”; ticks in different groups must all match. The ? explains each term." },
    { sel: "#clearAll", side: true, title: "Clear filters", text: "One click takes you back to the full, default table." },
    { sel: ".table-card", title: "The table", text: "Click a column title to sort. Click any row to see the score breakdown, the people and their recent deals." },
    { sel: "#colsBtn", title: "Columns", text: "Show or hide columns, like Stage, Fund size or Factor fit share." },
    { sel: "#dlBtn", title: "Download Excel", text: "Tick the tabs you want (Firms, Contacts, Deals) and get one Excel file, one page per tab. You can see which filters are on before you download." },
    { sel: "#helpBtn", side: true, title: "Help & FAQ", text: "Every score, band and term explained, with a search box." },
    { sel: "#lockBtn", title: "Lock", text: "Locks the page straight away. It also locks itself after 30 minutes without use." },
  ];
  const tourEl = $("#tour"), tourSpot = $("#tourSpot"), tourCard = $("#tourCard");
  let tourAt = -1;
  const isNarrow = () => matchMedia("(max-width: 860px)").matches;

  function startTour() {
    closeSheets(); closeCols(); closeDl();
    tourAt = 0;
    tourEl.hidden = false;
    requestAnimationFrame(() => tourEl.classList.add("on"));
    showTourStep();
  }
  function endTour() {
    tourAt = -1;
    tourEl.classList.remove("on");
    setTimeout(() => { tourEl.hidden = true; }, 250);
    if (isNarrow()) closeSidebar();
  }
  function showTourStep() {
    const step = TOUR[tourAt];
    if (isNarrow()) {
      if (step.side) { sidebar.classList.add("on"); } else { sidebar.classList.remove("on"); }
    }
    $("#tourStep").textContent = `Step ${tourAt + 1} of ${TOUR.length}`;
    $("#tourTitle").textContent = step.title;
    $("#tourText").textContent = step.text;
    $("#tourDots").innerHTML = TOUR.map((_, i) => `<span class="${i === tourAt ? "on" : ""}"></span>`).join("");
    $("#tourBack").disabled = tourAt === 0;
    $("#tourNext").textContent = tourAt === TOUR.length - 1 ? "Done" : "Next";
    // wait for the sidebar slide (narrow screens) before measuring
    setTimeout(placeTour, isNarrow() && step.side ? 420 : 30);
  }
  function placeTour() {
    if (tourAt < 0) return;
    const el = $(TOUR[tourAt].sel);
    const r = el ? el.getBoundingClientRect() : null;
    const vw = innerWidth, vh = innerHeight, pad = 6;
    const card = tourCard.getBoundingClientRect();
    if (!r || !r.width || r.right < 0 || r.left > vw) {
      Object.assign(tourSpot.style, { top: `${vh / 2}px`, left: `${vw / 2}px`, width: "0px", height: "0px" });
      Object.assign(tourCard.style, { top: `${Math.max(16, (vh - card.height) / 2)}px`, left: `${Math.max(16, (vw - card.width) / 2)}px` });
      return;
    }
    const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    const w = Math.min(vw - left - 4, r.width + pad * 2), h = Math.min(vh - top - 4, r.height + pad * 2);
    Object.assign(tourSpot.style, { top: `${top}px`, left: `${left}px`, width: `${w}px`, height: `${h}px` });
    // card: below, else above, else beside, else centred
    let ct, cl;
    if (top + h + 12 + card.height < vh) { ct = top + h + 12; cl = left; }
    else if (top - 12 - card.height > 0) { ct = top - 12 - card.height; cl = left; }
    else if (left + w + 12 + card.width < vw) { ct = top; cl = left + w + 12; }
    else { ct = (vh - card.height) / 2; cl = (vw - card.width) / 2; }
    cl = Math.min(Math.max(12, cl), vw - card.width - 12);
    ct = Math.min(Math.max(12, ct), vh - card.height - 12);
    Object.assign(tourCard.style, { top: `${ct}px`, left: `${cl}px` });
  }
  $("#tourNext").addEventListener("click", () => { if (tourAt >= TOUR.length - 1) endTour(); else { tourAt++; showTourStep(); } });
  $("#tourBack").addEventListener("click", () => { if (tourAt > 0) { tourAt--; showTourStep(); } });
  $("#tourSkip").addEventListener("click", endTour);
  $("#tourBtn").addEventListener("click", startTour);
  $("#helpTour").addEventListener("click", startTour);
  window.addEventListener("resize", () => { if (tourAt >= 0) placeTour(); });
  document.addEventListener("keydown", (e) => {
    if (tourAt < 0) return;
    if (e.key === "Escape") { e.stopImmediatePropagation(); endTour(); }
    else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); $("#tourNext").click(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); $("#tourBack").click(); }
  }, true);

  // ---------- Mobile sidebar ----------
  function closeSidebar(keepScrim) {
    sidebar.classList.remove("on");
    if (!keepScrim && !sheetEl.classList.contains("on") && !helpEl.classList.contains("on")) scrim.classList.remove("on");
  }
  $("#sidebarOpen").addEventListener("click", () => { sidebar.classList.add("on"); scrim.classList.add("on"); });
  $("#sidebarClose").addEventListener("click", () => closeSidebar());

  // ---------- Lock + auto-lock ----------
  $("#lockBtn").addEventListener("click", lockNow);
  const IDLE_MS = 30 * 60 * 1000;
  let lastActive = Date.now();
  function armAutoLock() {
    ["pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((ev) => document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true, capture: true }));
    setInterval(() => { if (Date.now() - lastActive > IDLE_MS) lockNow(); }, 20 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastActive > IDLE_MS) lockNow(); });
  }

  // ---------- Start ----------
  function start(data) {
    DATA = data;
    prepare();
    buildHelp();
    $("#asOf").textContent = `Data as of ${DATA.asOf}`;
    const lock = $("#lock");
    lock.classList.add("leaving");
    setTimeout(() => lock.remove(), 520);
    $("#app").hidden = false;
    setView("firms", true);
    armAutoLock();
  }
})();
