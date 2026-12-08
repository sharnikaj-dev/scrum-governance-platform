"""Application configuration.

All values can be overridden with environment variables so the project
stays portable across XAMPP / MySQL installs.
"""
import os
from urllib.parse import quote_plus

DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
DB_PORT = int(os.getenv("DB_PORT", "3306"))
DB_USER = os.getenv("DB_USER", "root")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_NAME = os.getenv("DB_NAME", "scrum_governance_db")

DATABASE_URL = (
    f"mysql+pymysql://{quote_plus(DB_USER)}:{quote_plus(DB_PASSWORD)}"
    f"@{DB_HOST}:{DB_PORT}/{DB_NAME}?charset=utf8mb4"
)

SECRET_KEY = os.getenv("SCRUM_SECRET_KEY", "scrum-governance-local-dev-secret-key-2026")
TOKEN_TTL_HOURS = int(os.getenv("TOKEN_TTL_HOURS", "24"))
DEMO_PASSWORD = os.getenv("DEMO_PASSWORD", "demo123")

HOST = os.getenv("BACKEND_HOST", "127.0.0.1")
PORT = int(os.getenv("BACKEND_PORT", "5001"))
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")
