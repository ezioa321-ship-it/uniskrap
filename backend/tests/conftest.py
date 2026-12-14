import os

os.environ.setdefault("GGO_DATABASE_URL", "postgresql+psycopg://ggo:ggo@localhost:5432/ggo_test")
os.environ["GGO_ADMIN_TOKEN"] = "test-admin-token"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from ggo import config  # noqa: E402
from ggo.db import Base, SessionLocal, engine  # noqa: E402

config.ADMIN_TOKEN = "test-admin-token"
ALEMBIC = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
ALEMBIC.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "migrations"))


@pytest.fixture(scope="session", autouse=True)
def schema():
    command.downgrade(ALEMBIC, "base")
    command.upgrade(ALEMBIC, "head")  # tests run against the real migration, not create_all
    yield


@pytest.fixture(autouse=True)
def clean():
    yield
    names = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with engine.begin() as c:
        c.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))


@pytest.fixture
def db():
    with SessionLocal() as s:
        yield s


@pytest.fixture
def client():
    from ggo.api.main import app
    return TestClient(app)


@pytest.fixture
def admin():
    return {"Authorization": "Bearer test-admin-token"}
