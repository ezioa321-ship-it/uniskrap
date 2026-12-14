"""Core relational model. See docs/PLAN.md for the ERD and data dictionary.

Facts that may be missing (dates, amounts) are stored as value + ValueStatus, and the
database refuses a value without a confirmed/estimated status (and vice versa), so an
unknown can never silently become a guessed number.
"""
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Table,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql.naming import conv

from ggo.db import Base
from ggo.vocab import (
    ApplicationStatus,
    BenefitType,
    CrawlMethod,
    DeadlineType,
    DegreeLevel,
    EvidenceState,
    FeePeriod,
    FeeType,
    FundingCertainty,
    FundingType,
    IntakeTerm,
    LinkScope,
    NationalityRule,
    PositionType,
    ProviderCategory,
    RecordType,
    RequirementKind,
    RequirementLevel,
    SourceCategory,
    TriState,
    TuitionCoverage,
    ValueStatus,
    VerificationStatus,
)


def E(enum_cls):
    """Enum stored as VARCHAR with a CHECK constraint (portable, easy to extend by migration)."""
    return Enum(enum_cls, native_enum=False, create_constraint=True, length=40, name=None,
                values_callable=lambda e: [m.value for m in e])


def tri(**kw):
    return mapped_column(E(TriState), default=TriState.unknown, server_default="unknown", **kw)


def created_at():
    return mapped_column(DateTime(timezone=True), server_default=func.now())


def owner_check(table: str) -> CheckConstraint:
    """Exactly one of the three owner FKs is set."""
    return CheckConstraint(
        "num_nonnulls(admission_cycle_id, scholarship_id, research_position_id) = 1",
        name=conv(f"ck_{table}_one_owner"),
    )


def value_check(table: str, col: str) -> CheckConstraint:
    return CheckConstraint(
        f"(value_status IN ('confirmed', 'estimated')) = ({col} IS NOT NULL)",
        name=conv(f"ck_{table}_value_matches_status"),
    )


class OwnerMixin:
    """Child rows (deadlines, fees, requirements) belong to exactly one opportunity."""
    admission_cycle_id: Mapped[int | None] = mapped_column(ForeignKey("admission_cycles.id", ondelete="CASCADE"), index=True)
    scholarship_id: Mapped[int | None] = mapped_column(ForeignKey("scholarships.id", ondelete="CASCADE"), index=True)
    research_position_id: Mapped[int | None] = mapped_column(ForeignKey("research_positions.id", ondelete="CASCADE"), index=True)


class VerifiedRecordMixin:
    """Record-level trust metadata. Field-level evidence lives in field_evidence."""
    official_source_url: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[VerificationStatus] = mapped_column(
        E(VerificationStatus), default=VerificationStatus.unverified_discovery,
        server_default="unverified_discovery", index=True)
    confidence: Mapped[float | None] = mapped_column(Float)
    reviewer_notes: Mapped[str | None] = mapped_column(Text)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    discovered_at: Mapped[datetime] = created_at()
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------------------------------------------------------------- reference data

class Country(Base):
    __tablename__ = "countries"
    id: Mapped[int] = mapped_column(primary_key=True)
    iso2: Mapped[str] = mapped_column(String(2), unique=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    region: Mapped[str | None] = mapped_column(String(80))


class Subject(Base):
    """Editable, hierarchical subject taxonomy."""
    __tablename__ = "subjects"
    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("subjects.id"))


programme_subjects = Table(
    "programme_subjects", Base.metadata,
    Column("programme_id", ForeignKey("programmes.id", ondelete="CASCADE"), primary_key=True),
    Column("subject_id", ForeignKey("subjects.id", ondelete="CASCADE"), primary_key=True),
)
scholarship_subjects = Table(
    "scholarship_subjects", Base.metadata,
    Column("scholarship_id", ForeignKey("scholarships.id", ondelete="CASCADE"), primary_key=True),
    Column("subject_id", ForeignKey("subjects.id", ondelete="CASCADE"), primary_key=True),
)
research_position_subjects = Table(
    "research_position_subjects", Base.metadata,
    Column("research_position_id", ForeignKey("research_positions.id", ondelete="CASCADE"), primary_key=True),
    Column("subject_id", ForeignKey("subjects.id", ondelete="CASCADE"), primary_key=True),
)


# ---------------------------------------------------------------- institutions & programmes

class Institution(Base):
    __tablename__ = "institutions"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    country_id: Mapped[int] = mapped_column(ForeignKey("countries.id"), index=True)
    city: Mapped[str | None] = mapped_column(String(120))
    official_domain: Mapped[str | None] = mapped_column(String(200), unique=True)
    website_url: Mapped[str | None] = mapped_column(Text)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    country: Mapped[Country] = relationship()


