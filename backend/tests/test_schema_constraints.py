"""The database itself refuses guessed or unattributed facts."""
from datetime import date

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from ggo.models import (AdmissionCycle, Country, Deadline, Fee, Institution, Programme, Scholarship,
                        ScholarshipLink)
from ggo.vocab import DeadlineType, DegreeLevel, FeeType, IntakeTerm, ProviderCategory, ValueStatus


@pytest.fixture
def cycle(db):
    c = Country(iso2="XX", name="Demo Country")
    inst = Institution(name="Demo University", country=c, is_demo=True)
    prog = Programme(institution=inst, title_published="MSc Demo", degree_level=DegreeLevel.masters, is_demo=True)
    cyc = AdmissionCycle(programme=prog, intake_year=2027, intake_term=IntakeTerm.fall, is_demo=True)
    db.add(cyc)
    db.commit()
    return cyc


def fails(db, obj):
    db.add(obj)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_defaults_are_unknown_not_guessed(db, cycle):
    assert cycle.start_date_status == ValueStatus.not_announced
    assert cycle.application_status == "not_yet_announced"
    assert cycle.verification_status == "unverified_discovery"
    assert cycle.funding_type == "unknown"


def test_deadline_value_must_match_status(db, cycle):
    db.add(Deadline(admission_cycle_id=cycle.id, deadline_type=DeadlineType.application))
    db.commit()  # not announced, no date: fine
    fails(db, Deadline(admission_cycle_id=cycle.id, deadline_type=DeadlineType.application,
                       deadline_date=date(2027, 1, 15), value_status=ValueStatus.not_announced))
    fails(db, Deadline(admission_cycle_id=cycle.id, deadline_type=DeadlineType.application,
                       value_status=ValueStatus.confirmed))


def test_estimated_deadline_needs_reasoning(db, cycle):
    fails(db, Deadline(admission_cycle_id=cycle.id, deadline_type=DeadlineType.priority,
                       deadline_date=date(2027, 1, 15), value_status=ValueStatus.estimated))


def test_deadline_has_exactly_one_owner(db, cycle):
    s = Scholarship(name="Demo", provider_name="Demo", provider_category=ProviderCategory.other, is_demo=True)
    db.add(s)
    db.commit()
    fails(db, Deadline(admission_cycle_id=cycle.id, scholarship_id=s.id, deadline_type=DeadlineType.final))
    fails(db, Deadline(deadline_type=DeadlineType.final))


def test_fee_amount_needs_currency(db, cycle):
    fails(db, Fee(admission_cycle_id=cycle.id, fee_type=FeeType.application, amount=75,
                  value_status=ValueStatus.confirmed))


def test_enum_values_enforced_in_db(db, cycle):
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE admission_cycles SET funding_type = 'probably_funded'"))
        db.commit()
    db.rollback()


def test_scholarship_link_needs_target(db):
    s = Scholarship(name="Demo", provider_name="Demo", provider_category=ProviderCategory.other, is_demo=True)
    db.add(s)
    db.commit()
    fails(db, ScholarshipLink(scholarship_id=s.id, scope="single_programme",
                              evidence_url="https://example.org", evidence_excerpt="x"))
