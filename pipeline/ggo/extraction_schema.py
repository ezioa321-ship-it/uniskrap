"""Strict schema every extractor (LLM or rule-based) output must pass before it touches the DB.

The model is never the authority: these validators refuse values without evidence, guessed
unknowns, "open" without proof, and "fully funded" without the benefits that justify it.
"""
from datetime import date
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

from ggo.vocab import (
    HAS_VALUE,
    ApplicationStatus,
    BenefitType,
    DeadlineType,
    DegreeLevel,
    FeePeriod,
    FundingCertainty,
    FundingType,
    IntakeTerm,
    PositionType,
    ProviderCategory,
    RequirementKind,
    RequirementLevel,
    TriState,
    TuitionCoverage,
    ValueStatus,
)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Evidence(Strict):
    source_url: HttpUrl
    excerpt: str = Field(min_length=3, max_length=2000)  # verbatim text from the source


class Fact(Strict):
    """A value that may legitimately be unknown. Value <=> confirmed/estimated; both need evidence."""
    status: ValueStatus
    evidence: Evidence | None = None
    reasoning: str | None = None  # required for estimates

    def _value(self):
        raise NotImplementedError

    @model_validator(mode="after")
    def _check(self):
        has_value = self._value() is not None
        if has_value != (self.status in HAS_VALUE):
            raise ValueError(f"status '{self.status}' {'forbids' if has_value else 'requires'} a value")
        if has_value and self.evidence is None:
            raise ValueError("a value needs an evidence excerpt")
        if self.status == ValueStatus.estimated and not self.reasoning:
            raise ValueError("an estimate needs reasoning")
        return self


class DateFact(Fact):
    value: date | None = None

    def _value(self):
        return self.value


class MoneyFact(Fact):
    amount: Decimal | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")  # as published, never converted
    period: FeePeriod | None = None

    def _value(self):
        return self.amount

    @model_validator(mode="after")
    def _currency(self):
        if self.amount is not None and self.currency is None:
            raise ValueError("an amount needs its original currency")
        return self


class TextFact(Fact):
    """Free text as published, e.g. a programme duration of "2 years (120 ECTS)"."""
    value: str | None = None

    def _value(self):
        return self.value


NOT_ANNOUNCED = DateFact(status=ValueStatus.not_announced)
NOT_SPECIFIED_TEXT = TextFact(status=ValueStatus.not_specified)
NOT_SPECIFIED_MONEY = MoneyFact(status=ValueStatus.not_specified)


class ExtractedDeadline(DateFact):
    deadline_type: DeadlineType
    applies_to: str | None = None
    timezone: str | None = None
    label_published: str | None = None

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        if v is not None:
            try:
                ZoneInfo(v)
            except (ZoneInfoNotFoundError, ValueError):
                raise ValueError(f"unknown IANA timezone: {v}")
        return v


class ExtractedRequirement(Strict):
    kind: RequirementKind
    name: str = Field(min_length=1)
    level: RequirementLevel = RequirementLevel.not_specified
    min_value: str | None = None  # exact text; no grade conversion
    sub_scores: dict[str, str] | None = None
    quantity: int | None = Field(default=None, ge=0)
    details: str | None = None
    evidence: Evidence | None = None

    @model_validator(mode="after")
    def _threshold_evidence(self):
        if self.min_value is not None and self.evidence is None:
            raise ValueError("a threshold needs an evidence excerpt")
        return self


class StatusClaim(Strict):
    status: ApplicationStatus = ApplicationStatus.not_yet_announced
    evidence: Evidence | None = None

    @model_validator(mode="after")
    def _open_needs_proof(self):
        if self.status in (ApplicationStatus.open, ApplicationStatus.rolling, ApplicationStatus.closed) and not self.evidence:
            raise ValueError(f"status '{self.status}' needs an evidence excerpt")
        return self


class FundingClaim(Strict):
    funding_type: FundingType = FundingType.unknown
    certainty: FundingCertainty = FundingCertainty.not_specified
    separate_application: TriState = TriState.unknown
    summary: str | None = None
    evidence: Evidence | None = None

    @model_validator(mode="after")
    def _evidence(self):
        if self.funding_type not in (FundingType.unknown, FundingType.self_funded) and not self.evidence:
            raise ValueError(f"funding '{self.funding_type}' needs an evidence excerpt")
        return self


