# GGO: architecture and delivery plan

This is the "first response" that section 19 of the spec asks for. It covers what will be built, in what order, and what is still open.
Status of each stage is tracked at the bottom.

## 1. Architecture

The design follows the spec's layered pipeline. Each layer is its own Python package, and the layers talk to each other only through the database.

```
 discovery ──> crawler ──> processing ──> extraction ──> validation ──> PostgreSQL ──> FastAPI ──> Next.js
 (registry,    (httpx/     (HTML/PDF     (LLM, strict   (Pydantic +      │   ▲
  search API,   Scrapy,     → text,       JSON output)   DB constraints)  ▼   │
  sitemaps)     Playwright) hashing)                                 review queue (admin)
```

Decisions and trade-offs:

| Decision | Why | Trade-off |
|---|---|---|
| PostgreSQL is the single source of truth, including the job queue (`SELECT … FOR UPDATE SKIP LOCKED`) | Low traffic and conservative crawl rates don't need Redis/Celery at first. That's one less service to host and back up. | Move to Celery/Redis or a managed queue if throughput passes roughly 10k pages/day |
| Start the crawler with **httpx + lxml**, add Scrapy only for large per-site crawls | The MVP fetches curated pages, not whole sites. Scrapy's reactor is heavy for that. | Scrapy comes in at Phase 6 expansion |
| Playwright only for sources flagged `crawl_method=playwright` | Costs CPU, and is only allowed where permitted | — |
| Enums stored as VARCHAR + CHECK, not native PG enums | Adding a value is a one-line migration | — |
| **"Unknown" is a first-class value**: each important fact is stored as `value + value_status` (`confirmed / estimated / not_announced / not_specified / unable_to_verify / not_applicable`) and **the database rejects a value without a matching status** | The spec's core rule is "never invent". With this design, an extractor bug cannot write a guessed date | Slightly wider tables |
| Deadlines, fees and requirements are child tables shared by admissions, scholarships and positions | Handles several deadlines per cycle (priority, final, funding, international) without adding columns | One join per detail view |
| Field-level evidence in `field_evidence`, history in append-only `change_logs` | Field-level verification and auditability (spec §4.6, §8.2, §13) | Polymorphic `(record_type, record_id)` has no FK. Integrity is enforced in the write path |
| Search uses PostgreSQL full-text + trigram (`pg_trgm`) | Also used for fuzzy duplicate matching | Add a dedicated search engine only if needed |

## 2. ERD (core entities)

```mermaid
erDiagram
  countries ||--o{ institutions : hosts
  institutions ||--o{ departments : has
  institutions ||--o{ programmes : offers
  departments |o--o{ programmes : runs
  programmes }o--o{ subjects : tagged
  programmes ||--o{ admission_cycles : "intake (year, term)"
  admission_cycles ||--o{ deadlines : has
  admission_cycles ||--o{ fees : has
  admission_cycles ||--o{ requirements : has
  scholarships ||--o{ scholarship_benefits : covers
  scholarships ||--o{ scholarship_nationality_rules : "allowed / excluded"
  scholarships ||--o{ deadlines : has
  scholarships ||--o{ requirements : has
  scholarships ||--o{ scholarship_links : "evidenced link"
  scholarship_links }o--o| institutions : to
  scholarship_links }o--o| programmes : to
  scholarship_links }o--o| research_positions : to
  research_positions ||--o{ deadlines : has
  institutions |o--o{ research_positions : advertises
  sources ||--o{ source_snapshots : fetched
  source_snapshots ||--o{ extraction_runs : input
  extraction_runs ||--o{ field_evidence : produced
  extraction_runs ||--o{ change_logs : caused
```

`field_evidence`, `verification_events` and `change_logs` point at any record through `(record_type, record_id)`.
The user tables (`users`, `user_profiles`, `saved_opportunities`, `applications`, `alerts`, `notification_preferences`) arrive in Phase 5.

### Data dictionary, key rules

- **admission_cycles** is the "admission opportunity": one programme in one intake. It is unique on `(programme_id, intake_year, intake_term)`. Record-level `verification_status` defaults to `unverified_discovery`. `funding_type` defaults to `unknown`, and `application_status` defaults to `not_yet_announced`.
- **deadlines**: `deadline_type` distinguishes application, priority, final, funding, scholarship, international and departmental deadlines. A date is stored only when the status is `confirmed` or `estimated`. An `estimated` date requires `estimate_reasoning`. The timezone is kept as published.
- **fees / scholarship_benefits**: the amount is stored in its original currency (ISO 4217). A currency is required whenever an amount is set. There is no conversion column on purpose.
- **requirements** covers eligibility (§4.4) and required documents (§4.5). `min_value` keeps the published threshold as text ("2:1", "6.5", "3.0/4.0"), so grades are never converted.
- **scholarship_links** must have `evidence_url` and `evidence_excerpt`. This prevents links based only on a shared country or subject.
- **research_positions** stores `linked_to_enrolment`. An extracted position is rejected unless the ad ties it to degree enrolment.
- **is_demo** on opportunity tables: demo rows can never be shown as real.
- **sources**: the registry. Fields are category, `is_official` (secondary sources can never be official), crawl method, priority 1–5, frequency, access restrictions, pause reason, crawl health counters. A null `last_crawled_at` means the source has never been crawled, and the UI must say so.

## 3. Repository layout