class Department(Base):
    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("institution_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(300))
    url: Mapped[str | None] = mapped_column(Text)


class Programme(Base):
    __tablename__ = "programmes"
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id", ondelete="CASCADE"), index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    title_published: Mapped[str] = mapped_column(String(400))  # exactly as on the source
    title_normalized: Mapped[str | None] = mapped_column(String(400), index=True)  # for dedupe only
    degree_level: Mapped[DegreeLevel] = mapped_column(E(DegreeLevel), index=True)
    degree_type: Mapped[str | None] = mapped_column(String(40))  # MSc, MA, MRes, PhD, DPhil...
    specialization: Mapped[str | None] = mapped_column(String(300))
    teaching_language: Mapped[str | None] = mapped_column(String(80))
    study_mode: Mapped[str | None] = mapped_column(String(40))  # coursework / research / mixed
    attendance: Mapped[str | None] = mapped_column(String(40))  # full_time / part_time / both
    duration_text: Mapped[str | None] = mapped_column(String(120))
    campus: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(120))
    programme_url: Mapped[str | None] = mapped_column(Text)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    institution: Mapped[Institution] = relationship()
    subjects: Mapped[list[Subject]] = relationship(secondary=programme_subjects)
    cycles: Mapped[list["AdmissionCycle"]] = relationship(back_populates="programme")


class AdmissionCycle(VerifiedRecordMixin, Base):
    """The admission opportunity: one programme, one intake."""
    __tablename__ = "admission_cycles"
    __table_args__ = (
        UniqueConstraint("programme_id", "intake_year", "intake_term"),
        CheckConstraint("(start_date_status IN ('confirmed','estimated')) = (start_date IS NOT NULL)",
                        name=conv("ck_admission_cycles_start_date_matches_status")),
        CheckConstraint("(opening_date_status IN ('confirmed','estimated')) = (opening_date IS NOT NULL)",
                        name=conv("ck_admission_cycles_opening_date_matches_status")),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    programme_id: Mapped[int] = mapped_column(ForeignKey("programmes.id", ondelete="CASCADE"), index=True)
    intake_year: Mapped[int] = mapped_column(Integer, index=True)
    intake_term: Mapped[IntakeTerm] = mapped_column(E(IntakeTerm))
    intake_term_local: Mapped[str | None] = mapped_column(String(80))  # e.g. "Wintersemester"
    start_date: Mapped[date | None] = mapped_column(Date)
    start_date_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus), default=ValueStatus.not_announced)
    opening_date: Mapped[date | None] = mapped_column(Date)
    opening_date_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus), default=ValueStatus.not_announced)
    application_status: Mapped[ApplicationStatus] = mapped_column(
        E(ApplicationStatus), default=ApplicationStatus.not_yet_announced, index=True)
    application_portal_url: Mapped[str | None] = mapped_column(Text)
    international_eligible: Mapped[TriState] = tri()
    international_separate_deadline: Mapped[TriState] = tri()
    scholarship_earlier_deadline: Mapped[TriState] = tri()
    funding_type: Mapped[FundingType] = mapped_column(E(FundingType), default=FundingType.unknown, index=True)
    funding_certainty: Mapped[FundingCertainty] = mapped_column(E(FundingCertainty), default=FundingCertainty.not_specified)
    funding_separate_application: Mapped[TriState] = tri()
    funding_summary: Mapped[str | None] = mapped_column(Text)
    programme: Mapped[Programme] = relationship(back_populates="cycles")
    deadlines: Mapped[list["Deadline"]] = relationship(cascade="all, delete-orphan")
    fees: Mapped[list["Fee"]] = relationship(cascade="all, delete-orphan")
    requirements: Mapped[list["Requirement"]] = relationship(cascade="all, delete-orphan")


# ---------------------------------------------------------------- scholarships

