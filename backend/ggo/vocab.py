"""Controlled vocabularies the business logic depends on.

Admin-editable lists (countries, subjects) live in database tables instead.
"""
from enum import StrEnum


class RecordType(StrEnum):
    admission = "admission"
    scholarship = "scholarship"
    research_position = "research_position"


class DegreeLevel(StrEnum):
    masters = "masters"
    doctoral = "doctoral"
    other_postgraduate = "other_postgraduate"


class VerificationStatus(StrEnum):
    officially_verified = "officially_verified"
    partially_verified = "partially_verified"
    needs_review = "needs_review"
    unverified_discovery = "unverified_discovery"
    expired_closed = "expired_closed"
    withdrawn = "withdrawn"


class ValueStatus(StrEnum):
    """State of a single fact (date, amount, threshold). Only confirmed/estimated carry a value."""
    confirmed = "confirmed"
    estimated = "estimated"  # must carry reasoning and evidence
    not_announced = "not_announced"
    not_specified = "not_specified"
    unable_to_verify = "unable_to_verify"
    not_applicable = "not_applicable"


HAS_VALUE = (ValueStatus.confirmed, ValueStatus.estimated)


class ApplicationStatus(StrEnum):
    open = "open"
    upcoming = "upcoming"
    closed = "closed"
    rolling = "rolling"
    paused = "paused"
    not_yet_announced = "not_yet_announced"


class IntakeTerm(StrEnum):
    spring = "spring"
    summer = "summer"
    fall = "fall"
    winter = "winter"
    other = "other"


class DeadlineType(StrEnum):
    application = "application"
    priority = "priority"
    final = "final"
    funding = "funding"
    scholarship = "scholarship"
    international = "international"
    departmental = "departmental"
    rolling = "rolling"
    other = "other"


class FeeType(StrEnum):
    application = "application"
    tuition = "tuition"
    mandatory_additional = "mandatory_additional"
    living_cost_estimate = "living_cost_estimate"  # only when sourced


class FeePeriod(StrEnum):
    one_time = "one_time"
    per_semester = "per_semester"
    per_year = "per_year"
    per_month = "per_month"
    total_programme = "total_programme"
    other = "other"


class FundingType(StrEnum):
    fully_funded = "fully_funded"
    partially_funded = "partially_funded"
    tuition_waiver = "tuition_waiver"
    stipend_only = "stipend_only"
    assistantship = "assistantship"
    self_funded = "self_funded"
    unknown = "unknown"


class FundingCertainty(StrEnum):
    guaranteed = "guaranteed"
    competitive = "competitive"
    conditional = "conditional"
    not_specified = "not_specified"


class TriState(StrEnum):
    yes = "yes"
    no = "no"
    unknown = "unknown"


class RequirementKind(StrEnum):
    prior_degree = "prior_degree"
    academic_background = "academic_background"
    min_grade = "min_grade"
    prerequisite = "prerequisite"
    work_experience = "work_experience"
    research_experience = "research_experience"
    supervisor_contact = "supervisor_contact"
    standardized_test = "standardized_test"  # GRE, GMAT
    english_test = "english_test"
    other_language = "other_language"
    age_limit = "age_limit"
    document = "document"
    other = "other"


class RequirementLevel(StrEnum):
    required = "required"
    optional = "optional"
    not_required = "not_required"
    not_specified = "not_specified"


class ProviderCategory(StrEnum):
    government = "government"
    university = "university"
    foundation = "foundation"
    company = "company"
    charity = "charity"
    other = "other"


class TuitionCoverage(StrEnum):
    full = "full"
    partial = "partial"
    fixed_amount = "fixed_amount"
    none = "none"
    not_specified = "not_specified"


class BenefitType(StrEnum):
    tuition = "tuition"
    stipend = "stipend"
    accommodation = "accommodation"
    travel = "travel"
    health_insurance = "health_insurance"
    research_allowance = "research_allowance"
    relocation = "relocation"
    other = "other"


class NationalityRule(StrEnum):
    allowed = "allowed"
    excluded = "excluded"


class LinkScope(StrEnum):
    single_programme = "single_programme"
    institution_wide = "institution_wide"
    multi_institution = "multi_institution"
    independent = "independent"
    research_position = "research_position"


class PositionType(StrEnum):
    phd_studentship = "phd_studentship"
    research_masters = "research_masters"
    graduate_research_assistantship = "graduate_research_assistantship"
    graduate_teaching_assistantship = "graduate_teaching_assistantship"
    other = "other"


class SourceCategory(StrEnum):
    university_admissions = "university_admissions"
    graduate_school = "graduate_school"
    department = "department"
    programme_page = "programme_page"
    financial_aid = "financial_aid"
    government_portal = "government_portal"
    research_council = "research_council"
    research_institute = "research_institute"
    research_group = "research_group"
    vacancy_board = "vacancy_board"
    secondary = "secondary"  # discovery lead only, never verification


class CrawlMethod(StrEnum):
    api = "api"
    rss = "rss"
    sitemap = "sitemap"
    html = "html"
    playwright = "playwright"
    pdf = "pdf"
    manual = "manual"


class EvidenceState(StrEnum):
    verified = "verified"
    unverified = "unverified"
    conflict = "conflict"
