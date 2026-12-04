from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

pool: ConnectionPool | None = None
HERE = Path(__file__).resolve().parent


def init_db() -> None:
    """Open the connection pool, create tables and load demo data if the database is empty."""
    global pool
    pool = ConnectionPool(settings.DATABASE_URL, min_size=1, max_size=10,
                          kwargs={"row_factory": dict_row}, open=True)
    with pool.connection() as conn:
        conn.execute((HERE / "schema.sql").read_text())
        if settings.SEED_DEMO:
            conn.execute((HERE / "seed.sql").read_text())


def close_db() -> None:
    if pool:
        pool.close()


def get_db():
    """FastAPI dependency: one connection per request, committed at the end, rolled back on error."""
    with pool.connection() as conn:
        yield conn


def rows(conn, sql: str, params=()) -> list[dict]:
    return conn.execute(sql, params).fetchall()


def row(conn, sql: str, params=()) -> dict | None:
    return conn.execute(sql, params).fetchone()
