# GGO: architecture and delivery plan (zero-cost edition)

Constraints set by the owner: **no spending, no paid APIs, hosted from GitHub, Claude as the AI.**
This replaces the earlier PostgreSQL/FastAPI design, which can't be hosted inside GitHub. That code is still in git history (commit "Foundation: plan, schema…").

## 1. Architecture

```
            ┌──────────── GitHub Actions (free) ─────────────┐
 OpenAlex ──▶ universities.py  (monthly: every university   │
 (CC0 API)  │                   worldwide + domain + rank)   │
            │ crawl.py (every 6h, batch of 150 sites):       │
 university ▶  robots.txt → sitemap / homepage links →       │──▶ site/data/*.json ──▶ GitHub Pages (free)
 websites   │  candidate pages → leads.py rules → leads      │      (git history =     static site, all
            │ records.py sync → stats.json                   │       change log)       logic in the browser
            └────────────────────────────────────────────────┘
 Claude Code session (your plan, no API key): /extract-leads
   lead → read official page → strict schema record → validator → commit
```

| Need from the spec | Zero-cost answer |
|---|---|
| Database | JSON files in `site/data/`, validated by Pydantic in CI |
| Change history / audit (§13) | git history of the data files |
| Scheduled crawling (§6.4) | GitHub Actions cron. A private repo gets 2,000 free minutes/month (about 720 used); a public repo has no limit |
| Search-engine discovery (§6.2) | No free search API is allowed for this use. Instead: every university domain from OpenAlex, plus each site's own sitemap |
| AI extraction (§7) | Claude Code `/extract-leads` command, run by you or as a scheduled Claude task on your plan |
| Web app + hosting | Static HTML/JS on GitHub Pages (free for public repos) |
| User accounts, saved items, tracker | Browser `localStorage`: private by design, no server |
| Rankings | OpenAlex h-index "research rank" (open data). QS / US News are proprietary, so they are linked, never copied |

## 2. Data files

| File | What | Written by |
|---|---|---|
| `site/data/universities.json` | ~32k institutions: id, name, country, city, homepage, domain, h_index, research_rank | `ggo.universities` |
| `site/data/leads/<CC>.json` | unverified leads per country: url, title, kind, degrees, subjects, `intake_2027`, verbatim snippets, first_seen / last_checked / last_changed, text hash | `ggo.crawl` |
| `site/data/records.json` | `{meta, record}` entries. `record` follows `extraction_schema.py`, `meta` carries verification | Claude / humans, checked by `ggo.records` |
| `site/data/subjects.json` | editable subject taxonomy (keywords drive classification and CV matching) | humans |
| `site/data/stats.json` | live counts for the dashboard | `ggo.records sync` |
| `pipeline/state/crawl_state.json` | per-domain crawl status, failures, last crawl | `ggo.crawl` |

## 3. Trust rules (enforced in code)

- Leads are always `unverified_discovery`. Their snippets are verbatim page text.
- In records, a date, amount, threshold, "open" status or funding claim needs a verbatim evidence excerpt. A value implies the status `confirmed` or `estimated`, and an estimate needs its reasoning. Currencies are never converted. "Fully funded" requires evidenced full tuition plus a stipend. A research position requires evidence that it's tied to enrolment. Unknown fields are rejected.
- Extraction tops out at `partially_verified`. `officially_verified` requires a human `reviewed_by`.
- Records must point at existing leads and known subject slugs.
- The crawler honours robots.txt (including a 401/403 on robots.txt) and Crawl-delay, waits 3 s between requests to one site, ignores off-site redirects (e.g. to login pages), and never bypasses access controls.

## 4. CV match

All of it runs in the browser (`site/cv.js`), and the CV is never uploaded. pdf.js is loaded from a free CDN only when a PDF is chosen.
1. Parse: GPA and scale, IELTS/TOEFL/PTE/Duolingo, GRE, highest degree, publications (DOIs or a Publications section), research vs work months (date ranges, judged per CV line), subjects, nationality. The user then corrects the form.
2. Score out of 100 (GPA 40, English 15, publications 20, research 10, GRE 10, work 5). PhD targets without research drop one band. The score maps to a QS / US News band: Top 100 / 101–250 / 251–500 / 501–1000 / 1000+, with a reach, target and safer band.
3. Show "why", "unknown" and "things to strengthen". Universities in each band come from the open research rank. Matching opportunities filter on degree, subjects and preferred countries, and each one says what it matched on.

This is explicitly a rule of thumb, **not** a probability of admission (spec §11).

## 5. Status

| Stage | Status |
|---|---|
| Plan, schema, validation rules | ✅ |
| University list, worldwide (OpenAlex) | ✅ 31,818 institutions, 200 countries |
| Crawler + rule classifier + change detection | ✅ tested on 11 real sites; runs every 6 h once pushed |
| Claude extraction command + validator | ✅ first real record (TUM Linde/MDSI scholarship) |
| Static site: dashboard, opportunities, scholarships, funded PhD, universities, CV match, deadlines, saved/tracker, CSV export, about/coverage | ✅ |
| PDF documents (prospectuses) | not yet: PDFs are skipped by the crawler |
| Duplicate detection across leads/records | partial: same URL → same lead id; cross-page duplicates are not detected yet |
| Email alerts / digests | not possible at zero cost without a mail service; the site shows "last changed" instead |
| Monthly calendar grid, saved searches, Excel (.xlsx) | not yet (list view and CSV exist) |
| Supervisor discovery | not yet |

## 6. Risks

- **Coverage speed**: about 600 sites/day means roughly 50 days for a first full pass over ~30k domains. Higher research rank goes first.
- **Rule classifier noise**: leads include some general pages. That's why they're labelled unverified, and Claude extraction filters them.
- **Claude throughput**: extraction uses your Claude plan's limits. Around 10–20 leads per session is realistic.
- **Repo size**: lead files grow with coverage. The site loads all leads at once (marked as `shortcut:` in `app.js`), so switch to per-country loading around 20 MB.
- **Private repo**: GitHub Pages needs a public repo on the free plan.
