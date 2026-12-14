"""Validated opportunity records (extracted by Claude or a human from leads) + site stats.

  python -m ggo.records next 10   # print the next unextracted leads (2027 intake first) as JSON
  python -m ggo.records sync      # validate records.json, mark extracted leads, rebuild stats.json
  python -m ggo.records check     # validate only (CI)
"""
import json
import sys
from collections import Counter
from datetime import UTC, date, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator

from ggo.extraction_schema import ExtractedAdmission, ExtractedResearchPosition, ExtractedScholarship
from ggo.paths import DATA, ROOT
from ggo.vocab import VerificationStatus

RECORDS = DATA / "records.json"
STATE = ROOT / "pipeline" / "state" / "crawl_state.json"


class Meta(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z0-9-]{4,80}$")
    lead_id: str | None = None
    verification_status: VerificationStatus
    extracted_by: str  # "claude" or a reviewer handle
    extracted_at: date
    last_checked: date
    reviewed_by: str | None = None  # a human; required for officially_verified
    reviewer_notes: str | None = None
    is_demo: bool = False

    @model_validator(mode="after")
    def _human_verifies(self):
        if self.verification_status == VerificationStatus.officially_verified and not self.reviewed_by:
            raise ValueError("officially_verified requires a human reviewed_by; extraction alone is not verification")
        return self


AnyRecord = Annotated[ExtractedAdmission | ExtractedScholarship | ExtractedResearchPosition,
                      Field(discriminator="record_type")]


class Entry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    meta: Meta
    record: AnyRecord


Entries = TypeAdapter(list[Entry])


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def lead_files():
    return sorted((DATA / "leads").glob("*.json"))


def validate() -> list[Entry]:
    raw = load(RECORDS, [])
    try:
        entries = Entries.validate_python(raw)
    except ValidationError as e:
        sys.exit(f"records.json is invalid:\n{e}")
    known = {s["slug"] for s in load(DATA / "subjects.json", [])}
    bad = {(e.meta.id, s) for e in entries for s in e.record.subjects if s not in known}
    if bad:
        sys.exit(f"unknown subject slugs (see site/data/subjects.json): {sorted(bad)}")
    dupes = [k for k, n in Counter(e.meta.id for e in entries).items() if n > 1]
    if dupes:
        sys.exit(f"duplicate record ids: {dupes}")
    return entries


def next_leads(n: int) -> list[dict]:
    rank = {u["id"]: u["research_rank"] for u in load(DATA / "universities.json", [])}
    todo = [lead for f in lead_files() for lead in load(f, []) if not lead.get("extracted")]
    todo.sort(key=lambda lead: (not lead.get("intake_2027"), rank.get(lead["uni"], 10**6), lead["url"]))
    return todo[:n]


def sync() -> None:
    entries = validate()
    done = {e.meta.lead_id for e in entries if e.meta.lead_id}
    leads_by_country, kinds, intake, matched = {}, Counter(), 0, set()
    for f in lead_files():
        leads = load(f, [])
        for lead in leads:
            if lead["id"] in done:
                lead["extracted"] = True
                matched.add(lead["id"])
            kinds[lead["kind"]] += 1
            intake += bool(lead.get("intake_2027"))
        leads_by_country[f.stem] = (f, leads)
    if done - matched:
        sys.exit(f"records point at unknown lead_id(s): {sorted(done - matched)}")
    for f, leads in leads_by_country.values():
        f.write_text(json.dumps(leads, ensure_ascii=False, indent=0))
    leads_by_country = {cc: len(leads) for cc, (_, leads) in leads_by_country.items()}
    unis = load(DATA / "universities.json", [])
    state = load(STATE, {})
    stats = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "universities": len(unis),
        "countries": len({u["country"] for u in unis}),
        "domains_crawled": len(state),
        "domains_crawlable": sum(1 for u in unis if u["domain"]),
        "crawl_status": dict(Counter(s["status"] for s in state.values())),
        "last_crawl": max((s["last_crawled"] for s in state.values()), default=None),
        "leads": sum(leads_by_country.values()),
        "leads_by_kind": dict(kinds),
        "leads_2027": intake,
        "leads_by_country": leads_by_country,
        "records": len(entries),
        "records_by_type": dict(Counter(e.record.record_type for e in entries)),
        "records_by_verification": dict(Counter(e.meta.verification_status.value for e in entries)),
    }
    (DATA / "stats.json").write_text(json.dumps(stats, indent=1))
    print(f"ok: {len(entries)} records valid, {stats['leads']} leads, {len(matched)} leads extracted")


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "sync"
    if cmd == "next":
        print(json.dumps(next_leads(int(sys.argv[2]) if len(sys.argv) > 2 else 10), ensure_ascii=False, indent=1))
    elif cmd == "sync":
        sync()
    elif cmd == "check":
        print(f"ok: {len(validate())} records valid")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