class Scholarship(VerifiedRecordMixin, Base):
    __tablename__ = "scholarships"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(400))
    provider_name: Mapped[str] = mapped_column(String(300))
    provider_category: Mapped[ProviderCategory] = mapped_column(E(ProviderCategory))
    country_id: Mapped[int | None] = mapped_column(ForeignKey("countries.id"), index=True)  # host country; null = multi
    description: Mapped[str | None] = mapped_column(Text)
    application_portal_url: Mapped[str | None] = mapped_column(Text)
    degree_levels: Mapped[list[str]] = mapped_column(ARRAY(String(40)), default=list, server_default="{}")
    intake_year: Mapped[int | None] = mapped_column(Integer, index=True)
    academic_year_text: Mapped[str | None] = mapped_column(String(80))
    funding_type: Mapped[FundingType] = mapped_column(E(FundingType), default=FundingType.unknown, index=True)
    tuition_coverage: Mapped[TuitionCoverage] = mapped_column(E(TuitionCoverage), default=TuitionCoverage.not_specified)
    funding_certainty: Mapped[FundingCertainty] = mapped_column(E(FundingCertainty), default=FundingCertainty.not_specified)
    application_status: Mapped[ApplicationStatus] = mapped_column(
        E(ApplicationStatus), default=ApplicationStatus.not_yet_announced, index=True)
    separate_application: Mapped[TriState] = tri()
    integrated_with_admission: Mapped[TriState] = tri()
    admission_required_first: Mapped[TriState] = tri()
    international_eligible: Mapped[TriState] = tri()
    # Nationality: 'unknown' until rules are captured; rows in scholarship_nationality_rules give detail.
    nationality_scope: Mapped[str] = mapped_column(String(40), default="unknown", server_default="unknown")
    interview_required: Mapped[TriState] = tri()
    nomination_required: Mapped[TriState] = tri()
    local_authority_process: Mapped[str | None] = mapped_column(Text)
    concurrent_funding_rules: Mapped[str | None] = mapped_column(Text)
    renewal_conditions: Mapped[str | None] = mapped_column(Text)
    selection_process: Mapped[str | None] = mapped_column(Text)
    notification_text: Mapped[str | None] = mapped_column(Text)
    country: Mapped[Country | None] = relationship()
    subjects: Mapped[list[Subject]] = relationship(secondary=scholarship_subjects)
    benefits: Mapped[list["ScholarshipBenefit"]] = relationship(cascade="all, delete-orphan")
    nationality_rules: Mapped[list["ScholarshipNationalityRule"]] = relationship(cascade="all, delete-orphan")
    deadlines: Mapped[list["Deadline"]] = relationship(cascade="all, delete-orphan")
    fees: Mapped[list["Fee"]] = relationship(cascade="all, delete-orphan")
    requirements: Mapped[list["Requirement"]] = relationship(cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("nationality_scope IN ('all_international','listed_only','all_except_listed','unknown')",
                        name=conv("ck_scholarships_nationality_scope_values")),
    )


class ScholarshipBenefit(Base):
    """What is actually covered. 'Fully funded' is never shown without these rows."""
    __tablename__ = "scholarship_benefits"
    __table_args__ = (value_check("scholarship_benefits", "amount"),
                      CheckConstraint("amount IS NULL OR currency IS NOT NULL",
                                      name=conv("ck_scholarship_benefits_currency_with_amount")))
    id: Mapped[int] = mapped_column(primary_key=True)
    scholarship_id: Mapped[int] = mapped_column(ForeignKey("scholarships.id", ondelete="CASCADE"), index=True)
    benefit_type: Mapped[BenefitType] = mapped_column(E(BenefitType))
    amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str | None] = mapped_column(String(3))  # ISO 4217 as published; never converted
    period: Mapped[FeePeriod | None] = mapped_column(E(FeePeriod))
    duration_text: Mapped[str | None] = mapped_column(String(200))
    value_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus), default=ValueStatus.not_specified)
    details: Mapped[str | None] = mapped_column(Text)  # exact wording of coverage


