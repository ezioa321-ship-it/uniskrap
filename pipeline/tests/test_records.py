import pytest
from pydantic import ValidationError

from ggo.records import Entries, Meta, validate

META = dict(id="demo-record", verification_status="partially_verified", extracted_by="claude",
            extracted_at="2026-12-14", last_checked="2026-12-14")


def test_only_a_human_can_officially_verify():
    with pytest.raises(ValidationError):
        Meta(**META | {"verification_status": "officially_verified"})
    Meta(**META | {"verification_status": "officially_verified", "reviewed_by": "reviewer"})


def test_record_type_selects_schema():
    rec = {"record_type": "scholarship", "name": "Demo", "provider_name": "Demo Org", "provider_category": "other",
           "official_source_url": "https://example.org/s", "confidence": 0.5}
    assert Entries.validate_python([{"meta": META, "record": rec}])[0].record.name == "Demo"
    with pytest.raises(ValidationError):
        Entries.validate_python([{"meta": META, "record": rec | {"record_type": "admission"}}])


def test_committed_records_are_valid():
    assert validate()  # the real site/data/records.json
