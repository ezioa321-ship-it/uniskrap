"""Reference data and source registry: public reads, admin writes."""
from datetime import datetime
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ggo.api.deps import require_admin
from ggo.db import get_session
from ggo.models import Country, Source
from ggo.vocab import CrawlMethod, SourceCategory

router = APIRouter(prefix="/api")
admin = [Depends(require_admin)]
DB = Annotated[Session, Depends(get_session)]


# ---------------------------------------------------------------- countries

class CountryIn(BaseModel):
    iso2: str = Field(pattern=r"^[A-Z]{2}$")
    name: str = Field(min_length=2, max_length=120)
    region: str | None = Field(default=None, max_length=80)


class CountryOut(CountryIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


@router.get("/countries", response_model=list[CountryOut])
def list_countries(db: DB):
    return db.scalars(select(Country).order_by(Country.name)).all()


@router.post("/admin/countries", response_model=CountryOut, status_code=201, dependencies=admin)
def create_country(body: CountryIn, db: DB):
    return _save(db, Country(**body.model_dump()))


# ---------------------------------------------------------------- sources

def host_of(url) -> str:
    return (urlsplit(str(url)).hostname or "").lower()


class SourceBase(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=300)
    category: SourceCategory | None = None
    is_official: bool | None = None
    crawl_method: CrawlMethod | None = None
    country_id: int | None = None
    institution_id: int | None = None
    priority: int | None = Field(default=None, ge=1, le=5)
    crawl_frequency_hours: int | None = Field(default=None, ge=1, le=24 * 365)
    access_restrictions: str | None = None
    notes: str | None = None


class SourceIn(SourceBase):
    name: str = Field(min_length=2, max_length=300)
    url: HttpUrl
    official_domain: str | None = Field(default=None, max_length=200)  # defaults to the URL host
    category: SourceCategory
    is_official: bool
    crawl_method: CrawlMethod = CrawlMethod.html
    priority: int = Field(default=3, ge=1, le=5)
    crawl_frequency_hours: int = Field(default=168, ge=1, le=24 * 365)

    @model_validator(mode="after")
    def _domain_matches(self):
        host = host_of(self.url)
        self.official_domain = (self.official_domain or host).lower().removeprefix("www.")
        if not (host == self.official_domain or host.endswith("." + self.official_domain)):
            raise ValueError(f"url host '{host}' is not within official_domain '{self.official_domain}'")
        if self.category == SourceCategory.secondary and self.is_official:
            raise ValueError("secondary sources are discovery leads and cannot be official")
        return self


class SourcePatch(SourceBase):
    is_active: bool | None = None
    paused_reason: str | None = None


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    url: str
    official_domain: str
    category: SourceCategory
    is_official: bool
    crawl_method: CrawlMethod
    country_id: int | None
    institution_id: int | None
    priority: int
    crawl_frequency_hours: int
    access_restrictions: str | None
    is_active: bool
    paused_reason: str | None
    notes: str | None
    last_crawled_at: datetime | None  # null = never crawled; the UI must say so
    last_success_at: datetime | None
    consecutive_failures: int
    last_error: str | None
    created_at: datetime
    updated_at: datetime


@router.get("/sources", response_model=list[SourceOut])
def list_sources(
    db: DB,
    country_id: int | None = None,
    category: SourceCategory | None = None,
    active: bool | None = None,
    limit: int = Query(default=100, le=500),
    offset: int = Query(default=0, ge=0),
):
    q = select(Source).order_by(Source.priority, Source.name).limit(limit).offset(offset)
    if country_id is not None:
        q = q.where(Source.country_id == country_id)
    if category is not None:
        q = q.where(Source.category == category)
    if active is not None:
        q = q.where(Source.is_active == active)
    return db.scalars(q).all()


@router.get("/sources/{source_id}", response_model=SourceOut)
def get_source(source_id: int, db: DB):
    return _get(db, source_id)


@router.post("/admin/sources", response_model=SourceOut, status_code=201, dependencies=admin)
def create_source(body: SourceIn, db: DB):
    data = body.model_dump()
    data["url"] = str(body.url)
    return _save(db, Source(**data))


@router.patch("/admin/sources/{source_id}", response_model=SourceOut, dependencies=admin)
def update_source(source_id: int, body: SourcePatch, db: DB):
    src = _get(db, source_id)
    changes = body.model_dump(exclude_unset=True)
    if changes.get("is_active") is True:
        changes.setdefault("paused_reason", None)
    if changes.get("is_official") and (changes.get("category") or src.category) == SourceCategory.secondary:
        raise HTTPException(422, "secondary sources cannot be official")
    for k, v in changes.items():
        setattr(src, k, v)
    return _save(db, src)


@router.delete("/admin/sources/{source_id}", status_code=204, dependencies=admin)
def delete_source(source_id: int, db: DB):
    db.delete(_get(db, source_id))
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- helpers

def _get(db: Session, source_id: int) -> Source:
    src = db.get(Source, source_id)
    if src is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "source not found")
    return src


def _save(db: Session, obj):
    db.add(obj)
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, f"conflicts with existing data: {e.orig.diag.message_primary}")
    db.refresh(obj)
    return obj