class ScholarshipNationalityRule(Base):
    __tablename__ = "scholarship_nationality_rules"
    __table_args__ = (UniqueConstraint("scholarship_id", "country_id", "rule"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    scholarship_id: Mapped[int] = mapped_column(ForeignKey("scholarships.id", ondelete="CASCADE"), index=True)
    country_id: Mapped[int] = mapped_column(ForeignKey("countries.id"))
    rule: Mapped[NationalityRule] = mapped_column(E(NationalityRule))
    applies_to_residence: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    evidence_excerpt: Mapped[str | None] = mapped_column(Text)


class ScholarshipLink(Base):
    """Scholarship <-> institution/programme/position. Evidence is mandatory: no links by guesswork."""
    __tablename__ = "scholarship_links"
    __table_args__ = (
        CheckConstraint("num_nonnulls(institution_id, programme_id, research_position_id) >= 1 OR scope = 'independent'",
                        name=conv("ck_scholarship_links_has_target")),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    scholarship_id: Mapped[int] = mapped_column(ForeignKey("scholarships.id", ondelete="CASCADE"), index=True)
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("institutions.id", ondelete="CASCADE"), index=True)
    programme_id: Mapped[int | None] = mapped_column(ForeignKey("programmes.id", ondelete="CASCADE"), index=True)
    research_position_id: Mapped[int | None] = mapped_column(ForeignKey("research_positions.id", ondelete="CASCADE"))
    scope: Mapped[LinkScope] = mapped_column(E(LinkScope))
    evidence_url: Mapped[str] = mapped_column(Text)
    evidence_excerpt: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at()


# ---------------------------------------------------------------- research positions

class ResearchPosition(VerifiedRecordMixin, Base):
    """Funded PhD / research-master's vacancies. Only enrolment-linked positions count as degree opportunities."""
    __tablename__ = "research_positions"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(400))
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("institutions.id", ondelete="SET NULL"), index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    degree_level: Mapped[DegreeLevel] = mapped_column(E(DegreeLevel), index=True)
    position_type: Mapped[PositionType] = mapped_column(E(PositionType))
    linked_to_enrolment: Mapped[TriState] = tri()
    supervisor_name: Mapped[str | None] = mapped_column(String(200))  # shortcut: no supervisors table until Phase 6 discovery
    research_group: Mapped[str | None] = mapped_column(String(300))
    research_group_url: Mapped[str | None] = mapped_column(Text)
    project_description: Mapped[str | None] = mapped_column(Text)
    intake_year: Mapped[int | None] = mapped_column(Integer, index=True)
    application_status: Mapped[ApplicationStatus] = mapped_column(
        E(ApplicationStatus), default=ApplicationStatus.not_yet_announced, index=True)
    application_portal_url: Mapped[str | None] = mapped_column(Text)
    funding_type: Mapped[FundingType] = mapped_column(E(FundingType), default=FundingType.unknown)
    funding_summary: Mapped[str | None] = mapped_column(Text)
    international_eligible: Mapped[TriState] = tri()
    subjects: Mapped[list[Subject]] = relationship(secondary=research_position_subjects)
    deadlines: Mapped[list["Deadline"]] = relationship(cascade="all, delete-orphan")
    fees: Mapped[list["Fee"]] = relationship(cascade="all, delete-orphan")
    requirements: Mapped[list["Requirement"]] = relationship(cascade="all, delete-orphan")


# ---------------------------------------------------------------- shared facts

class Deadline(OwnerMixin, Base):
    __tablename__ = "deadlines"
    __table_args__ = (
        owner_check("deadlines"),
        value_check("deadlines", "deadline_date"),
        CheckConstraint("value_status <> 'estimated' OR estimate_reasoning IS NOT NULL",
                        name=conv("ck_deadlines_estimate_has_reasoning")),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    deadline_type: Mapped[DeadlineType] = mapped_column(E(DeadlineType))
    deadline_date: Mapped[date | None] = mapped_column(Date, index=True)
    deadline_time: Mapped[time | None] = mapped_column(Time)
    timezone: Mapped[str | None] = mapped_column(String(60))  # IANA name as published, e.g. Europe/Berlin
    value_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus), default=ValueStatus.not_announced)
    applies_to: Mapped[str | None] = mapped_column(String(300))  # e.g. "non-EU applicants"
    estimate_reasoning: Mapped[str | None] = mapped_column(Text)
    label_published: Mapped[str | None] = mapped_column(String(300))


class Fee(OwnerMixin, Base):
    __tablename__ = "fees"
    __table_args__ = (
        owner_check("fees"),
        value_check("fees", "amount"),
        CheckConstraint("amount IS NULL OR currency IS NOT NULL", name=conv("ck_fees_currency_with_amount")),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    fee_type: Mapped[FeeType] = mapped_column(E(FeeType))
    amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str | None] = mapped_column(String(3))
    period: Mapped[FeePeriod | None] = mapped_column(E(FeePeriod))
    value_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus), default=ValueStatus.not_specified)
    applies_to: Mapped[str | None] = mapped_column(String(300))
    waiver_available: Mapped[TriState] = tri()
    waiver_conditions: Mapped[str | None] = mapped_column(Text)


