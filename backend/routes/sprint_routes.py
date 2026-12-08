"""Sprint lifecycle: planning, start, board, close + carryover engine."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from db import execute, fetch_all, fetch_one, get_db
from deps import get_current_user, require_roles
from guardrails import (
    CARRYOVER_REASONS,
    get_wip_limit,
    get_wip_usage,
    rolling_velocity,
    sprint_completed_points,
    sprint_scope_points,
)
from services.item_service import list_items, log_status

router = APIRouter(prefix="/api/sprints", tags=["Sprints"])

SPRINT_STATUSES = {"Planned", "Active", "Completed"}


class SprintIn(BaseModel):
    name: str
    goal: str | None = None
    start_date: date
    end_date: date
    capacity_points: int = 0


class CarryoverDecision(BaseModel):
    item_id: int
    reason: str


class CloseSprintIn(BaseModel):
    carryovers: list[CarryoverDecision] = []


def _sprint_summary(db, sprint: dict) -> dict:
    scope = sprint_scope_points(db, sprint["id"])
    completed = sprint_completed_points(db, sprint["id"])
    counts = fetch_one(
        db,
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(status = 'Done'), 0) AS done,
               COALESCE(SUM(status IN ('In Progress', 'Code Review')), 0) AS in_flight,
               COALESCE(SUM(carryover_reason IS NOT NULL), 0) AS carried
        FROM backlog_items
        WHERE sprint_id = :sprint_id AND item_type = 'Story'
        """,
        {"sprint_id": sprint["id"]},
    )
    today = date.today()
    return {
        **sprint,
        "scope_points": scope,
        "completed_points": completed,
        "committed": int(sprint["committed_points"] or 0),
        "progress": round(completed / scope * 100, 1) if scope else 0,
        "total_items": int(counts["total"] or 0),
        "done_items": int(counts["done"] or 0),
        "in_flight": int(counts["in_flight"] or 0),
        "carryover_items": int(counts["carried"] or 0),
        "days_remaining": max(0, (sprint["end_date"] - today).days),
        "total_days": max(1, (sprint["end_date"] - sprint["start_date"]).days + 1),
    }


