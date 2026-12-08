"""Scrum guardrail engine.

Every write path that can violate Scrum discipline funnels through these
functions so the rules live in exactly one place:

* Definition of Ready (DoR) gate
* Sprint capacity + rolling-velocity guardrail
* WIP limit enforcement with audited Scrum Master overrides
* Impediment SLA aging
* Sprint closure / carryover validation
"""
from datetime import datetime

from fastapi import HTTPException, status

from db import execute, fetch_all, fetch_one

ALLOWED_STORY_POINTS = {1, 2, 3, 5, 8, 13}
PRIORITIES = {"High", "Medium", "Low"}
CARRYOVER_REASONS = {
    "Scope Creep",
    "Underestimated",
    "External Dependency",
    "Technical Blocker",
}
WIP_TRACKED_COLUMNS = {"In Progress", "Code Review"}
SLA_HOURS = 24


# ---------------------------------------------------------------------------
# Definition of Ready
# ---------------------------------------------------------------------------
def evaluate_dor(item: dict) -> dict:
    """Return a structured DoR verdict for a backlog item."""
    if item.get("item_type") != "Story":
        return {
            "applicable": False,
            "ready": None,
            "missing": [],
            "checks": [],
        }

    missing: list[str] = []
    checks: list[dict] = []

    ac = (item.get("acceptance_criteria") or "").strip()
    checks.append({"criterion": "Acceptance criteria provided", "passed": bool(ac)})
    if not ac:
        missing.append("Acceptance criteria are empty")

    points = item.get("story_points")
    points_valid = points is not None and int(points) in ALLOWED_STORY_POINTS
    checks.append(
        {
            "criterion": "Story points in [1, 2, 3, 5, 8, 13]",
            "passed": points_valid,
        }
    )
    if points is None:
        missing.append("Story points are not estimated")
    elif not points_valid:
        missing.append(f"Story points {points} is not a valid Fibonacci value")

    priority = item.get("priority")
    priority_valid = priority in PRIORITIES
    checks.append({"criterion": "Priority set", "passed": priority_valid})
    if not priority_valid:
        missing.append("Priority is not set")

    return {
        "applicable": True,
        "ready": not missing,
        "missing": missing,
        "checks": checks,
    }


def enforce_dor(item: dict) -> None:
    verdict = evaluate_dor(item)
    if verdict["applicable"] and not verdict["ready"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "DOR_NOT_READY",
                "message": "Story does not meet the Definition of Ready and cannot enter a sprint.",
                "missing": verdict["missing"],
                "checks": verdict["checks"],
            },
        )


# ---------------------------------------------------------------------------
# Velocity + capacity
# ---------------------------------------------------------------------------
def sprint_scope_points(db, sprint_id: int, exclude_item_id: int | None = None) -> int:
    sql = """
        SELECT COALESCE(SUM(story_points), 0) AS points
        FROM backlog_items
        WHERE sprint_id = :sprint_id
          AND item_type = 'Story'
    """
    params = {"sprint_id": sprint_id}
    if exclude_item_id:
        sql += " AND id <> :exclude_id"
        params["exclude_id"] = exclude_item_id
    row = fetch_one(db, sql, params)
    return int(row["points"] or 0)


def sprint_completed_points(db, sprint_id: int) -> int:
    row = fetch_one(
        db,
        """
        SELECT COALESCE(SUM(story_points), 0) AS points
        FROM backlog_items
        WHERE sprint_id = :sprint_id
          AND item_type = 'Story'
          AND status = 'Done'
        """,
        {"sprint_id": sprint_id},
    )
    return int(row["points"] or 0)


def rolling_velocity(db, n: int = 3) -> list[dict]:
    """Completed sprint velocity for the last `n` completed sprints."""
    sprints = fetch_all(
        db,
        """
        SELECT id, name, start_date, end_date, capacity_points, committed_points
        FROM sprints
        WHERE status = 'Completed'
        ORDER BY end_date DESC
        LIMIT :n
        """,
        {"n": n},
    )
    result = []
    for sprint in sprints:
        completed = sprint_completed_points(db, sprint["id"])
        committed = int(sprint["committed_points"] or 0)
        result.append(
            {
                **sprint,
                "committed": committed,
                "completed": completed,
                "reliability": round((completed / committed) * 100, 1) if committed else 0,
            }
        )
    return result


def average_velocity(db, n: int = 3) -> float:
    history = rolling_velocity(db, n)
    if not history:
        return 0.0
    return round(sum(row["completed"] for row in history) / len(history), 1)


