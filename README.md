# Global Graduate Opportunities (GGO)

Discovers, extracts, verifies and tracks Master's/PhD admissions, funded research positions
and scholarships (2027 intake onward). Architecture, ERD, roadmap and open questions are in [docs/PLAN.md](docs/PLAN.md).

**Current stage:** foundation + source registry (no crawling yet: the database holds no opportunities,
and nothing has been crawled or verified).

## Run locally

Requires Python 3.12+ and PostgreSQL 16 (or Docker).

```bash
docker compose up -d db
```

```bash
cd backend && pip install -e '.[dev]'
```

```bash
alembic upgrade head && python -m ggo.seed
```

```bash
GGO_ADMIN_TOKEN=change-me uvicorn ggo.api.main:app --reload
```

API docs: http://localhost:8000/docs. Admin endpoints (`/api/admin/*`) need `Authorization: Bearer $GGO_ADMIN_TOKEN`
and are disabled when the variable is unset.

| Variable | Default |
|---|---|
| `GGO_DATABASE_URL` | `postgresql+psycopg://ggo:ggo@localhost:5432/ggo` |
| `GGO_ADMIN_TOKEN` | empty (admin disabled) |

## Test

Tests run the real Alembic migration against a separate database (default `ggo_test`, same credentials):

```bash
cd backend && python -m pytest
```
