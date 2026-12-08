"""Reusable backlog-item queries, enrichment and status-history logging."""
from datetime import datetime

from db import execute, fetch_all, fetch_one
from guardrails import evaluate_dor

ITEM_SELECT = """
    SELECT
        bi.*,
        e.title AS epic_title,
        s.name AS sprint_name,
        s.status AS sprint_status,
        s.capacity_points AS sprint_capacity,
        s.committed_points AS sprint_committed,
        u.name AS assignee_name,
        u.avatar_initials AS assignee_initials,
        p.title AS parent_title,
        (SELECT COUNT(*) FROM impediments i WHERE i.item_id = bi.id AND i.status = 'Open') AS open_impediments,
        (SELECT COUNT(*) FROM backlog_items c WHERE c.parent_story_id = bi.id) AS subtask_count
    FROM backlog_items bi
    LEFT JOIN epics e ON e.id = bi.epic_id
    LEFT JOIN sprints s ON s.id = bi.sprint_id
    LEFT JOIN users u ON u.id = bi.assignee_id
    LEFT JOIN backlog_items p ON p.id = bi.parent_story_id
"""


def enrich_item(item: dict | None) -> dict | None:
    if not item:
        return None
    verdict = evaluate_dor(item)
    item["dor"] = verdict
    item["dor_ready"] = verdict["ready"]
    item["dor_missing"] = verdict["missing"]
    item["is_blocked"] = bool(item.get("open_impediments") or 0)
    item["subtask_count"] = int(item.get("subtask_count") or 0)
    return item


def get_item(db, item_id: int) -> dict | None:
    item = fetch_one(db, ITEM_SELECT + " WHERE bi.id = :id", {"id": item_id})
    return enrich_item(item)


def list_items(
    db,
    *,
    sprint_id: int | None = None,
    status: str | None = None,
    item_type: str | None = None,
    epic_id: int | None = None,
    search: str | None = None,
    unassigned_only: bool = False,
    include_subtasks: bool = True,
) -> list[dict]:
    clauses = ["1 = 1"]
    params: dict = {}
    if sprint_id is not None:
        clauses.append("bi.sprint_id = :sprint_id")
        params["sprint_id"] = sprint_id
    if status:
        clauses.append("bi.status = :status")
        params["status"] = status
    if item_type:
        clauses.append("bi.item_type = :item_type")
        params["item_type"] = item_type
    if epic_id:
        clauses.append("bi.epic_id = :epic_id")
        params["epic_id"] = epic_id
    if unassigned_only:
        clauses.append("bi.sprint_id IS NULL")
    if not include_subtasks:
        clauses.append("bi.item_type = 'Story'")
    if search:
        clauses.append("(bi.title LIKE :search OR bi.description LIKE :search)")
        params["search"] = f"%{search}%"
    sql = ITEM_SELECT + " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY bi.backlog_order ASC, bi.id ASC"
    return [enrich_item(row) for row in fetch_all(db, sql, params)]


def item_children(db, item_id: int) -> list[dict]:
    rows = fetch_all(
        db,
        ITEM_SELECT + " WHERE bi.parent_story_id = :id ORDER BY bi.id ASC",
        {"id": item_id},
    )
    return [enrich_item(row) for row in rows]


def item_history(db, item_id: int) -> list[dict]:
    return fetch_all(
        db,
        """
        SELECT sh.id, sh.item_id, sh.from_status, sh.to_status, sh.changed_at,
               u.name AS changed_by_name, u.role AS changed_by_role
        FROM status_history sh
        LEFT JOIN users u ON u.id = sh.changed_by
        WHERE sh.item_id = :item_id
        ORDER BY sh.changed_at ASC, sh.id ASC
        """,
        {"item_id": item_id},
    )


def item_impediments(db, item_id: int) -> list[dict]:
    return fetch_all(
        db,
        """
        SELECT i.*, u.name AS raised_by_name, u.avatar_initials AS raised_by_initials
        FROM impediments i
        LEFT JOIN users u ON u.id = i.raised_by
        WHERE i.item_id = :item_id
        ORDER BY i.created_at DESC
        """,
        {"item_id": item_id},
    )


def log_status(
    db,
    item_id: int,
    from_status: str | None,
    to_status: str,
    changed_by: int | None,
    changed_at: datetime | None = None,
) -> int:
    return execute(
        db,
        """
        INSERT INTO status_history (item_id, from_status, to_status, changed_by, changed_at)
        VALUES (:item_id, :from_status, :to_status, :changed_by, :changed_at)
        """,
        {
            "item_id": item_id,
            "from_status": from_status,
            "to_status": to_status,
            "changed_by": changed_by,
            "changed_at": changed_at or datetime.now(),
        },
    )
