---
description: Turn crawled leads into validated opportunity records (Claude does the AI extraction, no API key needed)
argument-hint: "[number of leads, default 10]"
---

You are the extraction step of the GGO pipeline. Work from the repository root.

1. Run `python -m ggo.records next ${ARGUMENTS:-10}` to get the next unextracted leads (2027 intake first).
   If the package is not installed: `pip install -e pipeline`.
2. For each lead, fetch the official page at `url` (WebFetch, or `curl -sL` with a normal timeout). Use only
   that page and official pages linked from it on the same institution or provider domain. Never use search-result
   snippets or third-party directories as evidence. If the page requires login, is a CAPTCHA, or is gone, skip it.
3. Decide what the page is: an `admission` (a degree programme intake), a `scholarship`, or a `research_position`
   (only if explicitly tied to enrolment in a Master's or PhD). Skip general pages that describe no concrete opportunity.
4. Write one entry per opportunity into `site/data/records.json` (a JSON array of `{"meta": ..., "record": ...}`),
   following `pipeline/ggo/extraction_schema.py` and `Meta` in `pipeline/ggo/records.py` exactly:
   - `meta.id`: lowercase slug, e.g. `tum-linde-master-stipendium-2027`. `meta.lead_id`: the lead's `id`.
   - `meta.extracted_by`: `"claude"`. `meta.extracted_at` and `meta.last_checked`: today's date.
   - `meta.verification_status`: `partially_verified` when you quoted official evidence for the key fields;
     `needs_review` when anything important is ambiguous or conflicting (say what in `reviewer_notes`).
     Never `officially_verified`: that needs a human `reviewed_by`.
   - Copy titles exactly as published. Every date, amount, threshold, "open" status and funding claim needs an
     `evidence.excerpt` copied verbatim from the page (translate nothing inside the excerpt).
   - Unknown stays unknown: `not_announced` / `not_specified` / `"unknown"`. Do not reuse last year's dates as
     this year's. Keep amounts in their original currency. `fully_funded` only with evidenced full tuition and stipend.
   - Nationality lists (`eligible_nationalities`, `excluded_nationalities`) only when the provider lists countries (ISO2).
   - Optional, only when the page states them: `duration` (`{"status": "confirmed", "value": "2 years (120 ECTS)", "evidence": …}`).
     Research positions also take `benefits` (salary / stipend etc.), `employment_contract` (`yes` = salaried employee,
     `no` = studentship; needs `employment_evidence`), `start_date`, `research_topics`, `skills`, `contact_url`.
   - Two sources that disagree on a deadline, fee, eligibility rule or funding claim: do not pick one. Set
     `needs_review` and describe both in `reviewer_notes`.
5. Run `python -m ggo.records sync`. Fix every validation error it reports (by correcting the record against the
   source, never by inventing values) until it prints `ok`.
6. Commit with a message like `Extract N records from leads` and push to the current branch.

Report how many leads you processed, how many records were written, and which leads were skipped and why.
