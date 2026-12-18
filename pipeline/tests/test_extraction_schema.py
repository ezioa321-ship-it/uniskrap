from datetime import date

import pytest
from pydantic import ValidationError

from ggo.extraction_schema import (DateFact, ExtractedAdmission, ExtractedDeadline, ExtractedResearchPosition,
                                   ExtractedScholarship, MoneyFact)

EV = {"source_url": "https://example.edu/p", "excerpt": "Applications close 15 January 2027."}


def test_unknown_date_cannot_carry_value():
    with pytest.raises(ValidationError):
        DateFact(status="not_announced", value=date(2027, 1, 15))


def test_confirmed_date_needs_value_and_evidence():
    with pytest.raises(ValidationError):
        DateFact(status="confirmed")
    with pytest.raises(ValidationError):
        DateFact(status="confirmed", value=date(2027, 1, 15))
    assert DateFact(status="confirmed", value=date(2027, 1, 15), evidence=EV).value == date(2027, 1, 15)


def test_estimate_needs_reasoning():
    with pytest.raises(ValidationError):
        DateFact(status="estimated", value=date(2027, 1, 15), evidence=EV)
    DateFact(status="estimated", value=date(2027, 1, 15), evidence=EV, reasoning="2026 cycle used same date")


def test_money_keeps_original_currency():
    with pytest.raises(ValidationError):
        MoneyFact(status="confirmed", amount=75, evidence=EV)
    with pytest.raises(ValidationError):
        MoneyFact(status="confirmed", amount=75, currency="eur", evidence=EV)
    with pytest.raises(ValidationError):
        MoneyFact(status="confirmed", amount=-1, currency="EUR", evidence=EV)
    assert MoneyFact(status="confirmed", amount="75.00", currency="EUR", evidence=EV).currency == "EUR"


def test_deadline_timezone_must_be_real():
    kw = dict(status="confirmed", value=date(2027, 1, 15), evidence=EV, deadline_type="application")
    assert ExtractedDeadline(**kw, timezone="Europe/Berlin").timezone == "Europe/Berlin"
    with pytest.raises(ValidationError):
        ExtractedDeadline(**kw, timezone="Mars/Olympus")


def admission(**over):
    base = dict(institution="Example University", country="Example Country", programme_title="MSc Food Science",
                degree_level="masters", intake_year=2027, intake_term="fall",
                official_source_url="https://example.edu/p", confidence=0.6)
    return ExtractedAdmission(**(base | over))


def test_minimal_admission_defaults_to_unknowns():
    a = admission()
    assert a.start_date.status == "not_announced" and a.start_date.value is None
    assert a.application_status.status == "not_yet_announced"
    assert a.funding.funding_type == "unknown"
    assert a.international_eligible == "unknown"


def test_open_status_and_funding_need_proof():
    with pytest.raises(ValidationError):
        admission(application_status={"status": "open"})
    with pytest.raises(ValidationError):
        admission(funding={"funding_type": "fully_funded"})
    assert admission(application_status={"status": "open", "evidence": EV}).application_status.status == "open"


def test_hallucinated_fields_rejected():
    with pytest.raises(ValidationError):
        admission(acceptance_rate="12%")


def scholarship(**over):
    base = dict(name="Example Scholarship", provider_name="Example Foundation", provider_category="foundation",
                official_source_url="https://example.org/s", confidence=0.7)
    return ExtractedScholarship(**(base | over))


def test_fully_funded_must_be_earned():
    ff = {"funding_type": "fully_funded", "evidence": EV}
    tuition = {"benefit_type": "tuition", "coverage": "full", "evidence": EV}
    stipend = {"benefit_type": "stipend", "evidence": EV,
               "money": {"status": "confirmed", "amount": 1300, "currency": "EUR", "period": "per_month",
                         "evidence": EV}}
    with pytest.raises(ValidationError):
        scholarship(funding=ff)
    with pytest.raises(ValidationError):
        scholarship(funding=ff, benefits=[tuition])
    assert scholarship(funding=ff, benefits=[tuition, stipend]).funding.funding_type == "fully_funded"


def test_research_position_must_be_tied_to_enrolment():
    base = dict(title="Funded PhD position in food microbiology", degree_level="doctoral",
                position_type="phd_studentship", official_source_url="https://example.edu/v", confidence=0.8)
    with pytest.raises(ValidationError):
        ExtractedResearchPosition(**base, linked_to_enrolment="unknown")
    with pytest.raises(ValidationError):
        ExtractedResearchPosition(**base, linked_to_enrolment="yes")
    ExtractedResearchPosition(**base, linked_to_enrolment="yes", enrolment_evidence=EV)


def test_employment_claim_and_duration_need_evidence():
    base = dict(title="Doctoral researcher in food safety", degree_level="doctoral", position_type="phd_studentship",
                official_source_url="https://example.edu/v", confidence=0.8, linked_to_enrolment="yes", enrolment_evidence=EV)
    with pytest.raises(ValidationError):
        ExtractedResearchPosition(**base, employment_contract="yes")
    ExtractedResearchPosition(**base, employment_contract="yes", employment_evidence=EV)
    with pytest.raises(ValidationError):
        ExtractedResearchPosition(**base, duration={"status": "confirmed", "value": "4 years"})
    assert ExtractedResearchPosition(**base).duration.status == "not_specified"
