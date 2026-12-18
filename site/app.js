import { parseCV, assess, eligibility, checkRequirements, OUTCOME } from "./cv.js";
import { COUNTRY_GUIDES, EU_LINKS, TEST_LINKS, PREP, TEMPLATES, LINKS_CHECKED } from "./guides.js";

const main = document.getElementById("main");
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const cname = cc => { try { return /^[A-Z]{2}$/.test(cc) ? regions.of(cc) : cc || ""; } catch { return cc; } };
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ESC[c]);           // all scraped text goes through h()
const url = u => h(/^https?:\/\//i.test(u || "") ? u : "#");             // only http(s) links
const ext = (href, text, cls = "") => `<a href="${url(href)}" target="_blank" rel="noopener"${cls ? ` class="${cls}"` : ""}>${h(text)}</a>`;
const day = s => (s || "").slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const daysTo = d => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("ggo." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("ggo." + k, JSON.stringify(v)),
};
const STATUSES = ["Interested", "Shortlisted", "Preparing documents", "Supervisor contacted", "Application started",
  "Submitted", "Interview", "Offer received", "Rejected", "Withdrawn"];
const OLD_STATUS = { "Ready to apply": "Application started", Applied: "Submitted", Accepted: "Offer received", Waitlisted: "Submitted" };
const S = { saved: store.get("saved", {}), profile: store.get("profile", null), compare: store.get("compare", []),
            viewed: store.get("viewed", []), byKey: {}, filters: {}, scroll: {} };
for (const s of Object.values(S.saved)) s.status = OLD_STATUS[s.status] || s.status;
// Profiles from before v2 saved a blank experience field as 0; v2 keeps blank (unknown) apart from 0 (none).
if (S.profile && !S.profile.v) for (const k of ["researchMonths", "workMonths", "publications"]) if (!S.profile[k]) S.profile[k] = null;

async function json(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
async function boot() {
  [S.stats, S.subjects, S.recordsRaw, S.providers] = await Promise.all(
    ["data/stats.json", "data/subjects.json", "data/records.json", "data/providers.json"].map(p => json(p).catch(() => null)));
  S.stats ??= {}; S.subjects ??= []; S.recordsRaw ??= []; S.providers ??= [];
  S.subjectName = Object.fromEntries(S.subjects.map(s => [s.slug, s.name]));
  S.records = S.recordsRaw.map(fromRecord);
  S.extracted = new Set(S.recordsRaw.map(e => e.meta.lead_id).filter(Boolean));
  route();
}
// shortcut: loads every country's lead file at once; switch to per-country loading when data/leads passes ~20 MB.
async function loadLeads() {
  S.leads ??= (await Promise.all(Object.keys(S.stats.leads_by_country || {})
    .map(cc => json(`data/leads/${cc}.json`).catch(() => [])))).flat()
    .filter(l => !S.extracted.has(l.id)).map(fromLead);  // a lead turned into a record is shown once, as the record
  return S.leads;
}
const allItems = async () => [...S.records, ...await loadLeads()];
async function loadUnis() { S.unis ??= await json("data/universities.json").catch(() => []); return S.unis; }

// ------------------------------------------------------------ opportunity model

const TYPE = { admission: "Programme", scholarship: "Scholarship / grant", research_position: "Research position" };
const label = s => String(s || "").replaceAll("_", " ");
const badge = (text, cls, title = "") => `<span class="badge ${cls}"${title ? ` title="${h(title)}"` : ""}>${h(text)}</span>`;
const DEGREE = { masters: "Master's / MS", doctoral: "PhD", bachelors: "Bachelor's" };
const FUNDING = { fully_funded: "Fully funded", partially_funded: "Partially funded", tuition_waiver: "Tuition covered or waived",
  stipend: "Stipend", assistantship: "Assistantship", salary: "Salary (employment)", self_funded: "Self-funded" };

function fundingKinds(r) {
  const k = new Set(), ft = r.funding?.funding_type;
  if (ft && ft !== "unknown") k.add(ft === "stipend_only" ? "stipend" : ft);
  for (const b of r.benefits || []) {
    if (b.benefit_type === "tuition") { if (b.coverage === "full") k.add("tuition_waiver"); else if (["partial", "fixed_amount"].includes(b.coverage)) k.add("partially_funded"); }
    if (b.benefit_type === "stipend") k.add(r.employment_contract === "yes" ? "salary" : "stipend");
  }
  if (r.employment_contract === "yes") k.add("salary");
  return [...k];
}
function fromRecord({ meta, record: r }) {
  const dl = (r.deadlines || []).filter(d => d.value).sort((a, b) => a.value.localeCompare(b.value));
  const next = dl.find(d => d.value >= today);
  const o = {
    key: "r:" + meta.id, src: "record", type: r.record_type, meta, rec: r,
    title: r.programme_title || r.name || r.title, org: r.institution || r.provider_name || "",
    country: r.country || r.host_country || "", degrees: r.degree_level ? [r.degree_level] : r.degree_levels || [],
    subjects: r.subjects || [], status: r.application_status?.status || "",
    intake: [label(r.intake_term), r.intake_year].filter(Boolean).join(" "), is2027: r.intake_year === 2027,
    deadline: next ? next.value + (next.status === "estimated" ? " (estimated)" : "") : dl.length ? `${dl.at(-1).value} (passed)` : "Not stated",
    // countdowns only for confirmed dates
    days: next?.status === "confirmed" ? daysTo(next.value) : null, nextDate: next?.value || null,
    funding: fundingKinds(r), verification: meta.verification_status, checked: meta.last_checked, added: day(meta.extracted_at),
    url: r.application_portal_url || r.official_source_url, source: r.official_source_url, summary: r.funding?.summary || "",
  };
  o.text = [o.title, o.org, cname(o.country), r.provider_name, r.department, r.supervisor_name, r.research_group,
    ...(r.research_topics || []), ...(r.skills || []), ...o.subjects.map(s => S.subjectName[s])].join(" ").toLowerCase();
  return S.byKey[o.key] = o;
}
function fromLead(l) {
  const o = {
    key: "l:" + l.id, src: "lead", type: l.kind, lead: l, title: l.title || l.url, org: l.uni_name, country: l.country,
    degrees: l.degrees || [], subjects: l.subjects || [], status: "", intake: l.intake_2027 ? "2027 mentioned" : "", is2027: l.intake_2027,
    deadline: "Not extracted", days: null, nextDate: null, funding: [], verification: "unverified_discovery",
    checked: day(l.last_checked), added: day(l.first_seen), url: l.url, source: l.url, summary: l.summary || "",
  };
  o.text = [o.title, o.org, cname(o.country), o.summary, ...Object.values(l.facts || {}), ...o.subjects.map(s => S.subjectName[s]), ...(l.snippets || [])].join(" ").toLowerCase();
  return S.byKey[o.key] = o;
}

// Trust labels: text, never colour alone.
const VER = {
  officially_verified: ["Official source checked", "b-ok", "A person checked this against the official page."],
  partially_verified: ["Read from official source", "b-info", "Extracted with quoted evidence from the official page; not yet checked by a person."],
  needs_review: ["Needs manual review", "b-warn", "Some details could not be confirmed from the source."],
  unverified_discovery: ["Source found, not yet checked", "b-muted", "Found automatically on an official site. Nothing has been extracted or checked."],
  expired_closed: ["Closed", "b-bad", ""], withdrawn: ["Withdrawn", "b-bad", ""],
};
const STATUS = { open: ["Open", "b-ok"], rolling: ["Rolling admission", "b-ok"], upcoming: ["Upcoming", "b-info"], closed: ["Closed", "b-bad"],
  paused: ["Paused", "b-warn"], not_yet_announced: ["Not yet announced", "b-muted"] };
function trust(o) {
  const out = [];
  if (STATUS[o.status]) out.push(badge(...STATUS[o.status]));
  const [t, c, tip] = VER[o.verification] || [label(o.verification), "b-muted", ""];
  out.push(badge(t, c, tip));
  if (o.checked && daysTo(o.checked) < -60) out.push(badge("Possibly outdated", "b-warn", `Last checked ${o.checked}`));
  else if (["open", "upcoming"].includes(o.status) && o.src === "record" && !o.nextDate && o.rec.deadlines?.some(d => d.value))
    out.push(badge("Possibly outdated", "b-warn", "Every published date has passed"));
  if (o.src === "record" && o.status !== "closed" && o.days == null) out.push(badge("Deadline not confirmed", "b-muted"));
  return out.join(" ");
}
const countdown = o => o.days == null ? "" : badge(o.days === 0 ? "Closes today" : `${o.days} days left`,
  o.days <= 14 ? "b-bad" : o.days <= 45 ? "b-warn" : "b-ok");
// Records first; among them the soonest confirmed deadline, then by title.
const byUrgency = (a, b) => (a.src === b.src ? 0 : a.src === "record" ? -1 : 1) || ((a.days ?? 1e9) - (b.days ?? 1e9))
  || (a.status === "closed") - (b.status === "closed") || (b.is2027 - a.is2027) || a.title.localeCompare(b.title);
const detailHref = o => `#/o/${encodeURIComponent(o.key)}`;

// At a glance: for found pages, sentences quoted from the page (unchecked); for records, the extracted values.
const GLANCE = [["duration", "Duration"], ["language", "Language"], ["tuition", "Fees"], ["funding", "Funding"]];
function glance(o) {
  if (o.src === "lead") {
    const f = o.lead.facts || {};
    return [...GLANCE.filter(([k]) => f[k]).map(([k, t]) => [t, `“${f[k]}”`]), ...(o.lead.snippets?.[0] ? [["Dates", `“${o.lead.snippets[0]}”`]] : [])];
  }
  const r = o.rec, fees = (r.tuition || []).map(money).filter(Boolean).join("; ");
  return [r.duration?.value && ["Duration", r.duration.value], fees && ["Fees", fees],
    ["Funding", o.funding.map(f => FUNDING[f]).join(", ") || "Not stated"], ["Deadline", o.deadline]].filter(Boolean);
}
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + "…" : s;
function card(o, extra = "") {
  const saved = !!S.saved[o.key], cmp = S.compare.includes(o.key);
  return `<article class="opp t-${h(o.type)}">
    <div class="opp-main">
      <h3><a href="${detailHref(o)}">${h(o.title)}</a></h3>
      <div class="meta"><span>${h(TYPE[o.type] || label(o.type))}</span><span>${h(o.org)}</span><span>${h(cname(o.country))}</span>
        ${o.degrees.length ? `<span>${h(o.degrees.map(d => DEGREE[d] || label(d)).join(", "))}</span>` : ""}
        ${o.intake ? `<span>Intake: ${h(o.intake)}</span>` : ""}</div>
      <div class="tags">${trust(o)} ${countdown(o)}</div>
      ${o.summary ? `<p class="summary">${h(o.summary)}</p>` : ""}
      ${(g => g.length ? `<dl class="glance">${g.slice(0, 4).map(([k, v]) => `<div><dt>${h(k)}</dt><dd>${h(clip(v, 150))}</dd></div>`).join("")}</dl>
        ${o.src === "lead" ? `<p class="small muted">Quoted from the page, not checked. Checked ${h(o.checked || "—")}.</p>` : ""}`
        : `<p class="small muted">No duration, fee or funding details found on the page yet. Checked ${h(o.checked || "—")}.</p>`)(glance(o))}
      ${extra}
    </div>
    <div class="opp-actions">
      ${ext(o.url, "Official page ↗", "btn")}
      <button type="button" class="ghost" data-save="${h(o.key)}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
      <label class="check small"><input type="checkbox" data-compare="${h(o.key)}"${cmp ? " checked" : ""}> Compare</label>
    </div>
  </article>`;
}
const skeleton = (n = 3) => Array.from({ length: n }, () => `<div class="skel" aria-hidden="true"></div>`).join("") + `<p class="sr-only" role="status">Loading…</p>`;

// One delegated handler for save / compare everywhere.
function toast(msg) { const t = document.getElementById("toast"); t.textContent = msg; clearTimeout(toast.t); toast.t = setTimeout(() => t.textContent = "", 4000); }
function toggleSave(key) {
  const o = S.byKey[key];
  if (S.saved[key]) delete S.saved[key];
  else if (o) S.saved[key] = { key, title: o.title, url: o.url, org: o.org, country: o.country, type: o.type, degrees: o.degrees,
    deadline: o.deadline, status: "Interested", notes: "", next: "", date: "", savedAt: today };
  store.set("saved", S.saved);
  return !!S.saved[key];
}
main.addEventListener("click", e => {
  const b = e.target.closest("[data-save]");
  if (!b) return;
  const on = toggleSave(b.dataset.save);
  b.textContent = on ? "★ Saved" : "☆ Save"; b.setAttribute("aria-pressed", on);
  toast(on ? "Saved to My Applications." : "Removed from My Applications.");
});
main.addEventListener("change", e => {
  const c = e.target.closest("[data-compare]");
  if (!c) return;
  const k = c.dataset.compare;
  if (c.checked && S.compare.length >= 4) { c.checked = false; toast("You can compare up to 4. Remove one first."); return; }
  S.compare = c.checked ? [...new Set([...S.compare, k])] : S.compare.filter(x => x !== k);
  store.set("compare", S.compare); updateCompareBar();
});
function updateCompareBar() {
  const bar = document.getElementById("cmpbar"), n = S.compare.length;
  bar.hidden = n === 0;
  bar.innerHTML = `${n} selected for comparison · <a href="#/compare">Compare${n < 2 ? " (pick at least 2)" : ""}</a> · <button type="button" class="link" id="cmpclear">Clear</button>`;
  bar.querySelector("#cmpclear").onclick = () => { S.compare = []; store.set("compare", []); updateCompareBar(); main.querySelectorAll("[data-compare]").forEach(c => c.checked = false); };
}

// ------------------------------------------------------------ CSV / files

function csvDownload(name, rows) {
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;  // block spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  download(name, "﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n"), "text/csv");
}
function download(name, text, type) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); URL.revokeObjectURL(a.href);
}
const oppRow = o => [TYPE[o.type] || o.type, o.title, o.org, cname(o.country), o.degrees.join("; "), o.intake,
  label(o.status), o.deadline, o.funding.map(f => FUNDING[f]).join("; "), VER[o.verification]?.[0], o.checked, o.url];
