"""Epics, product backlog, DoR inspection, sprint assignment and card moves."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from db import execute, fetch_all, fetch_one, get_db
from deps import get_current_user, require_roles
from guardrails import (
    CARRYOVER_REASONS,
    PRIORITIES,
    check_capacity,
    enforce_dor,
    enforce_wip_limit,
    evaluate_dor,
)
from services.item_service import (
    get_item,
    item_children,
    item_history,
    item_impediments,
    list_items,
    log_status,
)

router = APIRouter(prefix="/api", tags=["Backlog"])

ITEM_TYPES = {"Story", "Subtask"}
STATUSES = {"Backlog", "To Do", "In Progress", "Code Review", "Done"}
TRANSITIONS = {
    "Backlog": [],
    "To Do": ["In Progress"],
    "In Progress": ["To Do", "Code Review"],
    "Code Review": ["In Progress", "Done"],
    "Done": ["In Progress"],
}
EPIC_STATUSES = {"Open", "In Progress", "Done"}


class EpicIn(BaseModel):
    title: str
    description: str | None = None
    status: str = "Open"


class ItemIn(BaseModel):
    title: str
    description: str | None = None
    acceptance_criteria: str | None = None
    story_points: int | None = None
    priority: str | None = None
    item_type: str = "Story"
    epic_id: int | None = None
    parent_story_id: int | None = None
    assignee_id: int | None = None


class ItemPatch(BaseModel):
    title: str | None = None
    description: str | None = None
    acceptance_criteria: str | None = None
    story_points: int | None = None
    priority: str | None = None
    epic_id: int | None = None
    assignee_id: int | None = None


class AssignIn(BaseModel):
    sprint_id: int


class StatusIn(BaseModel):
    status: str
    override_reason: str | None = None


# ---------------------------------------------------------------------------
# Epics
# ---------------------------------------------------------------------------
@router.get("/epics")
def list_epics(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    epics = fetch_all(
        db,
        """
        SELECT e.*,
               COUNT(bi.id) AS total_items,
               COALESCE(SUM(bi.item_type = 'Story'), 0) AS story_count,
               COALESCE(SUM(bi.item_type = 'Story' AND bi.status = 'Done'), 0) AS done_stories,
               COALESCE(SUM(CASE WHEN bi.item_type = 'Story' THEN bi.story_points ELSE 0 END), 0) AS total_points
        FROM epics e
        LEFT JOIN backlog_items bi ON bi.epic_id = e.id
        GROUP BY e.id
        ORDER BY e.created_at ASC, e.id ASC
        """,
    )
    for epic in epics:
        for key in ("story_count", "done_stories", "total_points", "total_items"):
            epic[key] = int(epic[key] or 0)
    return {"epics": epics}


@router.post("/epics", status_code=status.HTTP_201_CREATED)
def create_epic(
    payload: EpicIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    if not payload.title.strip():
        raise HTTPException(status_code=400, detail={"code": "INVALID_TITLE", "message": "Epic title is required."})
    if payload.status not in EPIC_STATUSES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_STATUS", "message": "Invalid epic status."})
    epic_id = execute(
        db,
        "INSERT INTO epics (title, description, status) VALUES (:title, :description, :status)",
        {
            "title": payload.title.strip(),
            "description": (payload.description or "").strip() or None,
            "status": payload.status,
        },
    )
    db.commit()
    return fetch_one(db, "SELECT * FROM epics WHERE id = :id", {"id": epic_id})


# ---------------------------------------------------------------------------
# Backlog items
# ---------------------------------------------------------------------------
@router.get("/backlog")
def backlog(
    sprint_id: int | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    item_type: str | None = None,
    epic_id: int | None = None,
    search: str | None = None,
    unassigned: bool = False,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    items = list_items(
        db,
        sprint_id=sprint_id,
        status=status_filter,
        item_type=item_type,
        epic_id=epic_id,
        search=search,
        unassigned_only=unassigned,
    )
    return {"items": items}


@router.post("/backlog", status_code=status.HTTP_201_CREATED)
def create_item(
    payload: ItemIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail={"code": "INVALID_TITLE", "message": "Title is required."})
    if payload.item_type not in ITEM_TYPES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_ITEM_TYPE", "message": "Item type must be Story or Subtask."})
    if payload.priority is not None and payload.priority not in PRIORITIES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_PRIORITY", "message": "Priority must be High, Medium or Low."})
    if payload.story_points is not None and payload.story_points < 0:
        raise HTTPException(status_code=400, detail={"code": "INVALID_POINTS", "message": "Story points cannot be negative."})

    parent_story_id = payload.parent_story_id
    if payload.item_type == "Subtask":
        if not parent_story_id:
            raise HTTPException(status_code=400, detail={"code": "PARENT_REQUIRED", "message": "A subtask must belong to a parent story."})
        parent = fetch_one(db, "SELECT id, item_type FROM backlog_items WHERE id = :id", {"id": parent_story_id})
        if not parent or parent["item_type"] != "Story":
            raise HTTPException(status_code=400, detail={"code": "INVALID_PARENT", "message": "Parent story not found."})
    else:
        parent_story_id = None

    if payload.epic_id:
        if not fetch_one(db, "SELECT id FROM epics WHERE id = :id", {"id": payload.epic_id}):
            raise HTTPException(status_code=400, detail={"code": "INVALID_EPIC", "message": "Epic not found."})
    if payload.assignee_id:
        if not fetch_one(db, "SELECT id FROM users WHERE id = :id", {"id": payload.assignee_id}):
            raise HTTPException(status_code=400, detail={"code": "INVALID_ASSIGNEE", "message": "Assignee not found."})

    order_row = fetch_one(db, "SELECT COALESCE(MAX(backlog_order), 0) + 1 AS next_order FROM backlog_items")
    item_id = execute(
        db,
        """
        INSERT INTO backlog_items
            (epic_id, parent_story_id, item_type, title, description,
             acceptance_criteria, story_points, priority, status, assignee_id, backlog_order)
        VALUES
            (:epic_id, :parent_story_id, :item_type, :title, :description,
             :acceptance_criteria, :story_points, :priority, 'Backlog', :assignee_id, :backlog_order)
        """,
        {
            "epic_id": payload.epic_id,
            "parent_story_id": parent_story_id,
            "item_type": payload.item_type,
            "title": title,
            "description": (payload.description or "").strip() or None,
            "acceptance_criteria": (payload.acceptance_criteria or "").strip() or None,
            "story_points": payload.story_points,
            "priority": payload.priority,
            "assignee_id": payload.assignee_id,
            "backlog_order": int(order_row["next_order"]),
        },
    )
    log_status(db, item_id, None, "Backlog", user["id"])
    db.commit()
    return get_item(db, item_id)


@router.get("/backlog/{item_id}")
def get_backlog_item(
    item_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    item = get_item(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})
    item["subtasks"] = item_children(db, item_id)
    item["history"] = item_history(db, item_id)
    item["impediments"] = item_impediments(db, item_id)
    return item


@router.get("/backlog/{item_id}/dor")
def dor_inspection(
    item_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    item = fetch_one(db, "SELECT * FROM backlog_items WHERE id = :id", {"id": item_id})
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})
    return {"item_id": item_id, "title": item["title"], **evaluate_dor(item)}


@router.patch("/backlog/{item_id}")
def update_item(
    item_id: int,
    payload: ItemPatch,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    item = get_item(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})

    changes = payload.model_dump(exclude_unset=True)
    if "title" in changes and not (changes["title"] or "").strip():
        raise HTTPException(status_code=400, detail={"code": "INVALID_TITLE", "message": "Title cannot be empty."})
    if changes.get("priority") is not None and changes["priority"] not in PRIORITIES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_PRIORITY", "message": "Invalid priority."})
    if changes.get("story_points") is not None and changes["story_points"] < 0:
        raise HTTPException(status_code=400, detail={"code": "INVALID_POINTS", "message": "Story points cannot be negative."})
    if changes.get("epic_id"):
        if not fetch_one(db, "SELECT id FROM epics WHERE id = :id", {"id": changes["epic_id"]}):
            raise HTTPException(status_code=400, detail={"code": "INVALID_EPIC", "message": "Epic not found."})
    if changes.get("assignee_id"):
        if not fetch_one(db, "SELECT id FROM users WHERE id = :id", {"id": changes["assignee_id"]}):
            raise HTTPException(status_code=400, detail={"code": "INVALID_ASSIGNEE", "message": "Assignee not found."})

    if changes:
        if "title" in changes:
            changes["title"] = changes["title"].strip()
        if "description" in changes:
            changes["description"] = (changes["description"] or "").strip() or None
        if "acceptance_criteria" in changes:
            changes["acceptance_criteria"] = (changes["acceptance_criteria"] or "").strip() or None
        assignments = ", ".join(f"{key} = :{key}" for key in changes)
        execute(
            db,
            f"UPDATE backlog_items SET {assignments}, updated_at = NOW() WHERE id = :item_id",
            {**changes, "item_id": item_id},
        )
        db.commit()

    return get_item(db, item_id)


@router.delete("/backlog/{item_id}")
def delete_item(
    item_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner")),
):
    item = fetch_one(db, "SELECT id FROM backlog_items WHERE id = :id", {"id": item_id})
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})
    execute(db, "DELETE FROM backlog_items WHERE id = :id", {"id": item_id})
    db.commit()
    return {"deleted": True, "item_id": item_id}


# ---------------------------------------------------------------------------
# Sprint assignment
# ---------------------------------------------------------------------------
@router.post("/backlog/{item_id}/assign")
def assign_to_sprint(
    item_id: int,
    payload: AssignIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    item = get_item(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})

    sprint = fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": payload.sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})
    if sprint["status"] == "Completed":
        raise HTTPException(status_code=400, detail={"code": "SPRINT_COMPLETED", "message": "Cannot add work to a completed sprint."})
    if item["sprint_id"] == sprint["id"]:
        raise HTTPException(status_code=400, detail={"code": "ALREADY_ASSIGNED", "message": "Item is already in this sprint."})

    enforce_dor(item)
    capacity = check_capacity(db, sprint, item, user)

    previous_status = item["status"]
    execute(
        db,
        """
        UPDATE backlog_items
        SET sprint_id = :sprint_id, status = 'To Do', carryover_reason = NULL, updated_at = NOW()
        WHERE id = :item_id
        """,
        {"sprint_id": sprint["id"], "item_id": item_id},
    )
    log_status(db, item_id, previous_status, "To Do", user["id"])
    db.commit()

    updated = get_item(db, item_id)
    return {
        "item": updated,
        "capacity": capacity,
        "warnings": capacity["warnings"],
        "message": (
            f"Added {item['story_points'] or 0} pts to {sprint['name']}."
            if item["item_type"] == "Story"
            else f"Subtask added to {sprint['name']}."
        ),
    }


@router.post("/backlog/{item_id}/unassign")
def unassign_from_sprint(
    item_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    item = get_item(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})
    if not item["sprint_id"]:
        raise HTTPException(status_code=400, detail={"code": "NOT_IN_SPRINT", "message": "Item is not assigned to a sprint."})
    if item["sprint_status"] == "Completed":
        raise HTTPException(status_code=400, detail={"code": "SPRINT_COMPLETED", "message": "Completed sprint scope is immutable."})
    if item["status"] == "Done":
        raise HTTPException(status_code=400, detail={"code": "ITEM_DONE", "message": "Completed work cannot be removed from the sprint."})

    execute(
        db,
        "UPDATE backlog_items SET sprint_id = NULL, status = 'Backlog', updated_at = NOW() WHERE id = :id",
        {"id": item_id},
    )
    log_status(db, item_id, item["status"], "Backlog", user["id"])
    db.commit()
    return {"item": get_item(db, item_id), "message": "Returned to the product backlog."}


# ---------------------------------------------------------------------------
# Card transitions (with automatic history logging)
# ---------------------------------------------------------------------------
@router.post("/backlog/{item_id}/status")
def update_status(
    item_id: int,
    payload: StatusIn,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    item = get_item(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail={"code": "ITEM_NOT_FOUND", "message": "Backlog item not found."})
    if payload.status not in STATUSES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_STATUS", "message": "Invalid status."})
    if payload.status == item["status"]:
        raise HTTPException(status_code=400, detail={"code": "NO_CHANGE", "message": "Card is already in that column."})
    if payload.status not in TRANSITIONS.get(item["status"], []):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_TRANSITION",
                "message": f"Cannot move a card from {item['status']} to {payload.status}.",
            },
        )
    if not item["sprint_id"]:
        raise HTTPException(
            status_code=400,
            detail={"code": "NOT_IN_SPRINT", "message": "Add this item to a sprint before moving it on the board."},
        )
    if item["sprint_status"] == "Completed":
        raise HTTPException(status_code=400, detail={"code": "SPRINT_COMPLETED", "message": "Completed sprint boards are read-only."})
    if item["sprint_status"] == "Planned" and payload.status != "To Do":
        raise HTTPException(status_code=400, detail={"code": "SPRINT_NOT_ACTIVE", "message": "Start the sprint before moving work into delivery columns."})
    if item["item_type"] == "Subtask" and payload.status in {"In Progress", "Code Review"}:
        raise HTTPException(status_code=400, detail={"code": "SUBTASK_BOARD_ONLY", "message": "Move the parent story on the board, not its subtask."})

    override = enforce_wip_limit(db, item, payload.status, user, payload.override_reason)

    execute(
        db,
        "UPDATE backlog_items SET status = :status, updated_at = NOW() WHERE id = :item_id",
        {"status": payload.status, "item_id": item_id},
    )
    log_status(db, item_id, item["status"], payload.status, user["id"])
    db.commit()

    return {
        "item": get_item(db, item_id),
        "wip_override": override,
        "message": f"Moved '{item['title']}' to {payload.status}.",
    }
