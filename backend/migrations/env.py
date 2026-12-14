from logging.config import fileConfig

import sqlalchemy as sa
from alembic import context

import ggo.models  # noqa: F401  (registers tables)
from ggo.db import Base, engine

if context.config.config_file_name:
    fileConfig(context.config.config_file_name)


def render_item(type_, obj, autogen_context):
    # Enums are VARCHAR+CHECK; render without a name so each column gets its own unique check.
    if type_ == "type" and isinstance(obj, sa.Enum) and not obj.native_enum:
        values = ", ".join(repr(v) for v in obj.enums)
        return f"sa.Enum({values}, native_enum=False, create_constraint=True, length={obj.length})"
    return False


with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata,
                      compare_type=True, render_item=render_item)
    with context.begin_transaction():
        context.run_migrations()
