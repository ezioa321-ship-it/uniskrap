import { parseCV, assess, eligibility } from "./cv.js";

const main = document.getElementById("main");
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const cname = cc => { try { return /^[A-Z]{2}$/.test(cc) ? regions.of(cc) : cc || ""; } catch { return cc; } };
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ESC[c]);           // all scraped text goes through h()
const url = u => h(/^https?:\/\//i.test(u || "") ? u : "#");             // only http(s) links
const day = s => (s || "").slice(0, 10);
const daysTo = d => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
const today = new Date().toISOString().slice(0, 10);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("ggo." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("ggo." + k, JSON.stringify(v)),
};
const S = { saved: store.get("saved", {}), profile: store.get("profile", null) };

async function json(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
async function boot() {
  [S.stats, S.subjects, S.records] = await Promise.all(
    ["data/stats.json", "data/subjects.json", "data/records.json"].map(p => json(p).catch(() => null)));
  S.stats ??= {}; S.subjects ??= []; S.records ??= [];
  S.subjectName = Object.fromEntries(S.subjects.map(s => [s.slug, s.name]));
  route();
}
// shortcut: loads every country's lead file at once; switch to per-country loading when data/leads passes ~20 MB.
async function loadLeads() {
  S.leads ??= (await Promise.all(Object.keys(S.stats.leads_by_country || {})
    .map(cc => json(`data/leads/${cc}.json`).catch(() => [])))).flat();
  return S.leads;
}
async function loadUnis() { S.unis ??= await json("data/universities.json").catch(() => []); return S.unis; }

// ------------------------------------------------------------ opportunity model

const VER = {
  officially_verified: ["Officially verified", "b-ok"], partially_verified: ["Partially verified", "b-info"],
  needs_review: ["Needs review", "b-warn"], unverified_discovery: ["Unverified lead", "b-muted"],
  expired_closed: ["Closed", "b-bad"], withdrawn: ["Withdrawn", "b-bad"],
};
const TYPE = { admission: "Admission", scholarship: "Scholarship", research_position: "Funded research position" };
const label = s => String(s || "").replaceAll("_", " ");
const badge = (text, cls) => `<span class="badge ${cls}">${h(text)}</span>`;

function fromRecord({ meta, record: r }) {
  const dl = (r.deadlines || []).filter(d => d.value).sort((a, b) => a.value.localeCompare(b.value));
  const next = dl.find(d => d.value >= today) || dl.at(-1);
  const cc = r.country || r.host_country || "";
  return {
    key: "r:" + meta.id, src: "record", type: r.record_type, meta, rec: r,
    title: r.programme_title || r.name || r.title, org: r.institution || r.provider_name || "",
    country: cc, degrees: r.degree_level ? [r.degree_level] : r.degree_levels || [], subjects: r.subjects || [],
    intake: [r.intake_term, r.intake_year].filter(Boolean).join(" "), status: r.application_status?.status,
    deadline: next ? next.value + (next.status === "estimated" ? " (estimated)" : "") : "Not announced",
    funding: r.funding ? label(r.funding.funding_type) : "", verification: meta.verification_status,
    checked: meta.last_checked, url: r.official_source_url, is2027: r.intake_year === 2027,
    days: next && next.value >= today ? daysTo(next.value) : null, fully: r.funding?.funding_type === "fully_funded",
  };
}
function fromLead(l) {
  return {
    key: "l:" + l.id, src: "lead", type: l.kind, lead: l, title: l.title, org: l.uni_name, country: l.country,
    degrees: l.degrees, subjects: l.subjects, intake: l.intake_2027 ? "2027 mentioned" : "", status: "",
    deadline: "Not extracted", funding: "", verification: "unverified_discovery", checked: day(l.last_checked),
    url: l.url, is2027: l.intake_2027,
  };
}

function evidence(ev) {
  return ev ? `<blockquote>“${h(ev.excerpt)}” <a href="${url(ev.source_url)}" target="_blank" rel="noopener">source</a></blockquote>` : "";
}
function recordDetail(o) {
  const r = o.rec, me = S.profile?.iso2;
  const elig = r.record_type === "scholarship" ? eligibility(r, me) : null;
  const money = m => m && m.amount != null ? `${m.amount} ${m.currency}${m.period ? " " + label(m.period) : ""}` : "Not specified";
  return `<dl class="kv">
    ${r.department ? `<dt>Department</dt><dd>${h(r.department)}</dd>` : ""}
    <dt>Application status</dt><dd>${h(label(r.application_status?.status))}${evidence(r.application_status?.evidence)}</dd>
    ${r.application_fee ? `<dt>Application fee</dt><dd>${h(money(r.application_fee))}${evidence(r.application_fee.evidence)}</dd>` : ""}
    ${r.funding ? `<dt>Funding</dt><dd>${h(label(r.funding.funding_type))} · ${h(label(r.funding.certainty))}${r.funding.summary ? " — " + h(r.funding.summary) : ""}${evidence(r.funding.evidence)}</dd>` : ""}
    <dt>International applicants</dt><dd>${h(r.international_eligible)}</dd>
    ${elig ? `<dt>Eligibility (${h(cname(me) || "your nationality")})</dt><dd>${badge(elig.text, { yes: "b-ok", no: "b-bad", maybe: "b-warn" }[elig.status] || "b-muted")}</dd>` : ""}
    ${r.admission_required_first ? `<dt>Admission needed first</dt><dd>${h(r.admission_required_first)}</dd>` : ""}
  </dl>
  ${(r.deadlines || []).length ? `<h4>Deadlines</h4>` + r.deadlines.map(d => `<div><b>${h(label(d.deadline_type))}</b>: ${h(d.value || label(d.status))}${d.status === "estimated" ? " (estimated: " + h(d.reasoning) + ")" : ""}${d.timezone ? " · " + h(d.timezone) : ""}${d.applies_to ? " · " + h(d.applies_to) : ""}${evidence(d.evidence)}</div>`).join("") : ""}
  ${(r.benefits || []).length ? `<h4>What is covered</h4>` + r.benefits.map(b => `<div><b>${h(label(b.benefit_type))}</b>${b.coverage ? " (" + h(label(b.coverage)) + ")" : ""}: ${h(money(b.money))}${b.details ? " — " + h(b.details) : ""}${evidence(b.evidence)}</div>`).join("") : ""}
  ${(r.requirements || []).length ? `<h4>Requirements & documents</h4>` + r.requirements.map(q => `<div><b>${h(q.name)}</b> · ${h(label(q.level))}${q.min_value ? " · minimum " + h(q.min_value) : ""}${q.details ? " — " + h(q.details) : ""}${evidence(q.evidence)}</div>`).join("") : ""}
  ${o.meta.reviewer_notes ? `<p class="small muted">Reviewer note: ${h(o.meta.reviewer_notes)}</p>` : ""}
  <p class="small muted">Extracted by ${h(o.meta.extracted_by)} on ${h(o.meta.extracted_at)}${o.meta.reviewed_by ? ", reviewed by " + h(o.meta.reviewed_by) : ""}.</p>`;
}
function leadDetail(o) {
  const l = o.lead;
  return `<p class="small">Found automatically on the institution's website. Nothing here is verified: open the page and check.</p>
    ${l.snippets.map(s => `<blockquote>“${h(s)}”</blockquote>`).join("") || `<p class="muted small">No dated sentences found on the page.</p>`}
    <p class="small muted">First seen ${h(day(l.first_seen))} · last checked ${h(day(l.last_checked))} · page last changed ${h(day(l.last_changed))}</p>`;
}
const STATUS = { open: ["Open now", "b-ok"], rolling: ["Rolling", "b-ok"], upcoming: ["Upcoming", "b-info"], closed: ["Closed", "b-bad"] };
const countdown = o => o.days == null ? "" : badge(o.days === 0 ? "Closes today" : `${o.days} days left`,
  o.days <= 14 ? "b-bad" : o.days <= 45 ? "b-warn" : "b-ok");
// Records first; among them the soonest open deadline, then by title.
const byUrgency = (a, b) => (a.src === b.src ? 0 : a.src === "record" ? -1 : 1) || ((a.days ?? 1e9) - (b.days ?? 1e9))
  || (a.status === "closed") - (b.status === "closed") || (b.is2027 - a.is2027) || a.title.localeCompare(b.title);
function card(o) {
  const [vt, vc] = VER[o.verification] || [o.verification, "b-muted"];
  const saved = !!S.saved[o.key];
  return `<article class="card t-${h(o.type)}">
    <h3><a href="${url(o.url)}" target="_blank" rel="noopener">${h(o.title)}</a></h3>
    <div class="meta">
      ${badge(TYPE[o.type] || o.type, "b-info")} ${STATUS[o.status] ? badge(...STATUS[o.status]) : ""} ${countdown(o)} ${badge(vt, vc)}
      <span>${h(o.org)}</span><span>${h(cname(o.country))}</span>
      ${o.degrees?.length ? `<span>${h(o.degrees.map(label).join(", "))}</span>` : ""}
      ${o.intake ? `<span>Intake: ${h(o.intake)}</span>` : ""}
      <span>Deadline: ${h(o.deadline)}</span>
      ${o.funding ? `<span>Funding: ${h(o.funding)}</span>` : ""}
      <span>Checked ${h(o.checked)}</span>
    </div>
    <details><summary>Details &amp; evidence</summary>${o.src === "record" ? recordDetail(o) : leadDetail(o)}</details>
    <button class="ghost save" data-key="${h(o.key)}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
  </article>`;
}
function bindSave(items) {
  const byKey = Object.fromEntries(items.map(o => [o.key, o]));
  main.querySelectorAll("button.save").forEach(b => b.onclick = () => {
    const k = b.dataset.key, o = byKey[k];
    if (S.saved[k]) delete S.saved[k];
    else S.saved[k] = { key: k, title: o.title, url: o.url, org: o.org, country: o.country, type: o.type,
                        deadline: o.deadline, status: "Interested", notes: "", savedAt: today };
    store.set("saved", S.saved);
    b.textContent = S.saved[k] ? "★ Saved" : "☆ Save";
    b.setAttribute("aria-pressed", !!S.saved[k]);
  });
}

// ------------------------------------------------------------ CSV

function csvDownload(name, rows) {
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;  // block spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  const blob = new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click(); URL.revokeObjectURL(a.href);
}
const oppRow = o => [TYPE[o.type] || o.type, o.title, o.org, cname(o.country), (o.degrees || []).join("; "), o.intake,
  label(o.status), o.deadline, o.funding, VER[o.verification]?.[0], o.checked, o.url];
const OPP_HEAD = ["Type", "Title", "Institution / provider", "Country", "Degree", "Intake", "Status", "Deadline",
  "Funding", "Verification", "Last checked", "Official URL"];

// ------------------------------------------------------------ views

const options = (pairs, sel) => pairs.map(([v, t]) => `<option value="${h(v)}"${v === sel ? " selected" : ""}>${h(t)}</option>`).join("");
const countryOptions = (ccs, sel) => options([["", "All countries"], ...[...new Set(ccs)].filter(Boolean)
  .map(c => [c, cname(c)]).sort((a, b) => a[1].localeCompare(b[1]))], sel);

function dashboard() {
  const s = S.stats, recs = S.records.map(fromRecord);
  const tile = (n, t) => `<div class="tile"><b>${h(typeof n === "number" ? n.toLocaleString("en") : n ?? 0)}</b><span>${h(t)}</span></div>`;
  const pct = s.domains_crawlable ? Math.round(100 * (s.domains_crawled || 0) / s.domains_crawlable) : 0;
  const schol = recs.filter(o => o.type === "scholarship").sort(byUrgency);
  const QUICK = [["Open now", { open: true }], ["Closing in 60 days", { soon: true }], ["Fully funded", { funded: true }],
                 ["2027 intake", { y2027: true }], ["Eligible for me", { elig: true }]];
  main.innerHTML = `<section class="hero">
      <h1>Find your 2027 Master's or PhD, and the money to pay for it</h1>
      <p>Scholarships, admissions and funded positions from official sources, with the evidence quoted.</p>
      <form id="hs" role="search"><input name="q" type="search" placeholder="Try “food safety”, “Sweden”, “PhD scholarship”…" aria-label="Search opportunities">
        <button>Search</button></form>
      <div class="chips">${QUICK.map(([t], i) => `<button type="button" class="chip" data-i="${i}">${t}</button>`).join("")}
        <a class="chip" href="#/cv">Match my CV →</a></div>
    </section>
    <h2>Scholarship deadlines</h2>
    ${schol.length ? schol.map(card).join("") : `<div class="empty">No scholarships extracted yet.</div>`}
    <h2>Coverage so far</h2>
    <p class="muted small">Counted from the data files${s.generated_at ? `, updated ${h(day(s.generated_at))}` : ""}.</p>
    <div class="tiles">
      ${tile(s.universities, "universities indexed")}${tile(s.countries, "countries")}
      ${tile(`${(s.domains_crawled || 0).toLocaleString("en")} (${pct}%)`, "sites crawled so far")}
      ${tile(s.leads, "pages found (unverified leads)")}${tile(s.leads_2027, "leads mentioning 2027")}
      ${tile(s.records, "checked opportunity records")}
    </div>`;
  const go = filter => { (S.oppFilter ??= {})[undefined] = filter; location.hash = "#/opportunities"; };
  main.querySelector("#hs").onsubmit = e => { e.preventDefault(); go({ q: e.target.q.value }); };
  main.querySelectorAll("button.chip").forEach(b => b.onclick = () => go({ ...QUICK[b.dataset.i][1] }));
  bindSave(schol);
}

async function opportunities(preset = {}) {
  main.innerHTML = `<p class="muted">Loading opportunities…</p>`;
  const items = [...S.records.map(fromRecord), ...(await loadLeads()).map(fromLead)];
  const f = { q: "", src: "", type: preset.type || "", country: "", degree: preset.degree || "", subject: "",
              y2027: false, elig: false, open: false, soon: false, funded: false, ...(S.oppFilter?.[preset.title] || {}) };
  const title = preset.title || "All opportunities";
  main.innerHTML = `<h1>${h(title)}</h1>
    <form class="filters" id="f">
      <label>Search<input name="q" type="search" value="${h(f.q)}" placeholder="title, university, keyword"></label>
      <label>Source<select name="src">${options([["", "Records and leads"], ["record", "Extracted records only"], ["lead", "Unverified leads only"]], f.src)}</select></label>
      <label>Type<select name="type">${options([["", "Any type"], ...Object.entries(TYPE)], f.type)}</select></label>
      <label>Country<select name="country">${countryOptions(items.map(o => o.country), f.country)}</select></label>
      <label>Degree<select name="degree">${options([["", "Any degree"], ["masters", "Master's"], ["doctoral", "PhD / doctoral"]], f.degree)}</select></label>
      <label>Subject<select name="subject">${options([["", "Any subject"], ...S.subjects.map(s => [s.slug, s.name])], f.subject)}</select></label>
      <div class="chips">${[["open", "Open now"], ["soon", "Closing in 60 days"], ["funded", "Fully funded"], ["y2027", "2027 intake"]]
        .map(([k, t]) => `<label class="chip"><input type="checkbox" name="${k}"${f[k] ? " checked" : ""}>${t}</label>`).join("")}</div>
      <label class="check"><input type="checkbox" name="elig"${f.elig ? " checked" : ""}> Eligible for my nationality${S.profile?.iso2 ? ` (${h(cname(S.profile.iso2))})` : " (set in CV Match)"}</label>
    </form>
    <div class="bar"><span id="count" class="muted"></span>
      <span><button type="button" class="ghost" id="clear">Clear filters</button> <button type="button" id="csv">Export CSV</button></span></div>
    <div id="list"></div>`;
  const form = main.querySelector("#f");
  let shown = 50, rows = [];
  const render = () => {
    const fd = new FormData(form);
    Object.assign(f, Object.fromEntries(fd), Object.fromEntries(["y2027", "elig", "open", "soon", "funded"].map(k => [k, fd.has(k)])));
    (S.oppFilter ??= {})[preset.title] = { ...f };
    const q = f.q.trim().toLowerCase();
    rows = items.filter(o => (!f.src || o.src === f.src) && (!f.type || o.type === f.type) && (!f.country || o.country === f.country)
      && (!f.degree || o.degrees?.includes(f.degree)) && (!f.subject || o.subjects?.includes(f.subject)) && (!f.y2027 || o.is2027)
      && (!f.open || ["open", "rolling"].includes(o.status)) && (!f.soon || (o.days != null && o.days <= 60)) && (!f.funded || o.fully)
      && (!f.elig || (o.src === "record" && ["yes", "maybe"].includes(eligibility(o.rec, S.profile?.iso2).status)))
      && (!q || `${o.title} ${o.org} ${cname(o.country)} ${(o.subjects || []).map(x => S.subjectName[x]).join(" ")} ${o.lead?.snippets?.join(" ") || ""}`.toLowerCase().includes(q)));
    rows.sort(byUrgency);
    main.querySelector("#count").textContent = `${rows.length} result${rows.length === 1 ? "" : "s"}`;
    main.querySelector("#list").innerHTML = rows.length
      ? rows.slice(0, shown).map(card).join("") + (rows.length > shown ? `<button type="button" id="more">Show more</button>` : "")
      : `<div class="empty">No matches. Try removing a filter.</div>`;
    bindSave(rows.slice(0, shown));
    main.querySelector("#more")?.addEventListener("click", () => { shown += 50; render(); });
  };
  form.oninput = () => { shown = 50; render(); };
  form.onsubmit = e => e.preventDefault();
  main.querySelector("#clear").onclick = () => { S.oppFilter[preset.title] = {}; opportunities(preset); };
  main.querySelector("#csv").onclick = () => csvDownload("ggo-opportunities.csv", [OPP_HEAD, ...rows.map(oppRow)]);
  render();
}

const rankLinks = u => {
  const g = (site, extra = "") => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${extra}"${u.name}"`)}`;
  return `<a href="${url(g("topuniversities.com"))}" target="_blank" rel="noopener">QS</a> · <a href="${url(g("usnews.com", "best global universities "))}" target="_blank" rel="noopener">US News</a>`;
};

async function universities() {
  main.innerHTML = `<p class="muted">Loading ${h(S.stats.universities || "")} universities…</p>`;
  const unis = await loadUnis();
  main.innerHTML = `<h1>Universities</h1>
    <p class="muted small">All ${h(unis.length)} higher-education institutions in OpenAlex (open data). <b>Research rank</b> orders them by
    OpenAlex h-index, an open measure of research impact. It is <b>not</b> a QS or US News rank: use the QS / US News links to look those up.</p>
    <form class="filters" id="f">
      <label>Search<input name="q" type="search" placeholder="university or city"></label>
      <label>Country<select name="country">${countryOptions(unis.map(u => u.country), "")}</select></label>
      <label>Research rank from<input name="lo" type="number" min="1" placeholder="1"></label>
      <label>to<input name="hi" type="number" min="1" placeholder="any"></label>
    </form>
    <div class="bar"><span id="count" class="muted"></span></div>
    <div class="table-wrap"><table><thead><tr><th>Research rank</th><th>University</th><th>Country</th><th>Leads</th><th>Links</th></tr></thead><tbody id="rows"></tbody></table></div>
    <p><button type="button" id="more">Show more</button></p>`;
  const leadCount = {};
  if (S.stats.leads) (await loadLeads()).forEach(l => leadCount[l.uni] = (leadCount[l.uni] || 0) + 1);
  const form = main.querySelector("#f");
  let shown = 50, rows = [];
  const render = () => {
    const f = Object.fromEntries(new FormData(form)), q = f.q.trim().toLowerCase();
    const lo = +f.lo || 1, hi = +f.hi || Infinity;
    rows = unis.filter(u => (!f.country || u.country === f.country) && u.research_rank >= lo && u.research_rank <= hi
      && (!q || `${u.name} ${u.city || ""}`.toLowerCase().includes(q)));
    main.querySelector("#count").textContent = `${rows.length} universities`;
    main.querySelector("#rows").innerHTML = rows.slice(0, shown).map(u => `<tr><td>${h(u.research_rank)}</td>
      <td>${u.homepage ? `<a href="${url(u.homepage)}" target="_blank" rel="noopener">${h(u.name)}</a>` : h(u.name)}<div class="small muted">${h(u.city || "")}</div></td>
      <td>${h(cname(u.country))}</td><td>${leadCount[u.id] ? `<a href="#/opportunities">${h(leadCount[u.id])}</a>` : `<span class="muted">—</span>`}</td>
      <td class="small">${rankLinks(u)}</td></tr>`).join("");
    main.querySelector("#more").hidden = rows.length <= shown;
  };
  form.oninput = () => { shown = 50; render(); };
  form.onsubmit = e => e.preventDefault();
  main.querySelector("#more").onclick = () => { shown += 50; render(); };
  render();
}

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

async function cvView() {
  main.innerHTML = `<p class="muted">Loading…</p>`;
  const unis = await loadUnis();
  const ccs = [...new Set(unis.map(u => u.country))];
  const p = S.profile || { target: "masters", iso2: "", countries: [], subjects: [] };
  main.innerHTML = `<h1>CV Match</h1>
    <div class="notice small">Your CV is read <b>only in this browser</b>. It is never uploaded. Only the profile fields below are kept in this browser's storage.
    The result is a rough self-assessment guide, <b>not a probability of admission</b>.</div>
    <div class="grid2">
      <div class="card"><h2>1. Your CV</h2>
        <label>PDF or text file <input type="file" id="file" accept=".pdf,.txt,.docx,application/pdf,text/plain"></label>
        <p class="small muted">Or paste the text:</p><textarea id="text" rows="7" style="width:100%"></textarea>
        <p><button type="button" id="read">Read CV</button> <span id="msg" class="small muted" role="status"></span></p>
      </div>
      <form class="card" id="prof"><h2>2. Check and correct your profile</h2><div class="form">
        <label>Target degree<select name="target">${options([["masters", "Master's"], ["doctoral", "PhD"]], p.target)}</select></label>
        <label>Nationality<select name="iso2">${options([["", "Select"], ...ccs.map(c => [c, cname(c)]).sort((a, b) => a[1].localeCompare(b[1]))], p.iso2)}</select></label>
        <label>Highest completed degree<select name="highestDegree">${options([["", "Unknown"], ["bachelors", "Bachelor's"], ["masters", "Master's"], ["doctoral", "PhD"]], p.highestDegree || "")}</select></label>
        <label>GPA<input name="gpa" type="number" step="0.01" min="0" value="${h(p.gpa ?? "")}"></label>
        <label>GPA scale (e.g. 4, 5, 10, 100)<input name="gpaScale" type="number" step="0.01" min="1" value="${h(p.gpaScale ?? "")}"></label>
        <label>English test<select name="englishTest">${options([["", "None / unknown"], ["IELTS", "IELTS"], ["TOEFL", "TOEFL iBT"], ["PTE", "PTE Academic"], ["Duolingo", "Duolingo"]], p.englishTest || "")}</select></label>
        <label>English score<input name="englishScore" type="number" step="0.5" min="0" value="${h(p.englishScore ?? "")}"></label>
        <label>GRE total (optional)<input name="gre" type="number" min="260" max="340" value="${h(p.gre ?? "")}"></label>
        <label>Publications<input name="publications" type="number" min="0" value="${h(p.publications ?? 0)}"></label>
        <label>Research experience (months)<input name="researchMonths" type="number" min="0" value="${h(p.researchMonths ?? 0)}"></label>
        <label>Work experience (months)<input name="workMonths" type="number" min="0" value="${h(p.workMonths ?? 0)}"></label>
      </div>
        <fieldset class="pick"><legend>Subjects</legend><div class="chips">${S.subjects.map(s => `<label class="chip"><input type="checkbox" name="subjects" value="${h(s.slug)}"${p.subjects?.includes(s.slug) ? " checked" : ""}>${h(s.name)}</label>`).join("")}</div></fieldset>
        <fieldset class="pick"><legend>Preferred countries <span class="muted small">(none ticked = anywhere)</span></legend>
          <input type="search" id="cfilter" placeholder="Filter countries…" aria-label="Filter countries">
          <div class="chips scroll">${ccs.map(c => [c, cname(c)]).sort((a, b) => a[1].localeCompare(b[1]))
            .map(([c, n]) => `<label class="chip"><input type="checkbox" name="countries" value="${h(c)}"${p.countries?.includes(c) ? " checked" : ""}>${h(n)}</label>`).join("")}</div></fieldset>
      </form>
    </div>
    <div id="result"></div>`;
  const prof = main.querySelector("#prof"), msg = main.querySelector("#msg");
  const fill = parsed => {
    for (const [k, v] of Object.entries(parsed)) {
      const el = prof.elements[k];
      if (!el || v === null || v === undefined) continue;
      if (Array.isArray(v)) prof.querySelectorAll(`[name="${k}"]`).forEach(c => c.checked = v.includes(c.value)); else el.value = v;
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
      const nat = (parsed.nationality || "").toLowerCase().slice(0, 4);  // "Bangladeshi" → Bangladesh, "Indian" → India
      parsed.iso2 = nat.length === 4 ? ccs.find(c => cname(c).toLowerCase().startsWith(nat)) ?? null : null;
      const guessed = parsed.gpaScaleGuessed;
      for (const k of ["nationality", "gpaScaleGuessed"]) delete parsed[k];
      fill(parsed);
      msg.textContent = (text.trim().length < 200 ? "Very little text found (a scanned PDF?). " : "Done. ")
        + (guessed ? `GPA scale guessed as ${parsed.gpaScale}: correct it if wrong. ` : "") + "Check every field: automatic reading makes mistakes.";
      update();
    } catch (e) { msg.textContent = "Could not read this file: " + e.message; }
  };
  main.querySelector("#read").onclick = read;
  main.querySelector("#file").onchange = read;
  main.querySelector("#cfilter").oninput = e => {
    const q = e.target.value.toLowerCase();
    prof.querySelectorAll('[name="countries"]').forEach(c => c.parentElement.hidden = !c.parentElement.textContent.toLowerCase().includes(q));
  };
  const update = async () => {
    const fd = new FormData(prof), n = k => fd.get(k) === "" ? null : +fd.get(k);
    S.profile = { target: fd.get("target"), iso2: fd.get("iso2"), highestDegree: fd.get("highestDegree") || null,
      gpa: n("gpa"), gpaScale: n("gpaScale"), englishTest: fd.get("englishTest") || null, englishScore: n("englishScore"),
      gre: n("gre"), publications: n("publications") || 0, researchMonths: n("researchMonths") || 0,
      workMonths: n("workMonths") || 0, countries: fd.getAll("countries"), subjects: fd.getAll("subjects") };
    store.set("profile", S.profile);
    renderMatch(S.profile, unis);
  };
  prof.oninput = e => e.target.id !== "cfilter" && update();
  if (S.profile) update();
}

let matchRun = 0;
function englishCheck(o, p) {
  const req = (o.rec?.requirements || []).find(q => q.kind === "english_test" && q.min_value && q.name.toUpperCase().includes(p.englishTest || "?"));
  if (!req || p.englishScore == null) return null;
  return p.englishScore >= parseFloat(req.min_value) ? `${p.englishTest} ${p.englishScore} meets ${req.min_value}` : `needs ${p.englishTest} ${req.min_value}`;
}
async function renderMatch(p, unis) {
  const run = ++matchRun;  // ignore results of older, slower calls
  const a = assess(p, p.target);
  const inCountries = x => !p.countries.length || p.countries.includes(x.country);
  const uniList = band => {
    const [lo, hi] = band.rank;
    // universities with opportunities matching this profile first, then by research rank
    const list = unis.filter(u => u.research_rank >= lo && u.research_rank <= hi && inCountries(u))
      .sort((x, y) => (perUni[y.id] || 0) - (perUni[x.id] || 0) || x.research_rank - y.research_rank).slice(0, 12);
    return list.length ? `<ul>${list.map(u => `<li><a href="${url(u.homepage)}" target="_blank" rel="noopener">${h(u.name)}</a>
      ${perUni[u.id] ? badge(`${perUni[u.id]} matching`, "b-ok") : ""}
      <span class="small muted">${h(cname(u.country))} · research rank ${h(u.research_rank)} · ${rankLinks(u)}</span></li>`).join("")}</ul>`
      : `<p class="muted small">No universities in this range for your chosen countries.</p>`;
  };
  const items = [...S.records.map(fromRecord), ...(await loadLeads()).map(fromLead)];
  if (run !== matchRun) return;
  // A record with no subject list is open to all subjects; a lead with none is simply unknown.
  const subjectOk = o => !p.subjects.length || o.subjects?.some(s => p.subjects.includes(s)) || (o.src === "record" && !o.subjects?.length);
  // Leads are tagged from whole pages, so trust the title: drop pages titled for the other level, rank subject-named titles up.
  const LEVEL = { masters: /\bmaster|\bm\.?sc\b|\bmphil\b|\bmba\b|\bllm\b/i, doctoral: /\bph\.?d\b|\bdoctor/i };
  const other = LEVEL[p.target === "masters" ? "doctoral" : "masters"], kw = S.subjects.filter(s => p.subjects.includes(s.slug)).flatMap(s => s.keywords);
  const rel = o => o.src === "record" ? 3 : (LEVEL[p.target].test(o.title ?? "") ? 1 : 0) + (kw.some(k => (o.title ?? "").toLowerCase().includes(k)) ? 1 : 0);
  const all = items.filter(o => o.degrees?.includes(p.target) && inCountries(o) && subjectOk(o) && o.status !== "closed"
    && (o.src === "record" ? eligibility(o.rec, p.iso2).status !== "no" : !(other.test(o.title ?? "") && !LEVEL[p.target].test(o.title ?? ""))))
    .sort((x, y) => rel(y) - rel(x) || byUrgency(x, y));
  const matches = all.slice(0, 20);
  const perUni = {};
  all.forEach(o => o.lead && (perUni[o.lead.uni] = (perUni[o.lead.uni] || 0) + 1));
  const why = o => {
    const subj = o.subjects?.filter(s => p.subjects.includes(s)).map(s => S.subjectName[s]).join(", ");
    const elig = o.src === "record" ? eligibility(o.rec, p.iso2) : null, eng = englishCheck(o, p);
    return [subj || (o.src === "record" && !o.subjects?.length ? "open to all subjects" : ""), label(p.target),
      p.countries.length ? cname(o.country) : "", elig && elig.status !== "unknown" ? elig.text : "", eng].filter(Boolean).join(" · ");
  };
  main.querySelector("#result").innerHTML = `
    <h2>3. Suggested range</h2>
    <div class="card"><div class="band">Target: QS / US News ~${h(a.band.label)}</div>
      <p>Reach: ~${h(a.reach.label)} · Safer: ~${h(a.safe.label)} <span class="muted small">(score ${h(a.points)} / 100)</span></p>
      <div class="grid2"><div><b>Why</b><ul>${a.reasons.map(r => `<li>${h(r)}</li>`).join("") || "<li>No scored factors yet</li>"}</ul></div>
      <div>${a.unknowns.length ? `<b>Unknown (fill these in)</b><ul>${a.unknowns.map(r => `<li>${h(r)}</li>`).join("")}</ul>` : ""}
      ${a.gaps.length ? `<b>Things to strengthen</b><ul>${a.gaps.map(r => `<li>${h(r)}</li>`).join("")}</ul>` : ""}</div></div>
      <p class="small muted">The range is a rule-of-thumb from GPA, English score, research, publications, work and GRE. Rankings are a weak signal for
      fit: department strength, supervisor match and funding usually matter more. The universities listed under each range come from the open
      research rank (OpenAlex), which only approximates QS / US News positions: confirm with the QS and US News links.</p></div>
    <div class="grid2">
      <div><h2>Reach (~${h(a.reach.label)})</h2>${uniList(a.reach)}</div>
      <div><h2>Target (~${h(a.band.label)})</h2>${uniList(a.band)}</div>
    </div>
    <h2>Safer (~${h(a.safe.label)})</h2>${uniList(a.safe)}
    <h2>Matching opportunities</h2>
    ${matches.length ? matches.map(o => card(o).replace("<details>", `<p class="small">Matched on: ${h(why(o))}. Other requirements are not checked against your profile: confirm on the official page.</p><details>`)).join("")
                     : `<div class="empty">No matching opportunities in the data yet. Try fewer subject or country filters.</div>`}
    ${all.length > 20 ? `<p><a href="#/opportunities">${all.length - 20} more matches: browse all opportunities</a></p>` : ""}`;
  bindSave(matches);
}

function deadlines() {
  const rows = S.records.flatMap(e => (e.record.deadlines || []).filter(d => d.value).map(d => ({ d, o: fromRecord(e) })))
    .sort((a, b) => a.d.value.localeCompare(b.d.value));
  const up = rows.filter(r => r.d.value >= today), past = rows.filter(r => r.d.value < today);
  const table = list => `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Opportunity</th><th>Country</th></tr></thead><tbody>
    ${list.map(({ d, o }) => `<tr><td>${h(d.value)}${d.status === "estimated" ? ` ${badge("estimated", "b-warn")}` : ""}<div class="small muted">${h(d.timezone || "")}</div></td>
      <td>${h(label(d.deadline_type))}${d.applies_to ? `<div class="small muted">${h(d.applies_to)}</div>` : ""}</td>
      <td><a href="${url(o.url)}" target="_blank" rel="noopener">${h(o.title)}</a><div class="small muted">${h(o.org)}</div></td><td>${h(cname(o.country))}</td></tr>`).join("")}</tbody></table></div>`;
  main.innerHTML = `<h1>Deadlines</h1><p class="muted small">Only dates extracted with evidence from official pages. Leads have no deadlines until extracted.</p>
    <h2>Upcoming</h2>${up.length ? table(up) : `<div class="empty">No upcoming extracted deadlines.</div>`}
    ${past.length ? `<h2>Passed</h2>${table(past)}` : ""}`;
}

const TRACK = ["Interested", "Shortlisted", "Preparing documents", "Ready to apply", "Applied", "Interview", "Accepted", "Waitlisted", "Rejected", "Withdrawn"];
function saved() {
  const list = Object.values(S.saved);
  main.innerHTML = `<h1>Saved &amp; application tracker</h1>
    <p class="muted small">Stored only in this browser. Export regularly if you switch devices.</p>
    <div class="bar"><span class="muted">${list.length} saved</span><button type="button" id="csv">Export CSV</button></div>
    ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Opportunity</th><th>Deadline</th><th>Status</th><th>Notes</th><th></th></tr></thead><tbody>
      ${list.map(s => `<tr data-key="${h(s.key)}"><td><a href="${url(s.url)}" target="_blank" rel="noopener">${h(s.title)}</a><div class="small muted">${h(s.org)} · ${h(cname(s.country))}</div></td>
        <td>${h(s.deadline)}</td><td><select class="st">${options(TRACK.map(t => [t, t]), s.status)}</select></td>
        <td><textarea class="nt" rows="2">${h(s.notes)}</textarea></td><td><button type="button" class="ghost rm">Remove</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty">Nothing saved yet. Use ☆ Save on any opportunity.</div>`}`;
  main.querySelectorAll("tr[data-key]").forEach(tr => {
    const s = S.saved[tr.dataset.key], persist = () => store.set("saved", S.saved);
    tr.querySelector(".st").onchange = e => { s.status = e.target.value; persist(); };
    tr.querySelector(".nt").oninput = e => { s.notes = e.target.value; persist(); };
    tr.querySelector(".rm").onclick = () => { delete S.saved[s.key]; persist(); saved(); };
  });
  main.querySelector("#csv").onclick = () => csvDownload("ggo-saved.csv",
    [["Title", "Institution / provider", "Country", "Deadline", "Status", "Notes", "Saved on", "URL"],
     ...list.map(s => [s.title, s.org, cname(s.country), s.deadline, s.status, s.notes, s.savedAt, s.url])]);
}

function about() {
  const s = S.stats, cs = s.crawl_status || {};
  main.innerHTML = `<h1>About the data</h1>
    <h2>Coverage, honestly</h2>
    <p>${h(s.universities)} institutions are indexed; ${h(s.domains_crawled || 0)} of ${h(s.domains_crawlable)} university websites have been crawled at least once
    (last crawl ${h(day(s.last_crawl) || "never")}). The goal is worldwide coverage. It is not there yet, and the site never claims it is.</p>
    <dl class="kv">${Object.entries(cs).map(([k, v]) => `<dt>${h(label(k))}</dt><dd>${h(v)} sites</dd>`).join("")}</dl>
    <h2>Leads, records and verification</h2>
    <ul><li><b>Unverified leads</b>: pages the crawler found on official university sites and classified with simple rules. The quoted sentences are copied word for word; nothing else is checked.</li>
    <li><b>Extracted records</b>: a lead read in full by Claude and written into a strict schema. Every date, amount, threshold and funding claim must quote the official page. Unknowns stay "not announced" / "not specified". At most <i>partially verified</i>.</li>
    <li><b>Officially verified</b>: a person checked the record against the official source.</li></ul>
    <h2>Crawling rules</h2>
    <p>The crawler reads robots.txt and skips sites that disallow it, waits between requests to the same site, and never logs in or solves CAPTCHAs.</p>
    <h2>Sources and licences</h2>
    <p>University list and research rank: <a href="https://openalex.org" target="_blank" rel="noopener">OpenAlex</a> (CC0). QS and US News rankings are proprietary,
    so they are linked, never copied. Found a mistake? Open an issue in the project's GitHub repository.</p>`;
}

// ------------------------------------------------------------ router

const ROUTES = {
  "": dashboard, opportunities: () => opportunities(),
  scholarships: () => opportunities({ type: "scholarship", title: "Scholarships" }),
  phd: () => opportunities({ type: "research_position", degree: "doctoral", title: "Funded PhD positions" }),
  universities, cv: cvView, deadlines, saved, about,
};
function route() {
  const name = location.hash.replace(/^#\/?/, "").split("?")[0];
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#/" + name));
  document.getElementById("nav").classList.remove("open");
  (ROUTES[name] || dashboard)();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
document.querySelector(".menu-btn").onclick = e => {
  const open = document.getElementById("nav").classList.toggle("open");
  e.target.setAttribute("aria-expanded", open);
};
boot().catch(e => { main.innerHTML = `<div class="empty">Could not load data: ${h(e.message)}</div>`; });
