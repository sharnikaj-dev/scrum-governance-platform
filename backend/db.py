"""SQLAlchemy engine + small query helpers used by every route module."""
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from config import DATABASE_URL

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=280,
    future=True,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def fetch_all(db, sql: str, params: dict | None = None) -> list[dict]:
    result = db.execute(text(sql), params or {})
    return [dict(row) for row in result.mappings().all()]


def fetch_one(db, sql: str, params: dict | None = None) -> dict | None:
    result = db.execute(text(sql), params or {})
    row = result.mappings().first()
    return dict(row) if row else None


def execute(db, sql: str, params: dict | None = None):
    """Execute a statement and return lastrowid (INSERT) / rowcount (UPDATE)."""
    result = db.execute(text(sql), params or {})
    return result.lastrowid if result.lastrowid else result.rowcount


def ping() -> tuple[bool, str]:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, "connected"
    except Exception as exc:  # pragma: no cover - diagnostics only
        return False, str(exc)
