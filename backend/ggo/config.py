import os

DATABASE_URL = os.environ.get("GGO_DATABASE_URL", "postgresql+psycopg://ggo:ggo@localhost:5432/ggo")
# shortcut: one shared admin token guards admin endpoints; replace with user accounts + roles in Phase 5.
ADMIN_TOKEN = os.environ.get("GGO_ADMIN_TOKEN", "")
