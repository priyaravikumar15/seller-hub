import os
from pathlib import Path

try:  # load backend/.env when running locally
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


class Settings:
    DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://sellerhub:sellerhub@localhost:5432/sellerhub")
    JWT_SECRET = os.getenv("JWT_SECRET", "change-me-in-production-use-a-long-random-secret")
    TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "7"))
    CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    SEED_DEMO = _bool("SEED_DEMO", True)
    UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", Path(__file__).resolve().parent.parent / "uploads"))
    # Public URL of this app, used to build image links that Instagram / WhatsApp can fetch
    PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "http://localhost:8000").rstrip("/")
    GRAPH_API_VERSION = os.getenv("GRAPH_API_VERSION", "v21.0")
    # Folder with the built React app (frontend/dist). Served by FastAPI when present.
    FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"))


settings = Settings()
# Render / Heroku style URLs start with postgres:// which psycopg also accepts, normalise anyway
if settings.DATABASE_URL.startswith("postgres://"):
    settings.DATABASE_URL = "postgresql://" + settings.DATABASE_URL[len("postgres://"):]