```
backend/
  ggo/
    vocab.py              controlled vocabularies
    models.py             SQLAlchemy models + DB-level trust constraints
    extraction_schema.py  strict Pydantic schema all extractor output must pass
    api/                  FastAPI app (registry.py = countries + sources)
    data/countries.csv    reference data seed
    seed.py
    crawler/        (Stage 4)  fetch, robots, rate limit, snapshots
    discovery/      (Stage 3b) search-API + sitemap/RSS discovery
    extraction/     (Stage 5)  classify + LLM extract + persist with evidence
    quality/        (Stage 6)  dedupe, conflicts, verification, staleness
    jobs/           (Stage 4+) scheduler + worker
  migrations/             Alembic
  tests/
frontend/           (Stage 7)  Next.js + Tailwind
docs/PLAN.md
docker-compose.yml
```

## 4. MVP feature list (spec §17 "must-have")

1. Structured admission + scholarship records ✅ schema
2. Configurable source registry ✅ API
3. Crawling of curated official sources: robots.txt, per-domain rate limit, retries, snapshots, change hash
4. Search-based discovery (results go in as `unverified_discovery` leads, never as evidence)
5. HTML + PDF (PyMuPDF) text extraction
6. LLM structured extraction validated by `extraction_schema.py` ✅ schema/rules
7. Duplicate detection (canonical URL, institution domain, normalized title, trigram similarity, then a review queue)
8. Official source URLs, last-checked dates, verification status ✅ schema
9. Search and filters, detail pages, CSV/Excel export
10. Basic admin review queue

## 5. Source-discovery strategy

1. **Curated seed registry** for each priority country. It covers government scholarship portals, national research councils, and the graduate-admissions and scholarship pages of a first set of universities. These are entered through `/api/admin/sources`, never hard-coded.
2. **Sitemaps and RSS** on registered official domains, filtered by URL and title keywords (graduate, master, phd, doctoral, scholarship, studentship, 2027, …).
3. **Search API discovery**: queries are generated from country × degree × subject × intake × funding terms (spec §6.2), with `site:` queries on registered domains. Results are **leads**: the crawler follows each one to the official page. A lead on an unregistered domain goes into an admin queue "candidate source" instead of being trusted.
4. **Respect for site rules**: robots.txt is checked before every fetch, and the bot uses an identifiable User-Agent. The default is 1 request per 5 s per domain, with exponential backoff and auto-pause after repeated failures. Login pages, CAPTCHAs and paywalls are never bypassed: the source is flagged `manual`.

## 6. Extraction and verification workflow

```
snapshot (text + sha256) ─ unchanged hash? → only bump last_checked_at
        │ changed
        ▼
classify page (admission | scholarship | research_position | irrelevant) + intake relevance
        ▼
LLM extraction → JSON → ExtractedAdmission / ExtractedScholarship / ExtractedResearchPosition
        │ validation error → extraction_runs.errors, page → review queue
        ▼
match existing record (dedupe) ── uncertain → review queue (no auto-merge)
        ▼
diff each field vs current → change_logs row → write value + field_evidence(excerpt, url, run)
        ▼
recompute verification_status:
  official source + evidence on all high-impact fields  → officially_verified
  some high-impact fields evidenced                     → partially_verified
  conflict between official sources / low confidence    → needs_review
  only secondary/search evidence                        → unverified_discovery
  all deadlines passed / provider says closed           → expired_closed
```

High-impact fields are deadlines, fees, funding and eligibility. When one of them comes from a low-confidence extraction or from conflicting sources, it always goes to human review before it can count as verified.

## 7. Phased implementation plan

| Stage | Content | Status |
|---|---|---|
| 1 Plan | this document | ✅ |
| 2 Foundation | schema, migrations, vocabularies, extraction rules, tests | ✅ |
| 3 Source registry | countries + sources API, admin auth, seed | ✅ (discovery jobs pending) |
| 4 Crawler | fetcher, robots, rate limit, snapshots, PDF text, scheduler | next |
| 5 Extraction | classifier + LLM extractor, persistence with evidence | |
| 6 Quality | dedupe, conflicts, verification recompute, review queue, staleness | |
| 7 Frontend | dashboard (live counts / empty state), programme + scholarship search, detail, export | |
| 8 User tools | accounts, profiles, saved, tracker, calendar, Bangladesh eligibility, matching | |
| 9 Monitoring | change alerts, digests, stale handling | |
| 10 Expansion | more countries/sources, coverage metrics | |

## 8. Risks and cost

- **Extraction accuracy** on dates, fees and eligibility is the main product risk. Mitigations: strict schemas, DB constraints, mandatory evidence excerpts, human review of high-impact fields, and a hand-labelled evaluation set before scaling.
- **LLM cost**: about 3–8k input tokens per page. Skipping unchanged pages by hash and pre-filtering with a cheap classifier keeps it to pages that actually changed. Budget roughly 1–3 USD per 1,000 changed pages with a small model, and use a larger model only for re-extraction of low-confidence pages.
- **Search API cost and terms**: per-query pricing, plus terms that may forbid storing results. Budget a monthly query cap.
- **Site variability and legal**: robots.txt, terms of service, and rate limits. Some high-value pages are JavaScript-heavy or PDF-only.
- **Staleness**: 2027 deadlines will change. The freshness target per source priority is enforced by the scheduler, and stale records are badged.
- **Coverage claims**: the UI reports actual sources monitored, never "worldwide coverage".

## 9. Open questions (none block Stages 4–6; defaults in brackets)

1. **LLM provider and budget**: which API key, and what monthly spend cap? [Claude via the Anthropic API, small model first]
2. **Search API**: which one, and is there a key? Options include Brave, Bing, Google Programmable Search and SerpAPI. [Brave Search API]
3. **First curated sources**: do you have a list of universities or scholarship portals you care about most? [I'll draft one for Germany, Sweden, Netherlands, UK, Japan and Korea, plus major government scholarships, for your review]
4. **Hosting target**: VPS, Render/Fly, or a cloud provider? [single VPS + Docker Compose]
5. **Notification email provider** (Phase 5). [decide later]