class Requirement(OwnerMixin, Base):
    """Eligibility, admission requirement or required document. Thresholds kept as published text."""
    __tablename__ = "requirements"
    __table_args__ = (owner_check("requirements"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[RequirementKind] = mapped_column(E(RequirementKind), index=True)
    name: Mapped[str] = mapped_column(String(200))  # "IELTS Academic", "Recommendation letters"
    level: Mapped[RequirementLevel] = mapped_column(E(RequirementLevel), default=RequirementLevel.not_specified)
    min_value: Mapped[str | None] = mapped_column(String(100))  # exact threshold, e.g. "6.5", "2:1", "3.0/4.0"
    sub_scores: Mapped[dict | None] = mapped_column(JSONB)
    quantity: Mapped[int | None] = mapped_column(Integer)  # e.g. number of references
    details: Mapped[str | None] = mapped_column(Text)  # exact wording, word limits, formats, waivers


# ---------------------------------------------------------------- sources & provenance

class Source(Base):
    """Configurable source registry entry."""
    __tablename__ = "sources"
    __table_args__ = (CheckConstraint("priority BETWEEN 1 AND 5", name=conv("ck_sources_priority_range")),
                      CheckConstraint("crawl_frequency_hours > 0", name=conv("ck_sources_frequency_positive")))
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    url: Mapped[str] = mapped_column(Text, unique=True)
    official_domain: Mapped[str] = mapped_column(String(200), index=True)
    country_id: Mapped[int | None] = mapped_column(ForeignKey("countries.id"), index=True)
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("institutions.id", ondelete="SET NULL"))
    category: Mapped[SourceCategory] = mapped_column(E(SourceCategory))
    is_official: Mapped[bool] = mapped_column(Boolean)
    crawl_method: Mapped[CrawlMethod] = mapped_column(E(CrawlMethod))
    priority: Mapped[int] = mapped_column(Integer, default=3)  # 1 = highest
    crawl_frequency_hours: Mapped[int] = mapped_column(Integer, default=168)
    access_restrictions: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    paused_reason: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    last_crawled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class SourceSnapshot(Base):
    __tablename__ = "source_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id", ondelete="SET NULL"), index=True)
    url: Mapped[str] = mapped_column(Text, index=True)
    final_url: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime] = created_at()
    http_status: Mapped[int | None] = mapped_column(Integer)
    content_type: Mapped[str | None] = mapped_column(String(120))
    content_hash: Mapped[str | None] = mapped_column(String(64), index=True)  # sha256 of cleaned text
    page_title: Mapped[str | None] = mapped_column(Text)
    text_content: Mapped[str | None] = mapped_column(Text)


class ExtractionRun(Base):
    __tablename__ = "extraction_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("source_snapshots.id", ondelete="SET NULL"), index=True)
    extractor: Mapped[str] = mapped_column(String(120))  # model id or rule-set name
    prompt_version: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="running")
    output: Mapped[dict | None] = mapped_column(JSONB)
    errors: Mapped[list | None] = mapped_column(JSONB)
    started_at: Mapped[datetime] = created_at()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FieldEvidence(Base):
    """Field-level attribution: which source said what, and whether it was verified."""
    __tablename__ = "field_evidence"
    id: Mapped[int] = mapped_column(primary_key=True)
    record_type: Mapped[RecordType] = mapped_column(E(RecordType))
    record_id: Mapped[int] = mapped_column(Integer)
    field_name: Mapped[str] = mapped_column(String(120))
    value_text: Mapped[str | None] = mapped_column(Text)
    value_status: Mapped[ValueStatus] = mapped_column(E(ValueStatus))
    excerpt: Mapped[str | None] = mapped_column(Text)
    source_url: Mapped[str] = mapped_column(Text)
    is_official_source: Mapped[bool] = mapped_column(Boolean)
    snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("source_snapshots.id", ondelete="SET NULL"))
    extraction_run_id: Mapped[int | None] = mapped_column(ForeignKey("extraction_runs.id", ondelete="SET NULL"))
    state: Mapped[EvidenceState] = mapped_column(E(EvidenceState), default=EvidenceState.unverified)
    created_at: Mapped[datetime] = created_at()


class VerificationEvent(Base):
    __tablename__ = "verification_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    record_type: Mapped[RecordType] = mapped_column(E(RecordType))
    record_id: Mapped[int] = mapped_column(Integer)
    field_name: Mapped[str | None] = mapped_column(String(120))  # null = whole record
    from_status: Mapped[str | None] = mapped_column(String(40))
    to_status: Mapped[str] = mapped_column(String(40))
    actor: Mapped[str] = mapped_column(String(120))  # "system:<job>" or reviewer id
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at()


class ChangeLog(Base):
    """Append-only history; values are never overwritten without a row here."""
    __tablename__ = "change_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    record_type: Mapped[RecordType] = mapped_column(E(RecordType))
    record_id: Mapped[int] = mapped_column(Integer)
    field_name: Mapped[str] = mapped_column(String(120))
    old_value: Mapped[dict | list | str | None] = mapped_column(JSONB)
    new_value: Mapped[dict | list | str | None] = mapped_column(JSONB)
    actor: Mapped[str] = mapped_column(String(120))
    extraction_run_id: Mapped[int | None] = mapped_column(ForeignKey("extraction_runs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = created_at()