const OPP_HEAD = ["Type", "Title", "Institution / provider", "Country", "Degree", "Intake", "Status", "Deadline",
  "Funding", "Verification", "Last checked", "Official URL"];

// ------------------------------------------------------------ profile matching

const LEVEL = { masters: /\bmaster|\bm\.?sc\b|\bmphil\b|\bmba\b|\bllm\b|\bms\b/i, doctoral: /\bph\.?d\b|\bdoctor/i };
// Explainable filter, not a score: every rule here is listed on the profile page.
function matcher(p) {
  const other = LEVEL[p.target === "masters" ? "doctoral" : "masters"], mine = LEVEL[p.target];
  const kw = S.subjects.filter(s => p.subjects?.includes(s.slug)).flatMap(s => s.keywords);
  const subjectOk = o => !p.subjects?.length || o.subjects.some(s => p.subjects.includes(s)) || (o.src === "record" && !o.subjects.length);
  const ok = o => o.degrees.includes(p.target) && (!p.countries?.length || p.countries.includes(o.country)) && subjectOk(o)
    && o.status !== "closed" && (!p.intake || o.src === "lead" || !o.rec.intake_year || String(o.rec.intake_year) === p.intake)
    && (p.fundingNeed !== "full" || o.src === "lead" || o.funding.includes("fully_funded") || o.funding.includes("salary"))
    && (o.src === "record" ? eligibility(o.rec, p.iso2).status !== "no" : !(other.test(o.title) && !mine.test(o.title)));
  // Leads are tagged from whole pages, so rank pages whose title names the level or subject first.
  const rel = o => o.src === "record" ? 3 : (mine.test(o.title) ? 1 : 0) + (kw.some(k => o.title.toLowerCase().includes(k)) ? 1 : 0);
  return { ok, rel };
}
function whyMatched(o, p) {
  const subj = o.subjects.filter(s => p.subjects?.includes(s)).map(s => S.subjectName[s]).join(", ");
  const elig = o.src === "record" ? eligibility(o.rec, p.iso2) : null;
  return [subj || (o.src === "record" && !o.subjects.length ? "open to all subjects" : ""), DEGREE[p.target],
    p.countries?.length ? cname(o.country) : "", elig && elig.status !== "unknown" ? elig.text : ""].filter(Boolean).join(" · ");
}

// ------------------------------------------------------------ views

const options = (pairs, sel) => pairs.map(([v, t]) => `<option value="${h(v)}"${String(v) === String(sel ?? "") ? " selected" : ""}>${h(t)}</option>`).join("");
const countryPairs = ccs => [...new Set(ccs)].filter(Boolean).map(c => [c, cname(c)]).sort((a, b) => a[1].localeCompare(b[1]));
const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const go = (id, filter) => { S.filters[id] = filter; location.hash = "#/" + id; };

function profileFilled(p) {
  const keys = ["iso2", "highestDegree", "gpa", "gpaScale", "englishTest", "englishScore", "birthYear", "target"];
  return p ? keys.filter(k => p[k] != null && p[k] !== "").length / keys.length : 0;
}