def check_capacity(db, sprint: dict, item: dict, user: dict) -> dict:
    """Validate adding `item` to `sprint`.

    Returns a summary with warnings. Non-Scrum-Masters are hard-blocked from
    exceeding the sprint capacity; Scrum Masters may deliberately over-commit
    (the warning is still surfaced and auditable).
    """
    if item.get("item_type") != "Story":
        current = sprint_scope_points(db, sprint["id"])
        return {
            "committed": current,
            "capacity": int(sprint["capacity_points"] or 0),
            "projected": current,
            "average_velocity": average_velocity(db),
            "over_capacity": False,
            "above_velocity": False,
            "warnings": [],
        }

    points = int(item.get("story_points") or 0)
    current = sprint_scope_points(db, sprint["id"], exclude_item_id=item["id"])
    capacity = int(sprint["capacity_points"] or 0)
    avg = average_velocity(db)
    projected = current + points

    over_capacity = projected > capacity
    above_velocity = bool(avg) and projected > avg

    warnings: list[dict] = []
    if over_capacity:
        warnings.append(
            {
                "code": "CAPACITY_EXCEEDED",
                "message": (
                    f"Sprint capacity exceeded: {projected} points committed vs "
                    f"{capacity} point capacity."
                ),
                "projected": projected,
                "capacity": capacity,
            }
        )
    if above_velocity:
        warnings.append(
            {
                "code": "ABOVE_ROLLING_VELOCITY",
                "message": (
                    f"Scope ({projected} pts) is above the 3-sprint rolling average "
                    f"velocity ({avg} pts)."
                ),
                "projected": projected,
                "average_velocity": avg,
            }
        )

    if over_capacity and user["role"] != "Scrum Master":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CAPACITY_EXCEEDED",
                "message": (
                    f"Cannot add this story: the sprint would commit {projected} points "
                    f"against a {capacity} point capacity. Only a Scrum Master can "
                    f"deliberately over-commit."
                ),
                "projected": projected,
                "capacity": capacity,
                "sprint_id": sprint["id"],
                "warnings": warnings,
            },
        )

    return {
        "committed": current,
        "capacity": capacity,
        "projected": projected,
        "average_velocity": avg,
        "over_capacity": over_capacity,
        "above_velocity": above_velocity,
        "warnings": warnings,
    }


# ---------------------------------------------------------------------------
# WIP limits
# ---------------------------------------------------------------------------
def get_wip_limit(db, column_name: str) -> int | None:
    row = fetch_one(
        db,
        "SELECT max_limit FROM wip_config WHERE column_name = :column_name",
        {"column_name": column_name},
    )
    return int(row["max_limit"]) if row else None


def get_wip_usage(db, sprint_id: int, column_name: str, exclude_item_id: int | None = None) -> int:
    sql = """
        SELECT COUNT(*) AS count
        FROM backlog_items
        WHERE sprint_id = :sprint_id
          AND status = :column_name
          AND item_type = 'Story'
    """
    params = {"sprint_id": sprint_id, "column_name": column_name}
    if exclude_item_id:
        sql += " AND id <> :exclude_item_id"
        params["exclude_item_id"] = exclude_item_id
    row = fetch_one(db, sql, params)
    return int(row["count"] or 0)


def enforce_wip_limit(
    db,
    item: dict,
    target_status: str,
    user: dict,
    override_reason: str | None = None,
) -> dict | None:
    """Enforce WIP limit. Returns override audit info when one is used.

    Raises HTTP 409 with code WIP_LIMIT_EXCEEDED when the column is full.
    Only a Scrum Master supplying a reason may override, which is persisted
    to wip_overrides.
    """
    if target_status not in WIP_TRACKED_COLUMNS:
        return None
    if item.get("item_type") != "Story" or not item.get("sprint_id"):
        return None

    sprint = fetch_one(
        db,
        "SELECT id, name, status FROM sprints WHERE id = :id",
        {"id": item["sprint_id"]},
    )
    if not sprint or sprint["status"] != "Active":
        return None

    limit = get_wip_limit(db, target_status)
    if limit is None:
        return None

    current = get_wip_usage(db, sprint["id"], target_status, exclude_item_id=item["id"])
    if current < limit:
        return None

    reason = (override_reason or "").strip()
    if user["role"] == "Scrum Master" and reason:
        override_id = execute(
            db,
            """
            INSERT INTO wip_overrides (sprint_id, column_name, overridden_by, reason)
            VALUES (:sprint_id, :column_name, :overridden_by, :reason)
            """,
            {
                "sprint_id": sprint["id"],
                "column_name": target_status,
                "overridden_by": user["id"],
                "reason": reason,
            },
        )
        return {
            "override_id": override_id,
            "sprint_id": sprint["id"],
            "column_name": target_status,
            "limit": limit,
            "current": current,
            "reason": reason,
            "overridden_by": user["name"],
        }

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "WIP_LIMIT_EXCEEDED",
            "message": (
                f"'{target_status}' WIP limit reached ({current}/{limit}). "
                + (
                    "Provide an override reason to force this move."
                    if user["role"] == "Scrum Master"
                    else "Only a Scrum Master can override the WIP limit."
                )
            ),
            "column": target_status,
            "current": current,
            "limit": limit,
            "sprint_id": sprint["id"],
            "can_override": user["role"] == "Scrum Master",
        },
    )


# ---------------------------------------------------------------------------
# Impediment SLA
# ---------------------------------------------------------------------------
def impediment_aging(impediment: dict, now: datetime | None = None) -> dict:
    now = now or datetime.now()
    created = impediment.get("created_at")
    resolved = impediment.get("resolved_at")
    end = resolved or now
    hours = max(0.0, (end - created).total_seconds() / 3600) if created else 0.0
    is_open = impediment.get("status") == "Open"
    return {
        "hours_open": round(hours, 2),
        "sla_hours": SLA_HOURS,
        "sla_breached": bool(is_open and hours > SLA_HOURS),
        "overdue_hours": round(max(0.0, hours - SLA_HOURS), 2) if is_open else 0.0,
    }
