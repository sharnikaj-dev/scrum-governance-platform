"""Retrospective board + action-item conversion into the product backlog."""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from db import execute, fetch_all, fetch_one, get_db
from deps import get_current_user, require_roles
from services.item_service import get_item, log_status

router = APIRouter(prefix="/api/retrospectives", tags=["Retrospectives"])

CATEGORIES = {"Went Well", "Needs Improvement", "Action Item"}


class RetroIn(BaseModel):
    sprint_id: int
    category: str
    content: str


class ConvertIn(BaseModel):
    epic_id: int | None = None


def _sprint(db, sprint_id: int | None) -> dict | None:
    if sprint_id:
        return fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    active = fetch_one(db, "SELECT * FROM sprints WHERE status = 'Active' ORDER BY start_date DESC LIMIT 1")
    if active:
        return active
    return fetch_one(db, "SELECT * FROM sprints WHERE status = 'Completed' ORDER BY end_date DESC LIMIT 1")


@router.get("")
def get_retro(
    sprint_id: int | None = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    sprint = _sprint(db, sprint_id)
    if not sprint:
        return {"sprint": None, "cards": [], "categories": sorted(CATEGORIES)}
    cards = fetch_all(
        db,
        """
        SELECT r.*, u.name AS created_by_name, u.avatar_initials,
               bi.title AS converted_item_title, bi.status AS converted_item_status
        FROM retrospectives r
        LEFT JOIN users u ON u.id = r.created_by
        LEFT JOIN backlog_items bi ON bi.id = r.converted_to_item_id
        WHERE r.sprint_id = :sprint_id
        ORDER BY r.created_at ASC, r.id ASC
        """,
        {"sprint_id": sprint["id"]},
    )
    return {"sprint": sprint, "cards": cards, "categories": sorted(CATEGORIES)}


@router.post("", status_code=status.HTTP_201_CREATED)
def add_card(
    payload: RetroIn,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail={"code": "INVALID_CONTENT", "message": "Retro card cannot be empty."})
    if payload.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail={"code": "INVALID_CATEGORY", "message": "Invalid retrospective category."})
    if not fetch_one(db, "SELECT id FROM sprints WHERE id = :id", {"id": payload.sprint_id}):
        raise HTTPException(status_code=404, detail={"code": "SPRINT_NOT_FOUND", "message": "Sprint not found."})
    card_id = execute(
        db,
        """
        INSERT INTO retrospectives (sprint_id, category, content, created_by)
        VALUES (:sprint_id, :category, :content, :created_by)
        """,
        {
            "sprint_id": payload.sprint_id,
            "category": payload.category,
            "content": content,
            "created_by": user["id"],
        },
    )
    db.commit()
    return fetch_one(
        db,
        """
        SELECT r.*, u.name AS created_by_name, u.avatar_initials
        FROM retrospectives r LEFT JOIN users u ON u.id = r.created_by
        WHERE r.id = :id
        """,
        {"id": card_id},
    )


@router.post("/{card_id}/convert")
def convert_action_item(
    card_id: int,
    payload: ConvertIn,
    db: Session = Depends(get_db),
    user: dict = Depends(require_roles("Product Owner", "Scrum Master")),
):
    card = fetch_one(db, "SELECT * FROM retrospectives WHERE id = :id", {"id": card_id})
    if not card:
        raise HTTPException(status_code=404, detail={"code": "CARD_NOT_FOUND", "message": "Retro card not found."})
    if card["category"] != "Action Item":
        raise HTTPException(status_code=400, detail={"code": "NOT_ACTION_ITEM", "message": "Only action items can become backlog stories."})
    if card["converted_to_item_id"]:
        raise HTTPException(status_code=400, detail={"code": "ALREADY_CONVERTED", "message": "This action item is already a backlog story."})

    epic_id = payload.epic_id
    if epic_id:
        if not fetch_one(db, "SELECT id FROM epics WHERE id = :id", {"id": epic_id}):
            raise HTTPException(status_code=404, detail={"code": "EPIC_NOT_FOUND", "message": "Epic not found."})
    else:
        epic = fetch_one(db, "SELECT id FROM epics WHERE status <> 'Done' ORDER BY id ASC LIMIT 1")
        epic_id = epic["id"] if epic else None
        if not epic_id:
            epic_id = execute(
                db,
                "INSERT INTO epics (title, description, status) VALUES ('Continuous Improvement', 'Team-generated improvements from retrospectives.', 'Open')",
            )

    sprint = fetch_one(db, "SELECT name FROM sprints WHERE id = :id", {"id": card["sprint_id"]})
    title = card["content"].strip()
    if len(title) > 200:
        title = title[:197] + "..."
    description = (
        f"Retrospective action item from {sprint['name'] if sprint else 'a sprint'}:\n\n"
        f"{card['content']}"
    )
    order_row = fetch_one(db, "SELECT COALESCE(MAX(backlog_order), 0) + 1 AS next_order FROM backlog_items")
    item_id = execute(
        db,
        """
        INSERT INTO backlog_items
            (epic_id, item_type, title, description, acceptance_criteria,
             story_points, priority, status, backlog_order)
        VALUES
            (:epic_id, 'Story', :title, :description,
             'The improvement is implemented, reviewed, and demonstrably verified by the team.',
             3, 'Medium', 'Backlog', :backlog_order)
        """,
        {
            "epic_id": epic_id,
            "title": title,
            "description": description,
            "backlog_order": int(order_row["next_order"]),
        },
    )
    log_status(db, item_id, None, "Backlog", user["id"])
    execute(
        db,
        "UPDATE retrospectives SET converted_to_item_id = :item_id WHERE id = :card_id",
        {"item_id": item_id, "card_id": card_id},
    )
    db.commit()
    return {
        "item": get_item(db, item_id),
        "card": fetch_one(db, "SELECT * FROM retrospectives WHERE id = :id", {"id": card_id}),
        "message": f"Action item converted into backlog story #{item_id}.",
    }