async function dashboard() {
  const saved = Object.values(S.saved), p = S.profile;
  const active = saved.filter(s => !["Interested", "Shortlisted", "Rejected", "Withdrawn", "Offer received"].includes(s.status));
  const upcoming = S.records.filter(o => o.nextDate && o.status !== "closed").sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const myDates = saved.filter(s => s.date && s.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const viewed = S.viewed.map(k => S.byKey[k] || S.saved[k]).filter(Boolean).slice(0, 5);
  const QUICK = [["Master's / MS", "programmes", { degree: "masters" }], ["PhD positions", "research", {}], ["Fully funded", "funding", { funding: "fully_funded" }],
    ["Open now", "explore", { status: "open" }], ["2027 intake", "explore", { intake: "2027" }], ["Has a confirmed deadline", "explore", { sort: "deadline", dated: "1" }]];
  const pct = Math.round(profileFilled(p) * 100), my = nav;
  main.innerHTML = `<h1>My Study Planner</h1>
    <form id="hs" role="search" class="search-lg"><input name="q" type="search" list="suggest" autocomplete="off"
        placeholder="Programme, subject, university, country, scholarship or research topic" aria-label="Search all opportunities">
      <button>Search</button>${suggestList()}</form>
    <div class="chips" aria-label="Quick filters">${QUICK.map(([t], i) => `<button type="button" class="chip" data-i="${i}">${t}</button>`).join("")}</div>
    <div class="summary">
      <a href="#/applications"><b>${saved.length}</b> saved</a>
      <a href="#/applications"><b>${active.length}</b> in progress</a>
      <a href="#/calendar"><b>${upcoming.filter(o => daysTo(o.nextDate) <= 60).length + myDates.filter(s => daysTo(s.date) <= 60).length}</b> dates in the next 60 days</a>
      <a href="#/profile"><b>${pct}%</b> profile complete</a>
    </div>
    ${pct < 50 ? `<div class="notice small">Add your nationality, degree, grade and English score in <a href="#/profile">Profile &amp; Eligibility</a> to see
      which opportunities you meet the published requirements for.</div>` : ""}
    <div class="grid2">
      <section><h2>Upcoming deadlines</h2>
        ${upcoming.length || myDates.length ? `<ul class="list">${[
          ...upcoming.slice(0, 6).map(o => [o.nextDate, `<li><span class="date">${h(o.nextDate)}</span> <a href="${detailHref(o)}">${h(o.title)}</a> ${countdown(o)}
            <div class="small muted">${h(o.org)} · ${h(cname(o.country))}${o.days == null ? " · estimated date" : ""}</div></li>`]),
          ...myDates.slice(0, 4).map(s => [s.date, `<li><span class="date">${h(s.date)}</span> ${h(s.next || "Your date")}: <a href="#/applications">${h(s.title)}</a>
            <div class="small muted">Your own date (My Applications)</div></li>`])].sort((a, b) => a[0].localeCompare(b[0])).map(x => x[1]).join("")}</ul><p class="small"><a href="#/calendar">Open the calendar →</a></p>`
          : `<div class="empty">No dated deadlines yet.</div>`}</section>
      <section><h2>My applications</h2>
        ${saved.length ? `<ul class="list">${saved.slice(-6).reverse().map(s => `<li><a href="${s.key.startsWith("r:") || S.byKey[s.key] ? `#/o/${encodeURIComponent(s.key)}` : "#/applications"}">${h(s.title)}</a>
          <div class="small muted">${h(s.status)} · ${h(s.org)}${s.next ? " · next: " + h(s.next) : ""}</div></li>`).join("")}</ul><p class="small"><a href="#/applications">All applications →</a></p>`
          : `<div class="empty">Nothing saved yet. Use ☆ Save on any opportunity.</div>`}
        ${viewed.length ? `<h2>Recently viewed</h2><ul class="list">${viewed.map(o => `<li><a href="#/o/${encodeURIComponent(o.key)}">${h(o.title)}</a></li>`).join("")}</ul>` : ""}</section>
    </div>
    <h2>Recently added</h2>
    <p class="small muted">Checked records, then the newest pages found by the crawler (not yet checked).</p>
    <div id="recent">${skeleton(2)}</div>`;
  main.querySelector("#hs").onsubmit = e => { e.preventDefault(); go("explore", { q: e.target.q.value }); };
  main.querySelectorAll("button.chip").forEach(b => b.onclick = () => { const [, id, f] = QUICK[b.dataset.i]; go(id, { ...f }); });
  const recs = [...S.records].sort((a, b) => b.added.localeCompare(a.added)).slice(0, 4);
  const leads = (await loadLeads()).filter(o => o.is2027).sort((a, b) => (b.lead.first_seen || "").localeCompare(a.lead.first_seen || "")).slice(0, 4);
  const box = main.querySelector("#recent");
  if (box && !stale(my)) box.innerHTML = [...recs, ...leads].map(o => card(o, `<div class="small muted">Added ${h(o.added)}</div>`)).join("") || `<div class="empty">No data yet.</div>`;
}
function suggestList() {
  const names = [...S.subjects.map(s => s.name), ...countryPairs(S.records.map(o => o.country).concat(Object.keys(S.stats.leads_by_country || {}))).map(c => c[1]),
    ...S.records.map(o => o.title)];
  return `<datalist id="suggest">${[...new Set(names)].map(n => `<option value="${h(n)}">`).join("")}</datalist>`;
}

const PRESETS = {
  explore: { title: "All opportunities", intro: "Programmes, scholarships and research positions in one list." },
  programmes: { title: "Find Programmes", type: "admission", intro: "Master's, MS and PhD admissions." },
  funding: { title: "Funding Finder", type: "scholarship", intro: "Scholarships and grants. Funding is broken down on each detail page; nothing is called fully funded without evidence." },
  research: { title: "Research Positions", type: "research_position", intro: "Funded PhD positions and research vacancies tied to a degree. Salaried jobs and studentships are labelled separately." },
};
async function explore(id) {
  const P = PRESETS[id];
  const f = { q: "", mode: "all", src: "", type: "", country: "", degree: "", subject: "", status: "", funding: "", intake: "", contract: "",
              elig: "", dated: "", sort: "relevance", shown: 30, view: "cards", ...(S.filters[id] || {}) };
  main.innerHTML = `<h1>${h(P.title)}</h1><p class="muted small">${h(P.intro)}</p>${skeleton(4)}`;
  const loadTok = nav, items = (await allItems()).filter(o => !P.type || o.type === P.type);
  if (stale(loadTok)) return;
  const p = S.profile, M = p ? matcher(p) : null;
  const sel = (name, lbl, pairs) => `<label>${lbl}<select name="${name}">${options(pairs, f[name])}</select></label>`;
  main.innerHTML = `<h1>${h(P.title)}</h1><p class="muted small">${h(P.intro)}</p>
    <div class="tabs" role="tablist">${[["all", "Explore all opportunities"], ["matches", "My matches"]].map(([v, t]) =>
      `<button type="button" role="tab" data-mode="${v}" aria-selected="${f.mode === v}">${t}</button>`).join("")}</div>
    <form class="filters" id="f" role="search">
      <label class="wide">Search<input name="q" type="search" list="suggest" value="${h(f.q)}" placeholder="title, university, country, subject${id === "research" ? ", supervisor, skill" : ""}"></label>
      ${P.type ? "" : sel("type", "Type", [["", "Any type"], ...Object.entries(TYPE)])}
      ${sel("country", "Country", [["", "All countries"], ...countryPairs(items.map(o => o.country))])}
      ${sel("degree", "Degree level", [["", "Any level"], ["masters", "Master's / MS"], ["doctoral", "PhD / doctoral"]])}
      ${sel("subject", "Subject", [["", "Any subject"], ...S.subjects.map(s => [s.slug, s.name])])}
      ${sel("status", "Status", [["", "Any status"], ["open", "Open"], ["upcoming", "Upcoming"], ["closed", "Closed"], ["unknown", "Status / deadline unknown"]])}
      ${sel("funding", "Funding", [["", "Any funding"], ...Object.entries(FUNDING)])}
      ${sel("intake", "Intake", [["", "Any intake"], ["2027", "2027"]])}
      ${id === "research" ? sel("contract", "Contract", [["", "Any"], ["yes", "Salaried employment"], ["no", "Studentship / scholarship"], ["unknown", "Not stated"]]) : ""}
      ${sel("src", "Verification", [["", "Checked records and found pages"], ["record", "Read from official source only"], ["lead", "Found, not yet checked"]])}
      ${sel("sort", "Sort by", [["relevance", "Relevance"], ["deadline", "Deadline (soonest)"], ["recent", "Recently added"]])}
      <label class="check"><input type="checkbox" name="elig" value="1"${f.elig ? " checked" : ""}> Eligible for my nationality${p?.iso2 ? ` (${h(cname(p.iso2))})` : ""}</label>
      <label class="check"><input type="checkbox" name="dated" value="1"${f.dated ? " checked" : ""}> Has a confirmed deadline</label>
      ${suggestList()}
    </form>
    <div class="bar"><span id="count" class="muted" role="status"></span><span id="active" class="small"></span>
      <span><span class="seg" role="group" aria-label="Layout">${[["cards", "Cards"], ["table", "Table"]].map(([v, t]) =>
        `<button type="button" class="ghost" data-view="${v}" aria-pressed="${f.view === v}">${t}</button>`).join("")}</span>
      <button type="button" class="ghost" id="clear">Clear filters</button> <button type="button" class="ghost" id="csv">Export CSV</button></span></div>
    <div id="list"></div>`;
  const form = main.querySelector("#f");
  let rows = [];
  const render = () => {
    const fd = new FormData(form);
    for (const k of Object.keys(f)) if (!["mode", "shown", "view"].includes(k)) f[k] = fd.get(k) ?? "";
    S.filters[id] = { ...f };
    const q = f.q.trim().toLowerCase(), terms = q.split(/\s+/).filter(Boolean);
    if (f.mode === "matches" && !p) {
      main.querySelector("#list").innerHTML = `<div class="empty">My matches needs a profile. <a href="#/profile">Set up Profile &amp; Eligibility</a>.</div>`;
      main.querySelector("#count").textContent = ""; return;
    }
    const st = o => ["open", "rolling"].includes(o.status) ? "open" : ["upcoming", "closed"].includes(o.status) ? o.status : "unknown";
    rows = items.filter(o => (f.mode !== "matches" || M.ok(o)) && (!f.src || o.src === f.src) && (!f.type || o.type === f.type)
      && (!f.country || o.country === f.country) && (!f.degree || o.degrees.includes(f.degree)) && (!f.subject || o.subjects.includes(f.subject))
      && (!f.status || st(o) === f.status) && (!f.funding || o.funding.includes(f.funding)) && (!f.intake || o.is2027)
      && (!f.contract || (o.rec?.employment_contract || "unknown") === f.contract) && (!f.dated || o.days != null)
      && (!f.elig || (o.src === "record" && ["yes", "maybe"].includes(eligibility(o.rec, p?.iso2).status)))
      && terms.every(t => o.text.includes(t)));
    const rel = o => (q && o.title.toLowerCase().includes(q) ? 4 : 0) + (q && o.org.toLowerCase().includes(q) ? 2 : 0) + (M && f.mode === "matches" ? M.rel(o) : 0);
    rows.sort(f.sort === "deadline" ? (a, b) => (a.nextDate || "9").localeCompare(b.nextDate || "9") || byUrgency(a, b)
      : f.sort === "recent" ? (a, b) => b.added.localeCompare(a.added) || byUrgency(a, b)
      : (a, b) => rel(b) - rel(a) || byUrgency(a, b));
    const act = [...form.querySelectorAll("select, input")].filter(el => el.name !== "sort" && (el.type === "checkbox" ? el.checked : el.value)).length;
    main.querySelector("#active").textContent = act ? `${act} filter${act > 1 ? "s" : ""} active` : "";
    main.querySelector("#count").textContent = `${rows.length.toLocaleString("en")} result${rows.length === 1 ? "" : "s"}`;
    const page = rows.slice(0, f.shown), g = o => Object.fromEntries(glance(o));
    main.querySelector("#list").innerHTML = rows.length
      ? (f.view === "table"
        ? `<div class="table-wrap"><table class="opp-table"><thead><tr><th>Opportunity</th><th>Institution</th><th>Country</th><th>Level</th><th>Duration</th><th>Fees</th><th>Funding</th><th>Deadline</th><th>Source</th></tr></thead><tbody>
          ${page.map(o => `<tr><td><a href="${detailHref(o)}">${h(o.title)}</a><div class="small muted">${h(TYPE[o.type] || "")}</div></td><td>${h(o.org)}</td><td>${h(cname(o.country))}</td>
            <td>${h(o.degrees.map(d => DEGREE[d] || d).join(", "))}</td>${["Duration", "Fees", "Funding"].map(k => `<td class="small">${h(clip(g(o)[k] || "—", 90))}</td>`).join("")}
            <td>${h(o.deadline)} ${countdown(o)}</td><td class="small">${(VER[o.verification] || [""])[0] ? h(VER[o.verification][0]) : ""}</td></tr>`).join("")}</tbody></table></div>`
        : page.map(o => card(o, f.mode === "matches" ? `<p class="small">Matched on: ${h(whyMatched(o, p))}. This is a filter on your profile, not a prediction of admission.</p>` : "")).join(""))
        + (rows.length > f.shown ? `<p><button type="button" id="more">Show ${Math.min(30, rows.length - f.shown)} more</button></p>` : "")
      : `<div class="empty">No results. ${act ? "Try removing a filter, or " : ""}${q ? "try a shorter search term." : ""}${f.mode === "matches" ? " Widen the subjects or countries in your profile." : ""}</div>`;
    main.querySelector("#more")?.addEventListener("click", () => { f.shown += 30; S.filters[id].shown = f.shown; render(); });
  };
  const my = nav, later = debounce(() => { if (!stale(my)) { f.shown = 30; render(); } });
  form.oninput = later;
  form.onsubmit = e => e.preventDefault();
  main.querySelectorAll(".seg [data-view]").forEach(b => b.onclick = () => {
    f.view = b.dataset.view; S.filters[id] = { ...f };
    main.querySelectorAll(".seg [data-view]").forEach(x => x.setAttribute("aria-pressed", x === b)); render();
  });
  main.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => {
    f.mode = b.dataset.mode; f.shown = 30;
    main.querySelectorAll("[data-mode]").forEach(x => x.setAttribute("aria-selected", x === b)); render();
  });
  main.querySelector("#clear").onclick = () => { S.filters[id] = { mode: f.mode }; explore(id); };
  main.querySelector("#csv").onclick = () => csvDownload(`ggo-${id}.csv`, [OPP_HEAD, ...rows.map(oppRow)]);
  render();
}

// ------------------------------------------------------------ detail page

const evidence = ev => ev ? `<blockquote>“${h(ev.excerpt)}” ${ext(ev.source_url, "source")}</blockquote>` : "";
const money = m => m && m.amount != null ? `${m.amount} ${m.currency}${m.period ? " " + label(m.period) : ""}${m.status === "estimated" ? " (estimated)" : ""}` : null;
const row = (k, v, ev = null) => `<tr><th scope="row">${h(k)}</th><td>${v == null || v === "" ? `<span class="muted">Not stated</span>` : v}${evidence(ev)}</td></tr>`;
const OUT_CLS = { meets: ["✓", "b-ok"], fails: ["✗", "b-bad"], missing: ["?", "b-warn"], manual: ["!", "b-info"] };
const outcomeBadge = o => badge(`${OUT_CLS[o][0]} ${OUTCOME[o]}`, OUT_CLS[o][1]);

function fundingTable(r) {
  const ben = t => (r.benefits || []).filter(b => t.includes(b.benefit_type));
  const cell = list => list.length ? list.map(b => [b.coverage && label(b.coverage), money(b.money), b.details].filter(Boolean).join(" · ") || "Mentioned, amount not stated").join("<br>") : null;
  const evs = list => list[0]?.evidence || list[0]?.money?.evidence;
  const salary = r.employment_contract === "yes";
  const rows = [["Tuition", ["tuition"]], [salary ? "Salary" : "Stipend", ["stipend"]], ["Accommodation", ["accommodation"]],
    ["Health insurance", ["health_insurance"]], ["Travel / relocation", ["travel", "relocation"]], ["Research / fieldwork allowance", ["research_allowance"]], ["Other", ["other"]]];
  const f = r.funding || {};
  return `<table class="kv-table"><tbody>
    ${row("Funding type", f.funding_type && f.funding_type !== "unknown" ? h(label(f.funding_type)) + (f.certainty && f.certainty !== "not_specified" ? ` · ${h(label(f.certainty))}` : "") : null, f.evidence)}
    ${rows.map(([k, t]) => { const l = ben(t); return l.length || k !== "Other" ? row(k, cell(l) && h(cell(l)).replaceAll("&lt;br&gt;", "<br>"), evs(l)) : ""; }).join("")}
    ${row("Separate scholarship application", f.separate_application && f.separate_application !== "unknown" ? h(f.separate_application) : null)}
    ${row("Funding duration and conditions", f.summary ? h(f.summary) : null)}
  </tbody></table>`;
}
async function detail(key) {
  main.innerHTML = skeleton(3);
  const my = nav;
  if (key.startsWith("l:")) await loadLeads();
  if (stale(my)) return;
  const o = S.byKey[key], s = S.saved[key];
  if (!o) {
    main.innerHTML = `<h1>${h(s?.title || "Not found")}</h1><div class="empty">This item is no longer in the data (the page may have moved or been removed).
      ${s ? `Your saved copy: ${ext(s.url, "official page ↗")}` : ""} <a href="#/explore">Back to search</a></div>`;
    return;
  }
  S.viewed = [key, ...S.viewed.filter(k => k !== key)].slice(0, 10); store.set("viewed", S.viewed);
  const r = o.rec, p = S.profile || {}, saved = !!S.saved[key];
  const head = `<p><button type="button" class="link" id="back">← Back</button></p>
    <h1>${h(o.title)}</h1>
    <div class="meta"><span>${h(TYPE[o.type] || label(o.type))}</span><span>${h(o.org)}</span><span>${h(cname(o.country))}</span>
      ${o.degrees.length ? `<span>${h(o.degrees.map(d => DEGREE[d] || d).join(", "))}</span>` : ""}</div>
    <div class="tags">${trust(o)} ${countdown(o)}</div>
    <div class="actions">${ext(o.url, o.src === "record" && r.application_portal_url ? "Apply on the official portal ↗" : "Open the official page ↗", "btn btn-lg")}
      <button type="button" class="ghost" data-save="${h(key)}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
      <label class="check"><input type="checkbox" data-compare="${h(key)}"${S.compare.includes(key) ? " checked" : ""}> Compare</label></div>`;
  let body;
  if (o.src === "lead") {
    const l = o.lead;
    body = `<div class="notice small">Found automatically on the institution's official website. Deadline, funding and requirements have <b>not</b> been
      extracted or checked yet: read them on the official page.</div>
      <h2>Overview</h2><table class="kv-table"><tbody>
      ${row("Description (from the page)", o.summary ? `“${h(o.summary)}”` : null)}
      ${row("Subjects (guessed from the page)", o.subjects.map(x => h(S.subjectName[x] || x)).join(", "))}
      ${row("Intake", l.intake_2027 ? "The page mentions 2027" : null)}
      ${GLANCE.map(([k, t]) => row(`${t} (quoted, unchecked)`, l.facts?.[k] ? `“${h(l.facts[k])}”` : null)).join("")}
      ${row("Deadline", null)}</tbody></table>
      <h2>Sentences found on the page</h2><p class="small muted">Copied word for word, not interpreted.</p>
      ${(l.snippets || []).map(x => `<blockquote>“${h(x)}”</blockquote>`).join("") || `<p class="muted small">No dated sentences were found on the page.</p>`}
      <h2>Source</h2><table class="kv-table"><tbody>${row("Source page", ext(l.url, l.url))}
      ${row("First found", h(day(l.first_seen)))}${row("Last checked", h(day(l.last_checked)))}${row("Page content last changed", h(day(l.last_changed)))}
      ${row("Verification", h(VER.unverified_discovery[2]))}</tbody></table>`;
  } else {
    const dl = r.deadlines || [], req = r.requirements || [];
    const checks = checkRequirements(r, p);
    const docs = req.filter(q => q.kind === "document");
    const contract = { yes: "Salaried employment contract", no: "Studentship / scholarship (not employment)" }[r.employment_contract];
    body = `<h2>Overview</h2><table class="kv-table"><tbody>
      ${r.department || r.research_group ? row("Department / group", h([r.department, r.research_group].filter(Boolean).join(" · "))) : ""}
      ${r.record_type === "research_position" ? row("Supervisor", r.supervisor_name ? h(r.supervisor_name) : null) + row("Contract", contract ? h(contract) : null, r.employment_evidence)
        + row("Research topics", (r.research_topics || []).map(h).join(", ")) + row("Skills asked for", (r.skills || []).map(h).join(", ")) : ""}
      ${row("Subjects", o.subjects.length ? o.subjects.map(x => h(S.subjectName[x] || x)).join(", ") : r.record_type === "scholarship" ? "Not restricted by subject in the source" : null)}
      ${row("Intake", o.intake ? h(o.intake) : null)}
      ${r.start_date ? row("Start date", r.start_date.value ? h(r.start_date.value) : null, r.start_date.evidence) : ""}
      ${row("Duration", r.duration?.value ? h(r.duration.value) : null, r.duration?.evidence)}
      ${r.tuition ? row("Tuition fee", r.tuition.map(money).filter(Boolean).map(h).join("<br>"), r.tuition[0]?.evidence) : ""}
      ${r.application_fee ? row("Application fee", money(r.application_fee) && h(money(r.application_fee)), r.application_fee.evidence) : ""}
      ${row("Application status", o.status ? h(STATUS[o.status]?.[0] || label(o.status)) : null, r.application_status?.evidence)}
      ${row("International applicants", r.international_eligible && r.international_eligible !== "unknown" ? h(r.international_eligible) : null)}
      ${r.admission_required_first && r.admission_required_first !== "unknown" ? row("Admission needed first", h(r.admission_required_first)) : ""}
      </tbody></table>
      <h2>Deadlines</h2>
      ${dl.length ? `<table class="kv-table"><tbody>${dl.map(d => row(label(d.deadline_type) + (d.applies_to ? ` (${d.applies_to})` : ""),
        d.value ? `${h(d.value)}${d.timezone ? ` · ${h(d.timezone)}` : " · time zone not stated"}${d.label_published ? ` · “${h(d.label_published)}”` : ""}
          ${d.status === "estimated" ? ` ${badge("Estimated, not confirmed", "b-warn")} <span class="small">${h(d.reasoning)}</span>` : ""}` : h(label(d.status)), d.evidence)).join("")}</tbody></table>`
        : `<p class="muted">Not stated. Check the official page.</p>`}
      <h2>Funding breakdown</h2><p class="small muted">Only what the source states. "Not stated" means the source does not say: it does not mean zero, and it does not mean covered.</p>
      ${fundingTable(r)}
      <h2>Eligibility and requirements</h2>
      <p class="small muted">Compared with your <a href="#/profile">profile</a>. This checks published requirements one by one; it does not predict admission.</p>
      <div class="table-wrap"><table><thead><tr><th>Published requirement</th><th>Your profile</th><th>Outcome</th></tr></thead><tbody>
      ${checks.map(c => `<tr><td><b>${h(c.requirement)}</b>${c.optional ? " (optional)" : ""}${c.published ? `<div class="small">${h(c.published)}</div>` : ""}${evidence(c.evidence)}</td>
        <td>${h(c.yours)}${c.note ? `<div class="small muted">${h(c.note)}</div>` : ""}</td><td>${outcomeBadge(c.outcome)}</td></tr>`).join("")}
      </tbody></table></div>
      ${checks.some(c => c.outcome === "missing") ? `<p class="small"><a href="#/profile">Add the missing details to your profile →</a></p>` : ""}
      <h2>Documents</h2>${docs.length ? `<ul>${docs.map(q => `<li>${h(q.name)}${q.details ? ` — ${h(q.details)}` : ""}${evidence(q.evidence)}</li>`).join("")}</ul>` : `<p class="muted">Not stated. See the official page and the <a href="#/prepare">Preparation Centre</a> checklist.</p>`}
      <h2>How to apply</h2><p>Follow the steps on the ${ext(o.url, "official page")}.${r.contact_url ? ` Contact: ${ext(r.contact_url, "contact page")}.` : ""}</p>
      <h2>Source and verification</h2><table class="kv-table"><tbody>
      ${row("Official source", ext(r.official_source_url, r.official_source_url))}
      ${r.application_portal_url ? row("Application portal", ext(r.application_portal_url, r.application_portal_url)) : ""}
      ${row("Provider", r.provider_name ? h(r.provider_name) + (r.provider_category ? ` (${h(label(r.provider_category))})` : "") : h(o.org))}
      ${row("Verification", `${h(VER[o.verification]?.[0] || o.verification)}<div class="small muted">${h(VER[o.verification]?.[2] || "")}</div>`)}
      ${row("Extracted", `${h(o.meta.extracted_at)} by ${h(o.meta.extracted_by)}${o.meta.reviewed_by ? `, reviewed by ${h(o.meta.reviewed_by)}` : ""}`)}
      ${row("Last checked", h(o.checked))}
      ${o.meta.lead_id ? row("Discovered", `By the crawler on the institution's site (lead ${h(o.meta.lead_id)})`) : ""}
      ${o.meta.reviewer_notes ? row("Reviewer note", h(o.meta.reviewer_notes)) : ""}
      </tbody></table>`;
  }
  main.innerHTML = head + body;
  main.querySelector("#back").onclick = () => history.length > 1 ? history.back() : (location.hash = "#/explore");
}

// ------------------------------------------------------------ compare

async function compare() {
  main.innerHTML = skeleton(2);
  const my = nav;
  if (S.compare.some(k => k.startsWith("l:"))) await loadLeads();
  if (stale(my)) return;
  const list = S.compare.map(k => S.byKey[k]).filter(Boolean);
  if (list.length < 2) {
    main.innerHTML = `<h1>Compare</h1><div class="empty">Tick “Compare” on 2 to 4 opportunities, then come back here. ${list.length ? `(${list.length} selected)` : ""}</div>`;
    return;
  }
  const rq = (o, kinds) => (o.rec?.requirements || []).filter(q => kinds.includes(q.kind)).map(q => q.name + (q.min_value ? ` (${q.min_value})` : "")).join("; ");
  const ben = (o, t) => (o.rec?.benefits || []).filter(b => b.benefit_type === t).map(b => [b.coverage && label(b.coverage), money(b.money)].filter(Boolean).join(" ")).join("; ");
  const FIELDS = [
    ["Type", o => TYPE[o.type]], ["University / provider", o => o.org], ["Country", o => cname(o.country)],
    ["Degree level", o => o.degrees.map(d => DEGREE[d] || d).join(", ")], ["Duration", o => o.rec?.duration?.value],
    ["Tuition fee", o => (o.rec?.tuition || []).map(money).filter(Boolean).join("; ")],
    ["Funding", o => o.funding.map(f => FUNDING[f]).join(", ")], ["Tuition coverage", o => ben(o, "tuition")],
    ["Stipend / salary", o => ben(o, "stipend")], ["Entry requirements", o => rq(o, ["prior_degree", "min_grade", "academic_background", "work_experience", "research_experience", "age_limit"])],
    ["English requirement", o => rq(o, ["english_test"])], ["Deadline", o => o.deadline], ["Intake / start", o => o.intake || o.rec?.start_date?.value],
    ["Verification", o => VER[o.verification]?.[0]], ["Last checked", o => o.checked],
  ];
  const val = (f, o) => f[1](o) || (o.src === "lead" ? "Not extracted" : "Not stated");
  main.innerHTML = `<h1>Compare</h1><p class="small muted">Rows where the options differ are highlighted. "Not stated" means the source does not say.</p>
    <div class="table-wrap"><table class="compare"><thead><tr><th></th>${list.map(o => `<th><a href="${detailHref(o)}">${h(o.title)}</a>
      <div><button type="button" class="link" data-rm="${h(o.key)}">Remove</button></div></th>`).join("")}</tr></thead><tbody>
    ${FIELDS.map(f => { const vs = list.map(o => val(f, o)); return `<tr class="${new Set(vs).size > 1 ? "diff" : ""}"><th scope="row">${h(f[0])}${new Set(vs).size > 1 ? ' <span class="sr-only">(differs)</span>' : ""}</th>${vs.map(v => `<td>${h(v)}</td>`).join("")}</tr>`; }).join("")}
    <tr><th scope="row">Official link</th>${list.map(o => `<td>${ext(o.url, "Open ↗")}</td>`).join("")}</tr>
    </tbody></table></div>
    <p><button type="button" id="csv">Export comparison (CSV)</button></p>`;
  main.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { S.compare = S.compare.filter(k => k !== b.dataset.rm); store.set("compare", S.compare); updateCompareBar(); compare(); });
  main.querySelector("#csv").onclick = () => csvDownload("ggo-comparison.csv", [["", ...list.map(o => o.title)],
    ...FIELDS.map(f => [f[0], ...list.map(o => val(f, o))]), ["Official link", ...list.map(o => o.url)]]);
}

// ------------------------------------------------------------ universities

const rankLinks = u => {
  const g = (site, extra = "") => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${extra}"${u.name}"`)}`;
  return `${ext(g("topuniversities.com"), "QS")} · ${ext(g("usnews.com", "best global universities "), "US News")}`;
};
const guideFor = cc => COUNTRY_GUIDES.find(g => g.cc === cc);
const linkCell = l => l ? `${ext(l.href, l.name)} <span class="small muted">${l.checked ? `link checked ${h(l.checked)}` : "not auto-checked"}</span>` : `<span class="muted">—</span>`;

async function universities() {
  main.innerHTML = `<h1>University Explorer</h1>${skeleton(3)}`;
  const my = nav, unis = await loadUnis();
  if (stale(my)) return;
  const f = { q: "", country: "", lo: "", hi: "", shown: 50, ...(S.filters.universities || {}) };
  main.innerHTML = `<h1>University Explorer</h1>
    <p class="muted small">All ${h(unis.length.toLocaleString("en"))} higher-education institutions in OpenAlex (open data). <b>Research rank</b> orders them by
    OpenAlex h-index, an open measure of research impact. It is <b>not</b> a QS or US News rank: use the QS / US News links to look those up.</p>
    <form class="filters" id="f" role="search">
      <label class="wide">Search<input name="q" type="search" value="${h(f.q)}" placeholder="university or city"></label>
      <label>Country<select name="country">${options([["", "All countries"], ...countryPairs(unis.map(u => u.country))], f.country)}</select></label>
      <label>Research rank from<input name="lo" type="number" min="1" value="${h(f.lo)}" placeholder="1"></label>
      <label>to<input name="hi" type="number" min="1" value="${h(f.hi)}" placeholder="any"></label>
    </form>
    <div id="guide"></div>
    <div class="bar"><span id="count" class="muted" role="status"></span></div>
    <div class="table-wrap"><table><thead><tr><th>Research rank</th><th>University</th><th>Country</th><th>Pages found</th><th>Rankings</th></tr></thead><tbody id="rows"></tbody></table></div>
    <p><button type="button" id="more">Show more</button></p>`;
  const leadCount = {};
  (await loadLeads()).forEach(o => leadCount[o.lead.uni] = (leadCount[o.lead.uni] || 0) + 1);
  if (stale(my)) return;
  const form = main.querySelector("#f");
  let rows = [];
  const render = () => {
    Object.assign(f, Object.fromEntries(new FormData(form))); S.filters.universities = { ...f };
    const q = f.q.trim().toLowerCase(), lo = +f.lo || 1, hi = +f.hi || Infinity;
    rows = unis.filter(u => (!f.country || u.country === f.country) && u.research_rank >= lo && u.research_rank <= hi
      && (!q || `${u.name} ${u.city || ""}`.toLowerCase().includes(q)));
    const g = f.country && guideFor(f.country);
    main.querySelector("#guide").innerHTML = g ? `<div class="notice small"><b>${h(cname(g.cc))}:</b> ${ext(g.study.href, g.study.name)} · visas: ${ext(g.visa.href, g.visa.name)}
      · <a href="#/prepare">full country guide</a></div>` : "";
    main.querySelector("#count").textContent = `${rows.length.toLocaleString("en")} universities`;
    main.querySelector("#rows").innerHTML = rows.slice(0, f.shown).map(u => `<tr><td>${h(u.research_rank)}</td>
      <td>${u.homepage ? ext(u.homepage, u.name) : h(u.name)}<div class="small muted">${h(u.city || "")}</div></td>
      <td>${h(cname(u.country))}</td><td>${leadCount[u.id] ? `<a href="#/explore" data-uni="${h(u.name)}" data-cc="${h(u.country)}">${h(leadCount[u.id])}</a>` : `<span class="muted">—</span>`}</td>
      <td class="small">${rankLinks(u)}</td></tr>`).join("");
    main.querySelector("#more").hidden = rows.length <= f.shown;
  };
  main.querySelector("#rows").onclick = e => { const a = e.target.closest("[data-uni]"); if (a) S.filters.explore = { q: a.dataset.uni, country: a.dataset.cc }; };
  form.oninput = debounce(() => { if (!stale(my)) { f.shown = 50; render(); } });
  form.onsubmit = e => e.preventDefault();
  main.querySelector("#more").onclick = () => { f.shown += 50; render(); };
  render();
}

// ------------------------------------------------------------ profile & eligibility

async function pdfText(file) {
  const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
  const pdfjs = await import(base + "pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = "";
  for (let i = 1; i <= Math.min(doc.numPages, 15); i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items;
    out += items.map(it => it.str + (it.hasEOL ? "\n" : " ")).join("") + "\n";
  }
  return out;
}

async function profileView() {
  main.innerHTML = `<h1>Profile &amp; Eligibility</h1>${skeleton(3)}`;
  const my = nav, unis = await loadUnis();
  if (stale(my)) return;
  const ccs = countryPairs(unis.map(u => u.country));
  const p = { target: "masters", countries: [], subjects: [], ...(S.profile || {}) };
  const yr = new Date().getFullYear();
  const num = (name, lbl, attrs) => `<label>${lbl}<input name="${name}" type="number" ${attrs} value="${h(p[name] ?? "")}"></label>`;
  const txt = (name, lbl) => `<label>${lbl}<input name="${name}" value="${h(p[name] ?? "")}" maxlength="120"></label>`;
  const sel = (name, lbl, pairs) => `<label>${lbl}<select name="${name}">${options(pairs, p[name] ?? "")}</select></label>`;
  main.innerHTML = `<h1>Profile &amp; Eligibility</h1>
    <div class="notice small">Your profile is stored <b>only in this browser</b> (local storage), not on a server and not synchronised between devices.
      A CV you read is processed in this browser and never uploaded. <button type="button" class="link" id="wipe">Delete my profile</button></div>
    <details class="card"${S.profile ? "" : " open"}><summary><b>Fill the form from your CV (optional)</b></summary>
      <label>PDF or text file <input type="file" id="file" accept=".pdf,.txt,application/pdf,text/plain"></label>
      <p class="small muted">Or paste the text:</p><textarea id="text" rows="5" style="width:100%" aria-label="CV text"></textarea>
      <p><button type="button" id="read">Read CV</button> <span id="msg" class="small muted" role="status"></span></p></details>
    <form id="prof" class="card" novalidate>
      <fieldset><legend>About you</legend><div class="form">
        ${sel("iso2", "Nationality", [["", "Select"], ...ccs])}
        ${sel("residence", "Country of residence", [["", "Select"], ...ccs])}
        ${num("birthYear", "Birth year (for age limits)", `min="${yr - 80}" max="${yr - 15}"`)}</div></fieldset>
      <fieldset><legend>Education</legend><div class="form">
        ${sel("highestDegree", "Highest completed degree", [["", "Unknown"], ["bachelors", "Bachelor's"], ["masters", "Master's"], ["doctoral", "PhD"]])}
        ${txt("degreeTitle", "Degree title")}${txt("degreeSubject", "Subject")}${txt("institution", "Institution")}
        ${num("gradYear", "Graduation year", `min="1950" max="${yr + 6}"`)}
        ${num("gpa", "Grade (GPA / CGPA / %)", `step="0.01" min="0"`)}${num("gpaScale", "Grading scale (4, 5, 10, 100)", `step="0.01" min="1"`)}</div></fieldset>
      <fieldset><legend>Experience</legend><div class="form">
        ${num("researchMonths", "Research experience (months)", `min="0" max="600"`)}${num("workMonths", "Work experience (months)", `min="0" max="600"`)}
        ${num("publications", "Publications", `min="0" max="500"`)}${num("gre", "GRE total (optional)", `min="260" max="340"`)}</div></fieldset>
      <fieldset><legend>English</legend><div class="form">
        ${sel("englishTest", "English test", [["", "None / unknown"], ["IELTS", "IELTS"], ["TOEFL", "TOEFL iBT"], ["PTE", "PTE Academic"], ["Duolingo", "Duolingo"]])}
        ${num("englishScore", "Overall score", `step="0.5" min="0" max="160"`)}
        <label>Test date<input name="englishDate" type="date" value="${h(p.englishDate ?? "")}" max="${today}"></label></div></fieldset>
      <fieldset><legend>What you are looking for</legend><div class="form">
        ${sel("target", "Degree level", [["masters", "Master's / MS"], ["doctoral", "PhD"]])}
        ${sel("intake", "Intake", [["", "Any"], ["2027", "2027"]])}
        ${sel("fundingNeed", "Funding", [["", "Any funding"], ["full", "Fully funded or salaried only"]])}</div>
        <fieldset class="pick"><legend>Subjects</legend><div class="chips">${S.subjects.map(s => `<label class="chip"><input type="checkbox" name="subjects" value="${h(s.slug)}"${p.subjects.includes(s.slug) ? " checked" : ""}>${h(s.name)}</label>`).join("")}</div></fieldset>
        <fieldset class="pick"><legend>Preferred countries <span class="muted small">(none ticked = anywhere)</span></legend>
          <input type="search" id="cfilter" placeholder="Filter countries…" aria-label="Filter countries">
          <div class="chips scroll">${ccs.map(([c, n]) => `<label class="chip"><input type="checkbox" name="countries" value="${h(c)}"${p.countries.includes(c) ? " checked" : ""}>${h(n)}</label>`).join("")}</div></fieldset>
      </fieldset>
      <p id="valid" class="small" role="alert"></p>
    </form>
    <div id="result"></div>`;
  const prof = main.querySelector("#prof"), msg = main.querySelector("#msg");
  const fill = parsed => {
    for (const [k, v] of Object.entries(parsed)) {
      if (v === null || v === undefined || !prof.elements[k]) continue;
      if (Array.isArray(v)) prof.querySelectorAll(`[name="${k}"]`).forEach(c => c.checked = v.includes(c.value)); else prof.elements[k].value = v;
    }
  };
  const read = async () => {
    const file = main.querySelector("#file").files[0];
    let text = main.querySelector("#text").value;
    try {
      if (file && /\.docx?$/i.test(file.name)) { msg.textContent = "Word files can't be read here: save the CV as PDF, or paste its text."; return; }
      if (file) { msg.textContent = "Reading file…"; text = file.type === "application/pdf" || /\.pdf$/i.test(file.name) ? await pdfText(file) : await file.text(); }
      if (!text.trim()) { msg.textContent = "Choose a file or paste text first."; return; }
      const parsed = parseCV(text, S.subjects);
      // "Bangladeshi" → Bangladesh, "Nigerian" → Nigeria (not Niger): the country sharing the longest start with the word.
      const nat = (parsed.nationality || "").toLowerCase(), common = n => { let i = 0; while (i < n.length && n[i] === nat[i]) i++; return i; };
      const best = nat.length >= 4 ? ccs.map(([c, n]) => [c, common(n.toLowerCase())]).filter(x => x[1] >= 4).sort((a, b) => b[1] - a[1])[0] : null;
      parsed.iso2 = best?.[0] ?? null;
      const guessed = parsed.gpaScaleGuessed;
      for (const k of ["researchMonths", "workMonths", "publications"]) if (!parsed[k]) parsed[k] = null;  // "none found" is not "none"
      for (const k of ["nationality", "gpaScaleGuessed"]) delete parsed[k];
      fill(parsed);
      msg.textContent = (text.trim().length < 200 ? "Very little text found (a scanned PDF?). " : "Done. ")
        + (guessed ? `Grading scale guessed as ${parsed.gpaScale}: correct it if wrong. ` : "") + "Check every field: automatic reading makes mistakes.";
      update();
    } catch (e) { msg.textContent = "Could not read this file: " + e.message; }
  };
  main.querySelector("#read").onclick = read;
  main.querySelector("#file").onchange = read;
  main.querySelector("#wipe").onclick = () => { localStorage.removeItem("ggo.profile"); S.profile = null; toast("Profile deleted from this browser."); profileView(); };
  main.querySelector("#cfilter").oninput = e => {
    const q = e.target.value.toLowerCase();
    prof.querySelectorAll('[name="countries"]').forEach(c => c.parentElement.hidden = !c.parentElement.textContent.toLowerCase().includes(q));
  };
  const update = () => {
    const fd = new FormData(prof), n = k => fd.get(k) === "" || fd.get(k) == null ? null : +fd.get(k), t = k => (fd.get(k) || "").trim() || null;
    const np = { target: fd.get("target"), iso2: t("iso2"), residence: t("residence"), birthYear: n("birthYear"),
      highestDegree: t("highestDegree"), degreeTitle: t("degreeTitle"), degreeSubject: t("degreeSubject"), institution: t("institution"), gradYear: n("gradYear"),
      gpa: n("gpa"), gpaScale: n("gpaScale"), englishTest: t("englishTest"), englishScore: n("englishScore"), englishDate: t("englishDate"),
      gre: n("gre"), publications: n("publications"), researchMonths: n("researchMonths"), workMonths: n("workMonths"),  // blank = unknown, 0 = none
      intake: t("intake"), fundingNeed: t("fundingNeed"), countries: fd.getAll("countries"), subjects: fd.getAll("subjects") };
    const bad = [...prof.querySelectorAll("input")].filter(i => !i.checkValidity()).map(i => i.closest("label")?.firstChild?.textContent?.trim());
    if (np.gpa != null && np.gpaScale != null && np.gpa > np.gpaScale) bad.push("Grade is higher than the grading scale");
    prof.querySelector("#valid").textContent = bad.length ? "Please check: " + bad.join(", ") + ". Other fields were saved." : "";
    for (const i of prof.querySelectorAll("input")) if (!i.checkValidity()) np[i.name] = null;  // never keep out-of-range values
    np.v = 2; S.profile = np; store.set("profile", np);  // saved even if the user already left the page
    renderProfileResults(np, unis);
  };
  prof.oninput = debounce(e => e?.target?.id !== "cfilter" && update(), 250);
  if (S.profile) renderProfileResults(S.profile, unis);
}

let matchRun = 0;
async function renderProfileResults(p, unis) {
  const run = ++matchRun, my = nav;  // ignore results of older, slower calls and of pages already left
  const items = await allItems();
  if (run !== matchRun || stale(my)) return;
  const M = matcher(p), all = items.filter(M.ok).sort((x, y) => M.rel(y) - M.rel(x) || byUrgency(x, y));
  const perUni = {};
  all.forEach(o => o.lead && (perUni[o.lead.uni] = (perUni[o.lead.uni] || 0) + 1));
  const a = assess(p, p.target), inCountries = u => !p.countries.length || p.countries.includes(u.country);
  const uniList = band => {
    const [lo, hi] = band.rank;
    const list = unis.filter(u => u.research_rank >= lo && u.research_rank <= hi && inCountries(u))
      .sort((x, y) => (perUni[y.id] || 0) - (perUni[x.id] || 0) || x.research_rank - y.research_rank).slice(0, 10);
    return list.length ? `<ul class="list">${list.map(u => `<li>${ext(u.homepage, u.name)} ${perUni[u.id] ? badge(`${perUni[u.id]} matching pages`, "b-ok") : ""}
      <div class="small muted">${h(cname(u.country))} · research rank ${h(u.research_rank)} · ${rankLinks(u)}</div></li>`).join("")}</ul>`
      : `<p class="muted small">No universities in this range for your chosen countries.</p>`;
  };
  const recs = S.records.filter(o => o.degrees.includes(p.target) && o.status !== "closed");
  const count = (o, k) => checkRequirements(o.rec, p).filter(c => c.outcome === k).length;
  const ageMonths = p.englishDate ? Math.floor(-daysTo(p.englishDate) / 30.4) : null;
  const box = main.querySelector("#result");
  if (!box) return;
  box.innerHTML = `
    <h2>Eligibility against checked records</h2>
    <p class="small muted">Each published requirement is compared with your profile. Open a record to see every requirement, the evidence and what was used from your profile.</p>
    ${recs.length ? `<div class="table-wrap"><table><thead><tr><th>Opportunity</th><th>${OUTCOME.meets}</th><th>${OUTCOME.fails}</th><th>${OUTCOME.missing}</th><th>${OUTCOME.manual}</th></tr></thead><tbody>
      ${recs.map(o => `<tr><td><a href="${detailHref(o)}">${h(o.title)}</a><div class="small muted">${h(o.org)} · ${h(o.deadline)}</div></td>
        ${["meets", "fails", "missing", "manual"].map(k => `<td>${count(o, k) ? outcomeBadge(k).replace(/>[^<]*</, `>${OUT_CLS[k][0]} ${count(o, k)}<`) : `<span class="muted">0</span>`}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">No checked records for this degree level yet.</div>`}
    ${p.englishTest && ageMonths != null ? `<p class="small">Your ${h(p.englishTest)} result is about ${h(ageMonths)} months old. Institutions set their own limit on how old a result may be: check each programme.</p>` : ""}
    <h2>My matches</h2>
    <p class="small muted">Rules used: degree level ${h(DEGREE[p.target])}; ${p.subjects.length ? "your subjects" : "any subject"}; ${p.countries.length ? "your countries" : "any country"};
      not closed; not excluded for your nationality${p.intake ? `; intake ${h(p.intake)}` : ""}${p.fundingNeed === "full" ? "; fully funded or salaried (records only)" : ""}. Found pages that are titled for a different degree level are left out.</p>
    ${all.slice(0, 8).map(o => card(o, `<p class="small">Matched on: ${h(whyMatched(o, p))}.</p>`)).join("") || `<div class="empty">No matches yet. Try fewer subject or country filters.</div>`}
    ${all.length > 8 ? `<p><a href="#/explore" id="allm">See all ${all.length.toLocaleString("en")} matches →</a></p>` : ""}
    <h2>Rule-of-thumb ranking range</h2>
    <div class="card"><div class="band">Target: QS / US News ~${h(a.band.label)}</div>
      <p>Reach: ~${h(a.reach.label)} · Safer: ~${h(a.safe.label)} <span class="muted small">(${h(a.points)} of 100 rule-of-thumb points; not a chance of admission)</span></p>
      <div class="grid2"><div><b>How it was worked out</b><ul>${a.reasons.map(r => `<li>${h(r)}</li>`).join("") || "<li>No scored factors yet</li>"}</ul></div>
      <div>${a.unknowns.length ? `<b>Unknown (fill these in)</b><ul>${a.unknowns.map(r => `<li>${h(r)}</li>`).join("")}</ul>` : ""}
      ${a.gaps.length ? `<b>Things to strengthen</b><ul>${a.gaps.map(r => `<li>${h(r)}</li>`).join("")}</ul>` : ""}</div></div>
      <p class="small muted">Rankings are a weak signal for fit: department strength, supervisor match and funding usually matter more. Universities below are ordered by
      the open research rank (OpenAlex), which only approximates QS / US News positions: confirm with the QS and US News links.</p></div>
    <div class="grid3"><div><h3>Reach (~${h(a.reach.label)})</h3>${uniList(a.reach)}</div>
      <div><h3>Target (~${h(a.band.label)})</h3>${uniList(a.band)}</div><div><h3>Safer (~${h(a.safe.label)})</h3>${uniList(a.safe)}</div></div>`;
  box.querySelector("#allm")?.addEventListener("click", () => { S.filters.explore = { mode: "matches" }; });
}

// ------------------------------------------------------------ calendar

function calendar() {
  const f = { view: "list", month: "", country: "", degree: "", status: "", ...(S.filters.calendar || {}) };
  const ev = [
    ...S.records.flatMap(o => (o.rec.deadlines || []).filter(d => d.value).map(d => ({ date: d.value, o, kind: label(d.deadline_type),
      est: d.status !== "confirmed", tz: d.timezone, tracked: S.saved[o.key]?.status }))),
    ...Object.values(S.saved).filter(s => s.date).map(s => ({ date: s.date, own: s, kind: s.next || "Your date", tracked: s.status })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const undated = [...S.records.filter(o => o.status !== "closed" && !o.rec.deadlines?.some(d => d.value)),
    ...Object.values(S.saved).filter(s => !s.date && s.key.startsWith("l:"))];
  const months = [...new Set(ev.map(e => e.date.slice(0, 7)))];
  const sel = (name, lbl, pairs) => `<label>${lbl}<select name="${name}">${options(pairs, f[name])}</select></label>`;
  main.innerHTML = `<h1>Application Calendar</h1>
    <p class="small muted">Dates come from checked records (with source) and from dates you set in My Applications. Estimated dates are marked and never get a countdown.
      There are no reminders or notifications: check back here.</p>
    <div class="tabs" role="tablist">${[["list", "List"], ["month", "Month"]].map(([v, t]) => `<button type="button" role="tab" data-view="${v}" aria-selected="${f.view === v}">${t}</button>`).join("")}</div>
    <form class="filters" id="f">
      ${sel("month", "Month", [["", "All months"], ...months.map(m => [m, new Date(m + "-01T00:00").toLocaleString("en", { month: "long", year: "numeric" })])])}
      ${sel("country", "Country", [["", "All countries"], ...countryPairs(ev.map(e => e.o?.country || e.own?.country))])}
      ${sel("degree", "Degree level", [["", "Any level"], ["masters", "Master's / MS"], ["doctoral", "PhD"]])}
      ${sel("status", "Application status", [["", "Any"], ["untracked", "Not in My Applications"], ...STATUSES.map(s => [s, s])])}
    </form><div id="cal"></div>
    <h2>Deadline not confirmed</h2><p class="small muted">Saved found pages and open records without a published date. No countdown is shown for these.</p>
    ${undated.length ? `<ul class="list">${undated.map(x => `<li><a href="#/o/${encodeURIComponent(x.key)}">${h(x.title)}</a> <span class="small muted">${h(x.org)} · ${h(cname(x.country))}</span></li>`).join("")}</ul>`
      : `<div class="empty">None.</div>`}`;
  const form = main.querySelector("#f");
  const item = e => e.o
    ? `<a href="${detailHref(e.o)}">${h(e.o.title)}</a> <span class="small">${h(e.kind)}</span> ${e.est ? badge("estimated", "b-warn") : e.date >= today ? countdown({ days: daysTo(e.date) }) : badge("passed", "b-muted")}
      <div class="small muted">${h(e.o.org)} · ${h(cname(e.o.country))}${e.tz ? ` · ${h(e.tz)}` : ""} · ${ext(e.o.source, "source")} · checked ${h(e.o.checked)}${e.tracked ? ` · ${h(e.tracked)}` : ""}</div>`
    : `<a href="#/applications">${h(e.own.title)}</a> <span class="small">${h(e.kind)}</span> ${badge("your date", "b-info")}<div class="small muted">${h(e.own.status)}</div>`;
  const render = () => {
    Object.assign(f, Object.fromEntries(new FormData(form))); S.filters.calendar = { ...f };
    const list = ev.filter(e => (!f.month || e.date.startsWith(f.month)) && (!f.country || (e.o?.country || e.own?.country) === f.country)
      && (!f.degree || (e.o?.degrees || e.own?.degrees || []).includes(f.degree))
      && (!f.status || (f.status === "untracked" ? !e.tracked : e.tracked === f.status)));
    const box = main.querySelector("#cal");
    if (f.view === "list") {
      box.innerHTML = list.length ? `<ul class="list cal-list">${list.map(e => `<li><span class="date">${h(e.date)}</span> ${item(e)}</li>`).join("")}</ul>` : `<div class="empty">No dates for these filters.</div>`;
      return;
    }
    const m = f.month || months.find(x => x >= today.slice(0, 7)) || today.slice(0, 7);
    const first = new Date(m + "-01T00:00"), lead = (first.getDay() + 6) % 7, n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const byDay = {};
    list.filter(e => e.date.startsWith(m)).forEach(e => (byDay[+e.date.slice(8)] ??= []).push(e));
    box.innerHTML = `<h2>${h(first.toLocaleString("en", { month: "long", year: "numeric" }))}</h2>
      <div class="month" role="grid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => `<div class="dow" role="columnheader">${d}</div>`).join("")}
      ${"<div></div>".repeat(lead)}${Array.from({ length: n }, (_, i) => i + 1).map(d => `<div class="cell${`${m}-${String(d).padStart(2, "0")}` === today ? " today" : ""}" role="gridcell">
        <span class="dnum">${d}</span>${(byDay[d] || []).map(e => `<div class="ev${e.est ? " est" : ""}">${e.o ? `<a href="${detailHref(e.o)}">${h(e.o.title)}</a>` : `<a href="#/applications">${h(e.own.title)}</a>`}${e.est ? " (est.)" : ""}</div>`).join("")}</div>`).join("")}</div>
      ${f.month ? "" : `<p class="small muted">Showing the next month with dates. Pick a month above to change it.</p>`}`;
  };
  form.oninput = render;
  main.querySelectorAll("[data-view]").forEach(b => b.onclick = () => { f.view = b.dataset.view; S.filters.calendar = { ...f };
    main.querySelectorAll("[data-view]").forEach(x => x.setAttribute("aria-selected", x === b)); render(); });
  render();
}

// ------------------------------------------------------------ my applications

function applications() {
  const list = Object.values(S.saved);
  const f = S.filters.applications || { status: "" };
  const counts = STATUSES.map(s => [s, list.filter(x => x.status === s).length]).filter(([, n]) => n);
  main.innerHTML = `<h1>My Applications</h1>
    <div class="notice small">Saved only in <b>this browser</b> (local storage). Nothing is uploaded or synchronised. Download a backup to keep it or move it to another device.</div>
    <div class="bar"><span>${counts.map(([s, n]) => `${h(s)}: <b>${n}</b>`).join(" · ") || "Nothing saved yet."}</span>
      <span><label class="inline">Show <select id="fs">${options([["", "All statuses"], ...STATUSES.map(s => [s, s])], f.status)}</select></label>
      <button type="button" class="ghost" id="csv">Export CSV</button> <button type="button" class="ghost" id="bak">Download backup</button>
      <label class="btn ghost">Restore backup<input type="file" id="imp" accept="application/json,.json" hidden></label></span></div>
    <div id="apps"></div>`;
  const render = () => {
    const rows = list.filter(s => !f.status || s.status === f.status);
    main.querySelector("#apps").innerHTML = rows.length ? `<div class="table-wrap"><table class="apps"><thead><tr><th>Opportunity</th><th>Deadline</th><th>Status</th><th>Next step and date</th><th>Private notes</th><th></th></tr></thead><tbody>
      ${rows.map(s => `<tr data-key="${h(s.key)}"><td><a href="#/o/${encodeURIComponent(s.key)}">${h(s.title)}</a><div class="small muted">${h(s.org)} · ${h(cname(s.country))} · ${ext(s.url, "official page ↗")}</div></td>
        <td>${h(s.deadline)}</td>
        <td><select class="st" aria-label="Status">${options(STATUSES.map(t => [t, t]), s.status)}</select></td>
        <td><input class="nx" aria-label="Next step" placeholder="e.g. Email supervisor" value="${h(s.next || "")}" maxlength="120"><input class="dt" type="date" aria-label="Date" value="${h(s.date || "")}"></td>
        <td><textarea class="nt" rows="2" aria-label="Notes" maxlength="4000">${h(s.notes)}</textarea></td>
        <td><button type="button" class="ghost rm">Remove</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty">${list.length ? "No applications with this status." : "Nothing saved yet. Use ☆ Save on any opportunity, then track it here."}</div>`;
    main.querySelectorAll("tr[data-key]").forEach(tr => {
      const s = S.saved[tr.dataset.key], persist = () => store.set("saved", S.saved);
      tr.querySelector(".st").onchange = e => { s.status = e.target.value; persist(); };
      tr.querySelector(".nx").oninput = e => { s.next = e.target.value; persist(); };
      tr.querySelector(".dt").onchange = e => { s.date = e.target.value; persist(); };
      tr.querySelector(".nt").oninput = e => { s.notes = e.target.value; persist(); };
      tr.querySelector(".rm").onclick = () => { if (confirm(`Remove “${s.title}” and its notes?`)) { delete S.saved[s.key]; persist(); applications(); } };
    });
  };
  main.querySelector("#fs").onchange = e => { f.status = e.target.value; S.filters.applications = f; render(); };
  main.querySelector("#csv").onclick = () => csvDownload("ggo-applications.csv",
    [["Title", "Institution / provider", "Country", "Deadline", "Status", "Next step", "Date", "Notes", "Saved on", "URL"],
     ...list.map(s => [s.title, s.org, cname(s.country), s.deadline, s.status, s.next, s.date, s.notes, s.savedAt, s.url])]);
  main.querySelector("#bak").onclick = () => download(`ggo-backup-${today}.json`, JSON.stringify({ app: "ggo", version: 1, saved: S.saved, profile: S.profile }, null, 1), "application/json");
  main.querySelector("#imp").onchange = async e => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (data.app !== "ggo" || typeof data.saved !== "object") throw new Error("not a GGO backup file");
      const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
      let added = 0;
      for (const [k, s] of Object.entries(data.saved)) {
        if (!/^[rl]:[\w-]{1,120}$/.test(k) || typeof s !== "object") continue;
        S.saved[k] = { key: k, title: str(s.title, 300), url: /^https?:\/\//.test(s.url) ? str(s.url, 2000) : "", org: str(s.org, 300), country: str(s.country, 2),
          type: str(s.type, 40), degrees: Array.isArray(s.degrees) ? s.degrees.filter(d => typeof d === "string").slice(0, 3) : [], deadline: str(s.deadline, 60),
          status: STATUSES.includes(OLD_STATUS[s.status] || s.status) ? OLD_STATUS[s.status] || s.status : "Interested", notes: str(s.notes, 4000),
          next: str(s.next, 120), date: /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : "", savedAt: str(s.savedAt, 10) };
        added++;
      }
      store.set("saved", S.saved);
      const prof = cleanProfile(data.profile);
      if (prof) { S.profile = prof; store.set("profile", prof); }
      toast(`Restored ${added} application${added === 1 ? "" : "s"}${prof ? " and your profile" : ""}.`);
      applications();
    } catch (err) { toast("Could not restore: " + err.message); }
  };
  render();
}

// Restore only known profile fields with the right types (the backup file is untrusted input).
function cleanProfile(x) {
  if (!x || typeof x !== "object") return null;
  const num = v => typeof v === "number" && isFinite(v) && v >= 0 && v < 1e4 ? v : null;
  const str = (v, re) => typeof v === "string" && re.test(v) ? v : null;
  const text = v => typeof v === "string" ? v.slice(0, 120) : null;
  return {
    v: 2, target: ["masters", "doctoral"].includes(x.target) ? x.target : "masters", iso2: str(x.iso2, /^[A-Z]{2}$/), residence: str(x.residence, /^[A-Z]{2}$/),
    birthYear: num(x.birthYear), highestDegree: ["bachelors", "masters", "doctoral"].includes(x.highestDegree) ? x.highestDegree : null,
    degreeTitle: text(x.degreeTitle), degreeSubject: text(x.degreeSubject), institution: text(x.institution), gradYear: num(x.gradYear),
    gpa: num(x.gpa), gpaScale: num(x.gpaScale), englishTest: ["IELTS", "TOEFL", "PTE", "Duolingo"].includes(x.englishTest) ? x.englishTest : null,
    englishScore: num(x.englishScore), englishDate: str(x.englishDate, /^\d{4}-\d{2}-\d{2}$/), gre: num(x.gre), publications: num(x.publications),
    researchMonths: num(x.researchMonths), workMonths: num(x.workMonths), intake: str(x.intake, /^\d{4}$/), fundingNeed: x.fundingNeed === "full" ? "full" : null,
    countries: Array.isArray(x.countries) ? x.countries.filter(c => /^[A-Z]{2}$/.test(c)) : [],
    subjects: Array.isArray(x.subjects) ? x.subjects.filter(c => S.subjectName[c]) : [],
  };
}

// ------------------------------------------------------------ preparation centre

function prepare() {
  const p = S.profile || {};
  const ageMonths = p.englishDate ? Math.floor(-daysTo(p.englishDate) / 30.4) : null;
  main.innerHTML = `<h1>Preparation Centre</h1>
    <p class="muted small">General guidance and templates. They are starting points, not guarantees, and never replace an institution's own instructions.</p>
    <nav class="toc" aria-label="On this page">${PREP.map(([t], i) => `<a href="#prep-${i}">${h(t)}</a>`).join("")}<a href="#prep-templates">Templates</a><a href="#prep-countries">Country guides</a></nav>
    ${PREP.map(([title, items], i) => `<section id="prep-${i}"><h2>${h(title)}</h2>
      ${items.map(([t, html]) => `<details class="card"><summary><b>${h(t)}</b></summary>${html}</details>`).join("")}
      ${i === 1 ? `<div class="card small"><b>Your test</b>: ${p.englishTest ? `${h(p.englishTest)} ${h(p.englishScore ?? "")}${ageMonths != null ? `, taken about ${h(ageMonths)} months ago` : " (add the test date in your profile)"}` : `none recorded. <a href="#/profile">Add it to your profile</a>.`}
        <br>Official test sites: ${TEST_LINKS.map(l => ext(l.href, l.name)).join(" · ")}</div>` : ""}</section>`).join("")}
    <section id="prep-templates"><h2>Templates</h2><p class="small muted">Edit in place, then copy or download. Edits are not saved.</p>
      ${TEMPLATES.map(([t, body], i) => `<details class="card"><summary><b>${h(t)}</b></summary>
        <textarea rows="14" id="tpl${i}" aria-label="${h(t)}">${h(body)}</textarea>
        <p><button type="button" data-copy="${i}">Copy</button> <button type="button" class="ghost" data-dl="${i}">Download .txt</button></p></details>`).join("")}</section>
    <section id="prep-countries"><h2>Country guides</h2>
      <p class="small muted">Official portals only. Fees, application periods, work rules and visa conditions change: read them on these pages. Links were opened by an
      automated check on ${h(LINKS_CHECKED)}; "not auto-checked" means the site blocks automated checks.</p>
      <div class="table-wrap"><table><thead><tr><th>Country</th><th>Study portal</th><th>Scholarships and funding</th><th>Visa / immigration</th></tr></thead><tbody>
      ${COUNTRY_GUIDES.map(g => `<tr><td><b>${h(cname(g.cc))}</b></td><td>${linkCell(g.study)}</td><td>${g.funding.map(linkCell).join("<br>") || `<span class="muted">See study portal</span>`}</td><td>${linkCell(g.visa)}</td></tr>`).join("")}
      <tr><td><b>Europe-wide</b></td><td colspan="3">${EU_LINKS.map(linkCell).join("<br>")}</td></tr>
      </tbody></table></div></section>`;
  main.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(main.querySelector("#tpl" + b.dataset.copy).value); toast("Copied."); } catch { toast("Copy failed: select the text and copy it manually."); }
  });
  main.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => download(`${TEMPLATES[b.dataset.dl][0].replace(/\W+/g, "-")}.txt`, main.querySelector("#tpl" + b.dataset.dl).value, "text/plain"));
  main.querySelector(".toc").onclick = e => { const a = e.target.closest("a"); if (a) { e.preventDefault(); main.querySelector(a.getAttribute("href"))?.scrollIntoView(); } };
}