# ---------------------------------------------------------------------------
# Read endpoints (recommendation declared before /{sprint_id})
# ---------------------------------------------------------------------------
@router.get("")
def list_sprints(
    status_filter: str | None = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    sql = "SELECT * FROM sprints"
    params: dict = {}
    if status_filter:
        if status_filter not in SPRINT_STATUSES:
            raise HTTPException(status_code=400, detail={"code": "INVALID_STATUS", "message": "Invalid sprint status filter."})
        sql += " WHERE status = :status"
        params["status"] = status_filter
    sql += " ORDER BY start_date DESC, id DESC"
    sprints = [_sprint_summary(db, row) for row in fetch_all(db, sql, params)]
    return {"sprints": sprints}


@router.get("/recommendation")
def velocity_recommendation(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    history = rolling_velocity(db, 3)
    average = round(sum(s["completed"] for s in history) / len(history), 1) if history else 0
    planned = fetch_one(
        db,
        "SELECT * FROM sprints WHERE status = 'Planned' ORDER BY start_date ASC LIMIT 1",
    )
    active = fetch_one(
        db,
        "SELECT * FROM sprints WHERE status = 'Active' ORDER BY start_date DESC LIMIT 1",
    )
    return {
        "average_velocity": average,
        "recommended_capacity": max(1, round(average)) if average else 0,
        "sprints_considered": history,
        "planned_sprint": planned,
        "active_sprint": active,
        "confidence": "High" if len(history) >= 3 else "Low",
        "note": (
            "Based on the last three completed sprints. Treat this as a planning "
            "signal, not a target to inflate."
        ),
    }


@router.get("/{sprint_id}")
def sprint_detail(
    sprint_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    sprint = fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})
    items = list_items(db, sprint_id=sprint_id)
    wip = {}
    for column in ("In Progress", "Code Review"):
        wip[column] = {
            "used": get_wip_usage(db, sprint_id, column),
            "limit": get_wip_limit(db, column),
        }
    return {
        "sprint": _sprint_summary(db, sprint),
        "items": items,
        "wip": wip,
        "incomplete_stories": [
            item for item in items
            if item["item_type"] == "Story" and item["status"] != "Done"
        ],
    }


@router.get("/{sprint_id}/board")
def sprint_board(
    sprint_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    sprint = fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})

    items = list_items(db, sprint_id=sprint_id)
    stories = [item for item in items if item["item_type"] == "Story"]
    subtasks = [item for item in items if item["item_type"] == "Subtask"]
    by_parent: dict[int, list] = {}
    for subtask in subtasks:
        by_parent.setdefault(subtask["parent_story_id"], []).append(subtask)
    for story in stories:
        story["subtasks"] = by_parent.get(story["id"], [])

    columns = {name: [] for name in ("To Do", "In Progress", "Code Review", "Done")}
    for story in stories:
        columns.setdefault(story["status"], []).append(story)

    wip = {}
    for column in ("To Do", "In Progress", "Code Review", "Done"):
        wip[column] = {
            "used": len(columns.get(column, [])),
            "limit": get_wip_limit(db, column) if column in ("In Progress", "Code Review") else None,
        }

    overrides = fetch_all(
        db,
        """
        SELECT w.id, w.column_name, w.reason, w.created_at, u.name AS overridden_by_name
        FROM wip_overrides w LEFT JOIN users u ON u.id = w.overridden_by
        WHERE w.sprint_id = :sprint_id
        ORDER BY w.created_at DESC LIMIT 10
        """,
        {"sprint_id": sprint_id},
    )

    return {
        "sprint": _sprint_summary(db, sprint),
        "columns": columns,
        "wip": wip,
        "overrides": overrides,
        "readonly": sprint["status"] != "Active",
    }


# ---------------------------------------------------------------------------
# Create / lifecycle
# ---------------------------------------------------------------------------
@router.post("", status_code=status.HTTP_201_CREATED)
def create_sprint(
    payload: SprintIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail={"code": "INVALID_NAME", "message": "Sprint name is required."})
    if payload.end_date <= payload.start_date:
        raise HTTPException(status_code=400, detail={"code": "INVALID_DATES", "message": "End date must be after the start date."})
    if payload.capacity_points < 0:
        raise HTTPException(status_code=400, detail={"code": "INVALID_CAPACITY", "message": "Capacity cannot be negative."})

    overlap = fetch_one(
        db,
        """
        SELECT id, name FROM sprints
        WHERE status <> 'Completed'
          AND start_date <= :end_date
          AND end_date >= :start_date
        """,
        {"start_date": payload.start_date, "end_date": payload.end_date},
    )
    if overlap:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "SPRINT_OVERLAP",
                "message": f"Dates overlap with '{overlap['name']}'. Only one active/planned sprint may occupy a window.",
            },
        )

    sprint_id = execute(
        db,
        """
        INSERT INTO sprints (name, goal, start_date, end_date, capacity_points, status)
        VALUES (:name, :goal, :start_date, :end_date, :capacity_points, 'Planned')
        """,
        {
            "name": payload.name.strip(),
            "goal": (payload.goal or "").strip() or None,
            "start_date": payload.start_date,
            "end_date": payload.end_date,
            "capacity_points": payload.capacity_points,
        },
    )
    db.commit()
    return fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})