class _Record(Strict):
    official_source_url: HttpUrl
    intake_year: int | None = Field(default=None, ge=2000, le=2100)
    application_status: StatusClaim = StatusClaim()
    deadlines: list[ExtractedDeadline] = []
    requirements: list[ExtractedRequirement] = []
    international_eligible: TriState = TriState.unknown
    subjects: list[str] = []  # slugs from site/data/subjects.json
    duration: TextFact = NOT_SPECIFIED_TEXT
    confidence: float = Field(ge=0, le=1)


class ExtractedAdmission(_Record):
    record_type: Literal["admission"] = "admission"
    institution: str = Field(min_length=2)
    department: str | None = None
    country: str = Field(min_length=2)
    programme_title: str = Field(min_length=2)  # exactly as published
    degree_level: DegreeLevel
    degree_type: str | None = None
    intake_year: int = Field(ge=2000, le=2100)
    intake_term: IntakeTerm
    start_date: DateFact = NOT_ANNOUNCED
    opening_date: DateFact = NOT_ANNOUNCED
    application_fee: MoneyFact = NOT_SPECIFIED_MONEY
    tuition: list[MoneyFact] = []
    funding: FundingClaim = FundingClaim()
    application_portal_url: HttpUrl | None = None


class ExtractedBenefit(Strict):
    benefit_type: BenefitType
    coverage: TuitionCoverage | None = None  # tuition only
    money: MoneyFact = NOT_SPECIFIED_MONEY
    details: str | None = None
    evidence: Evidence


class ExtractedScholarship(_Record):
    record_type: Literal["scholarship"] = "scholarship"
    name: str = Field(min_length=2)
    provider_name: str = Field(min_length=2)
    provider_category: ProviderCategory
    host_country: str | None = None
    degree_levels: list[DegreeLevel] = []
    funding: FundingClaim = FundingClaim()
    benefits: list[ExtractedBenefit] = []
    eligible_nationalities: list[str] = []  # ISO2, only when the provider lists them
    excluded_nationalities: list[str] = []
    separate_application: TriState = TriState.unknown
    admission_required_first: TriState = TriState.unknown

    @model_validator(mode="after")
    def _fully_funded_is_earned(self):
        # Conservative rule: "fully funded" needs evidence of full tuition AND a living stipend.
        if self.funding.funding_type == FundingType.fully_funded:
            kinds = {b.benefit_type for b in self.benefits}
            full_tuition = any(b.benefit_type == BenefitType.tuition and b.coverage == TuitionCoverage.full
                               for b in self.benefits)
            if not (full_tuition and BenefitType.stipend in kinds):
                raise ValueError("'fully_funded' requires evidenced full tuition and stipend benefits")
        return self


class ExtractedResearchPosition(_Record):
    record_type: Literal["research_position"] = "research_position"
    title: str = Field(min_length=2)
    institution: str | None = None
    country: str | None = None
    degree_level: DegreeLevel
    position_type: PositionType
    linked_to_enrolment: TriState
    enrolment_evidence: Evidence | None = None
    supervisor_name: str | None = None
    research_group: str | None = None
    funding: FundingClaim = FundingClaim()
    benefits: list[ExtractedBenefit] = []  # salary / stipend, tuition, travel ...
    employment_contract: TriState = TriState.unknown  # yes = salaried employee, no = studentship / scholarship
    employment_evidence: Evidence | None = None
    start_date: DateFact = NOT_ANNOUNCED
    research_topics: list[str] = []  # as published
    skills: list[str] = []  # required or desired skills, as published
    contact_url: HttpUrl | None = None

    @model_validator(mode="after")
    def _is_a_degree_opportunity(self):
        # An ordinary job is not a PhD opportunity unless the ad ties it to enrolment.
        if self.linked_to_enrolment != TriState.yes or self.enrolment_evidence is None:
            raise ValueError("research positions must be evidenced as linked to degree enrolment")
        if self.employment_contract != TriState.unknown and self.employment_evidence is None:
            raise ValueError("employment contract yes/no needs an evidence excerpt")
        return self