// ------------------------------------------------------------ sources & verification

function sources() {
  const s = S.stats, cs = s.crawl_status || {};
  const pct = s.domains_crawlable ? Math.round(100 * (s.domains_crawled || 0) / s.domains_crawlable) : 0;
  main.innerHTML = `<h1>Sources &amp; Verification</h1>
    <h2>What the labels mean</h2>
    <table class="kv-table"><tbody>
      ${Object.values(VER).slice(0, 4).map(([t, c, tip]) => `<tr><th scope="row">${badge(t, c)}</th><td>${h(tip)}</td></tr>`).join("")}
      <tr><th scope="row">${badge("Possibly outdated", "b-warn")}</th><td>Last checked more than 60 days ago, or every published date has passed while the status still says open.</td></tr>
      <tr><th scope="row">${badge("Deadline not confirmed", "b-muted")}</th><td>No confirmed future date. Estimated dates are labelled and never get a countdown.</td></tr>
      <tr><th scope="row">${badge("Closed", "b-bad")}</th><td>The source says applications are closed.</td></tr>
    </tbody></table>
    <h2>Coverage, honestly</h2>
    <p class="small muted">Counted from the data files${s.generated_at ? `, updated ${h(day(s.generated_at))}` : ""}.</p>
    <table class="kv-table"><tbody>
      ${row("Universities indexed", h((s.universities || 0).toLocaleString("en")) + ` in ${h(s.countries)} countries (OpenAlex)`)}
      ${row("University sites crawled", `${h((s.domains_crawled || 0).toLocaleString("en"))} of ${h((s.domains_crawlable || 0).toLocaleString("en"))} (${pct}%), last crawl ${h(day(s.last_crawl) || "never")}`)}
      ${Object.entries(cs).map(([k, v]) => row(`Crawl result: ${label(k)}`, `${h(v)} sites`)).join("")}
      ${row("Pages found (not yet checked)", h((s.leads || 0).toLocaleString("en")) + `, ${h((s.leads_2027 || 0).toLocaleString("en"))} mentioning 2027`)}
      ${row("Records read from official sources", h(s.records))}
    </tbody></table>
    <h2>How data is collected</h2>
    <ul><li><b>Found pages</b>: the crawler visits official university and scholarship-provider sites only. It reads robots.txt and skips sites that disallow it,
      waits between requests, and never logs in or solves CAPTCHAs. Pages are classified with simple rules; quoted sentences are copied word for word.</li>
    <li><b>Records</b>: a found page read in full by Claude and written into a strict schema. Every date, amount, threshold and funding claim must quote the official page;
      unknowns stay "Not stated". "Fully funded" is only allowed when the source shows full tuition and a stipend. Automated extraction can never mark a record as checked by a person.</li>
    <li><b>Duplicates</b>: each found page is identified by its URL. When a page has been turned into a record, only the record is listed, and the record keeps a link to the page it came from.</li>
    <li><b>Conflicts</b>: when two sources disagree, the record is set to "Needs manual review" with a note instead of picking one.</li>
    <li><b>Official vs third-party</b>: aggregator sites are never used as sources. Every link here goes to the university, government agency or scholarship provider.</li></ul>
    <h2>Scholarship providers watched</h2>
    <div class="table-wrap"><table><thead><tr><th>Provider</th><th>Country</th><th>Official site</th></tr></thead><tbody>
      ${S.providers.map(p => `<tr><td>${h(p.name)}</td><td>${h(cname(p.country))}</td><td>${ext(p.homepage || p.url, p.homepage || p.url)}</td></tr>`).join("")}</tbody></table></div>
    <h2>Licences</h2>
    <p>University list and research rank: ${ext("https://openalex.org", "OpenAlex")} (CC0). QS and US News rankings are proprietary, so they are linked, never copied.
      Found a mistake? Open an issue in the project's GitHub repository.</p>`;
}