@router.post("/{sprint_id}/start")
def start_sprint(
    sprint_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Scrum Master", "Product Owner")),
):
    sprint = fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})
    if sprint["status"] != "Planned":
        raise HTTPException(status_code=400, detail={"code": "INVALID_SPRINT_STATE", "message": "Only a planned sprint can be started."})

    active = fetch_one(db, "SELECT id, name FROM sprints WHERE status = 'Active' LIMIT 1")
    if active:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "SPRINT_ALREADY_ACTIVE",
                "message": f"'{active['name']}' is still active. Close it before starting another sprint.",
            },
        )

    scope = sprint_scope_points(db, sprint_id)
    execute(
        db,
        "UPDATE sprints SET status = 'Active', committed_points = :points WHERE id = :id",
        {"points": scope, "id": sprint_id},
    )

    items = fetch_all(
        db,
        "SELECT id, status FROM backlog_items WHERE sprint_id = :id AND status = 'Backlog'",
        {"id": sprint_id},
    )
    for item in items:
        execute(db, "UPDATE backlog_items SET status = 'To Do', updated_at = NOW() WHERE id = :id", {"id": item["id"]})
        log_status(db, item["id"], "Backlog", "To Do", user["id"])

    db.commit()
    return {
        "sprint": _sprint_summary(db, fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})),
        "committed_points": scope,
        "message": f"Sprint started with {scope} committed points.",
    }


@router.post("/{sprint_id}/close")
def close_sprint(
    sprint_id: int,
    payload: CloseSprintIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Scrum Master", "Product Owner")),
):
    sprint = fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})
    if sprint["status"] != "Active":
        raise HTTPException(status_code=400, detail={"code": "INVALID_SPRINT_STATE", "message": "Only an active sprint can be closed."})

    items = fetch_all(
        db,
        """
        SELECT id, item_type, title, status, parent_story_id, story_points
        FROM backlog_items WHERE sprint_id = :sprint_id
        """,
        {"sprint_id": sprint_id},
    )
    incomplete_stories = [
        item for item in items if item["item_type"] == "Story" and item["status"] != "Done"
    ]
    decision_map = {}
    invalid_reasons = []
    for decision in payload.carryovers:
        if decision.reason not in CARRYOVER_REASONS:
            invalid_reasons.append({"item_id": decision.item_id, "reason": decision.reason})
        decision_map[decision.item_id] = decision.reason

    missing = [
        {"item_id": story["id"], "title": story["title"]}
        for story in incomplete_stories
        if story["id"] not in decision_map
    ]
    if missing or invalid_reasons:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "CARRYOVER_REASON_REQUIRED",
                "message": "Every incomplete story needs a valid carryover reason before the sprint can close.",
                "missing": missing,
                "invalid_reasons": invalid_reasons,
                "allowed_reasons": sorted(CARRYOVER_REASONS),
            },
        )

    carried = []
    for item in items:
        if item["status"] == "Done":
            continue
        if item["item_type"] == "Story":
            reason = decision_map[item["id"]]
        else:
            parent_reason = decision_map.get(item["parent_story_id"])
            reason = parent_reason or "Underestimated"
        execute(
            db,
            """
            UPDATE backlog_items
            SET sprint_id = NULL, status = 'Backlog', carryover_reason = :reason, updated_at = NOW()
            WHERE id = :id
            """,
            {"reason": reason, "id": item["id"]},
        )
        log_status(db, item["id"], item["status"], "Backlog", user["id"])
        carried.append(
            {
                "item_id": item["id"],
                "title": item["title"],
                "item_type": item["item_type"],
                "points": int(item["story_points"] or 0),
                "reason": reason,
            }
        )

    completed_points = sprint_completed_points(db, sprint_id)
    committed = int(sprint["committed_points"] or 0) or sprint_scope_points(db, sprint_id)
    execute(
        db,
        "UPDATE sprints SET status = 'Completed', committed_points = :committed WHERE id = :id",
        {"committed": committed, "id": sprint_id},
    )
    db.commit()

    return {
        "sprint": fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id}),
        "committed": committed,
        "completed": completed_points,
        "carried": carried,
        "message": (
            f"Sprint closed. {completed_points}/{committed} points completed, "
            f"{len(carried)} incomplete items returned to the backlog with reasons."
        ),
    }
