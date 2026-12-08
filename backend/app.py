"""Agile Execution & Scrum Governance System - FastAPI application."""
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import CORS_ORIGINS, HOST, PORT
from db import ping
from routes import (
    analytics_routes,
    auth_routes,
    backlog_routes,
    impediment_routes,
    retro_routes,
    sprint_routes,
)

app = FastAPI(
    title="Agile Execution & Scrum Governance API",
    version="1.0.0",
    description=(
        "Server-enforced Scrum guardrails: Definition of Ready, sprint capacity, "
        "WIP limits with Scrum Master overrides, impediment SLAs, sprint carryover "
        "and delivery analytics."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(part) for part in first.get("loc", []) if part != "body")
    message = first.get("msg", "Invalid request payload.")
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "detail": {
                "code": "VALIDATION_ERROR",
                "message": f"{field}: {message}" if field else message,
                "errors": exc.errors(),
            }
        },
    )


@app.get("/")
def root():
    return {
        "service": "Agile Execution & Scrum Governance API",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health")
def health():
    connected, message = ping()
    return JSONResponse(
        status_code=200 if connected else 503,
        content={
            "status": "healthy" if connected else "database_unavailable",
            "database": message,
            "host": HOST,
            "port": PORT,
        },
    )


app.include_router(auth_routes.router)
app.include_router(backlog_routes.router)
app.include_router(sprint_routes.router)
app.include_router(impediment_routes.router)
app.include_router(retro_routes.router)
app.include_router(analytics_routes.router)
