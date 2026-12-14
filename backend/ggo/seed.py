"""Load reference data (not opportunities). Usage: python -m ggo.seed"""
import csv
from importlib.resources import files

from sqlalchemy.dialects.postgresql import insert

from ggo.db import SessionLocal
from ggo.models import Country


def seed_countries() -> int:
    rows = list(csv.DictReader(files("ggo.data").joinpath("countries.csv").open(encoding="utf-8")))
    with SessionLocal() as db:
        db.execute(insert(Country).values(rows).on_conflict_do_nothing())
        db.commit()
    return len(rows)


if __name__ == "__main__":
    print(f"countries: {seed_countries()} rows ensured")
