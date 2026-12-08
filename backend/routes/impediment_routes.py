"""Impediment logging with dynamic SLA aging."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from db import execute, fetch_all, fetch_one, get_db
from deps import get_current_user
from guardrails import impediment_aging

router = APIRouter(prefix="/api/impediments", tags=["Impediments"])

SEVERITIES = {"Low", "Medium", "Critical"}


class ImpedimentIn(BaseModel):
    item_id: int | None = None
    sprint_id: int | None = None
    description: str
    severity: str = "Medium"


def _enrich(row: dict, now: datetime | None = None) -> dict:
    row.update(impediment_aging(row, now))
    return row


def _base_query() -> str:
    return """
        SELECT i.*, bi.title AS item_title, bi.story_points, bi.status AS item_status,
               s.name AS sprint_name, s.status AS sprint_status,
               u.name AS raised_by_name, u.avatar_initials AS raised_by_initials,
               u.role AS raised_by_role
        FROM impediments i
        LEFT JOIN backlog_items bi ON bi.id = i.item_id
        LEFT JOIN sprints s ON s.id = i.sprint_id
        LEFT JOIN users u ON u.id = i.raised_by
    """


@router.get("")
def list_impediments(
    status_filter: str | None = None,
    status: str | None = None,
    sprint_id: int | None = None,
    item_id: int | None = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    clauses = ["1 = 1"]
    params: dict = {}
    effective_status = status or status_filter
    if effective_status:
        if effective_status not in {"Open", "Resolved"}:
            raise HTTPException(status_code=400, detail={"code": "INVALID_STATUS", "message": "Status must be Open or Resolved."})
        clauses.append("i.status = :status")
        params["status"] = effective_status
    if sprint_id:
        clauses.append("i.sprint_id = :sprint_id")
        params["sprint_id"] = sprint_id
    if item_id:
        clauses.append("i.item_id = :item_id")
        params["item_id"] = item_id
    sql = _base_query() + " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY (i.status = 'Open') DESC, i.created_at ASC"
    now = datetime.now()
    rows = [_enrich(row, now) for row in fetch_all(db, sql, params)]
    open_count = sum(1 for row in rows if row["status"] == "Open")
    breached = sum(1 for row in rows if row["sla_breached"])
    return {
        "impediments": rows,
        "summary": {
            "open": open_count,
            "resolved": sum(1 for row in rows if row["status"] == "Resolved"),
            "sla_breached": breached,
            "sla_hours": 24,
        },
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_impediment(
    payload: ImpedimentIn,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    description = payload.description.strip()
    if not description:
        raise HTTPException(status_code=400, detail={"code": "INVALID_DESCRIPTION", "message": "Describe the blocker."})
    if payload.severity not in SEVERITIES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_SEVERITY", "message": "Severity must be Low, Medium or Critical."})
    if not payload.item_id and not payload.sprint_id:
        raise HTTPException(status_code=400, detail={"code": "TARGET_REQUIRED", "message": "Link the impediment to a story or sprint."})

    item = None
    if payload.item_id:
        item = fetch_one(db, "SELECT id, sprint_id, title FROM backlog_items WHERE id = :id", {"id": payload.item_id})
        if not item:
            raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Story not found."})
    sprint_id = item["sprint_id"] if item and item["sprint_id"] else payload.sprint_id
    if sprint_id and not fetch_one(db, "SELECT id FROM sprints WHERE id = :id", {"id": sprint_id}):
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})

    impediment_id = execute(
        db,
        """
        INSERT INTO impediments (item_id, sprint_id, description, severity, raised_by, status)
        VALUES (:item_id, :sprint_id, :description, :severity, :raised_by, 'Open')
        """,
        {
            "item_id": payload.item_id,
            "sprint_id": sprint_id,
            "description": description,
            "severity": payload.severity,
            "raised_by": user["id"],
        },
    )
    db.commit()
    row = fetch_one(db, _base_query() + " WHERE i.id = :id", {"id": impediment_id})
    return _enrich(row)


@router.patch("/{impediment_id}/resolve")
def resolve_impediment(
    impediment_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    impediment = fetch_one(db, "SELECT * FROM impediments WHERE id = :id", {"id": impediment_id})
    if not impediment:
        raise HTTPException(status_code=404, detail={"code": "IMPEDIMENT_NOT_FOUND", "message": "Impediment not found."})
    if impediment["status"] == "Resolved":
        raise HTTPException(status_code=400, detail={"code": "ALREADY_RESOLVED", "message": "Impediment is already resolved."})
    execute(
        db,
        "UPDATE impediments SET status = 'Resolved', resolved_at = NOW() WHERE id = :id",
        {"id": impediment_id},
    )
    db.commit()
    row = fetch_one(db, _base_query() + " WHERE i.id = :id", {"id": impediment_id})
    return _enrich(row)


@router.patch("/{impediment_id}/reopen")
def reopen_impediment(
    impediment_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    impediment = fetch_one(db, "SELECT * FROM impediments WHERE id = :id", {"id": impediment_id})
    if not impediment:
        raise HTTPException(status_code=404, detail={"code": "IMPEDIMENT_NOT_FOUND", "message": "Impediment not found."})
    execute(
        db,
        "UPDATE impediments SET status = 'Open', resolved_at = NULL WHERE id = :id",
        {"id": impediment_id},
    )
    db.commit()
    row = fetch_one(db, _base_query() + " WHERE i.id = :id", {"id": impediment_id})
    return _enrich(row)