// ------------------------------------------------------------ router

const ROUTES = {
  "": dashboard, explore: () => explore("explore"), programmes: () => explore("programmes"), funding: () => explore("funding"),
  research: () => explore("research"), universities, profile: profileView, calendar, applications, prepare, sources, compare,
};
const ALIAS = { opportunities: "explore", scholarships: "funding", phd: "research", cv: "profile", deadlines: "calendar", saved: "applications", about: "sources" };
let current = "";
let nav = 0;  // bumped on every navigation; views drop their output when it has moved on
const stale = my => my !== nav;
async function route() {
  nav++;
  S.scroll[current] = window.scrollY;
  const path = location.hash.replace(/^#\/?/, "");
  let [name, ...rest] = path.split("/");
  if (ALIAS[name]) { location.replace("#/" + ALIAS[name]); return; }
  current = path;
  document.querySelectorAll("#nav a").forEach(a => a.toggleAttribute("aria-current", a.getAttribute("href") === "#/" + name));
  document.getElementById("nav").classList.remove("open");
  document.querySelector(".menu-btn").setAttribute("aria-expanded", "false");
  try {
    await (name === "o" ? detail(decodeURIComponent(rest.join("/"))) : (ROUTES[name] || dashboard)());
  } catch (e) {
    main.innerHTML = `<div class="empty">Something went wrong loading this page: ${h(e.message)}. <a href="#/">Back to the dashboard</a></div>`;
  }
  if (path !== current) return;  // a newer navigation started meanwhile
  main.focus({ preventScroll: true });
  window.scrollTo(0, S.scroll[path] || 0);
}
window.addEventListener("hashchange", route);
document.querySelector(".menu-btn").onclick = e => {
  const open = document.getElementById("nav").classList.toggle("open");
  e.target.setAttribute("aria-expanded", open);
};
updateCompareBar();
boot().catch(e => { main.innerHTML = `<div class="empty">Could not load data: ${h(e.message)}. Check your connection and reload.</div>`; });
