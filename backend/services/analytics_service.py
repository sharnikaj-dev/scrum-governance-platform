"""Analytics engine: burndown, velocity, flow metrics and dashboard summary."""
from datetime import date, datetime, time, timedelta

from db import fetch_all, fetch_one
from guardrails import (
    SLA_HOURS,
    average_velocity,
    get_wip_limit,
    get_wip_usage,
    rolling_velocity,
    sprint_completed_points,
    sprint_scope_points,
)

OPEN_STATUSES = ("Backlog", "To Do", "In Progress", "Code Review")


def _resolve_sprint(db, sprint_id: int | None = None) -> dict | None:
    if sprint_id:
        return fetch_one(db, "SELECT * FROM sprints WHERE id = :id", {"id": sprint_id})
    active = fetch_one(
        db,
        "SELECT * FROM sprints WHERE status = 'Active' ORDER BY start_date DESC LIMIT 1",
    )
    if active:
        return active
    return fetch_one(
        db,
        "SELECT * FROM sprints WHERE status = 'Completed' ORDER BY end_date DESC LIMIT 1",
    )


def burndown_data(db, sprint_id: int | None = None) -> dict | None:
    sprint = _resolve_sprint(db, sprint_id)
    if not sprint:
        return None

    stories = fetch_all(
        db,
        """
        SELECT id, title, story_points
        FROM backlog_items
        WHERE sprint_id = :sprint_id AND item_type = 'Story'
        """,
        {"sprint_id": sprint["id"]},
    )
    scope_points = sum(int(s["story_points"] or 0) for s in stories)
    committed = int(sprint["committed_points"] or 0) or scope_points

    done_rows = fetch_all(
        db,
        """
        SELECT sh.item_id, MIN(sh.changed_at) AS done_at
        FROM status_history sh
        JOIN backlog_items bi ON bi.id = sh.item_id
        WHERE bi.sprint_id = :sprint_id
          AND bi.item_type = 'Story'
          AND sh.to_status = 'Done'
        GROUP BY sh.item_id
        """,
        {"sprint_id": sprint["id"]},
    )
    points_by_item = {int(s["id"]): int(s["story_points"] or 0) for s in stories}
    done_by_item = {
        int(row["item_id"]): row["done_at"]
        for row in done_rows
        if row["item_id"] in points_by_item
    }

    start = sprint["start_date"]
    end = sprint["end_date"]
    total_days = (end - start).days + 1
    today = date.today()
    sprint_status = sprint["status"]

    days = []
    last_actual = None
    for index in range(total_days):
        day = start + timedelta(days=index)
        ideal = 0.0 if total_days == 1 else committed * (1 - index / (total_days - 1))

        actual = None
        completed_to_date = 0
        if sprint_status == "Completed" or day <= today:
            day_end = datetime.combine(day, time.max)
            completed_to_date = sum(
                pts for item_id, pts in points_by_item.items()
                if done_by_item.get(item_id) and done_by_item[item_id] <= day_end
            )
            actual = max(0, committed - completed_to_date)
            last_actual = actual

        days.append(
            {
                "date": day.isoformat(),
                "label": day.strftime("%b %d"),
                "ideal": round(ideal, 1),
                "actual": actual,
                "completed": completed_to_date,
            }
        )

    today_iso = today.isoformat()
    current_index = next(
        (i for i, d in enumerate(days) if d["date"] == today_iso), None
    )
    completed_total = sum(
        pts for item_id, pts in points_by_item.items()
        if done_by_item.get(item_id) and done_by_item[item_id] <= datetime.combine(end, time.max)
    )

    return {
        "sprint": sprint,
        "committed": committed,
        "completed": completed_total,
        "remaining": last_actual,
        "today_index": current_index,
        "today": today_iso,
        "days": days,
        "total_days": total_days,
    }


def velocity_data(db) -> dict:
    sprints = fetch_all(
        db,
        """
        SELECT * FROM sprints
        WHERE status IN ('Completed', 'Active')
        ORDER BY start_date ASC
        """,
    )
    rows = []
    for sprint in sprints:
        committed = int(sprint["committed_points"] or 0) or sprint_scope_points(db, sprint["id"])
        completed = sprint_completed_points(db, sprint["id"])
        rows.append(
            {
                "id": sprint["id"],
                "name": sprint["name"],
                "start_date": sprint["start_date"],
                "end_date": sprint["end_date"],
                "status": sprint["status"],
                "capacity": int(sprint["capacity_points"] or 0),
                "committed": committed,
                "completed": completed,
                "reliability": round(completed / committed * 100, 1) if committed else 0,
            }
        )
    history = rolling_velocity(db, 3)
    return {
        "sprints": rows,
        "average_last_3": average_velocity(db),
        "history": history,
    }


def flow_data(db) -> dict:
    rows = fetch_all(
        db,
        """
        SELECT sh.item_id, sh.from_status, sh.to_status, sh.changed_at,
               bi.title, bi.story_points
        FROM status_history sh
        JOIN backlog_items bi ON bi.id = sh.item_id
        WHERE bi.item_type = 'Story' AND bi.status = 'Done'
        ORDER BY sh.item_id ASC, sh.changed_at ASC, sh.id ASC
        """,
    )

    grouped: dict[int, list[dict]] = {}
    meta: dict[int, dict] = {}
    for row in rows:
        item_id = int(row["item_id"])
        grouped.setdefault(item_id, []).append(row)
        meta[item_id] = {"title": row["title"], "points": int(row["story_points"] or 0)}

    cycles: list[float] = []
    review_times: list[float] = []
    items: list[dict] = []
    for item_id, events in grouped.items():
        in_progress_at = next(
            (e["changed_at"] for e in events if e["to_status"] == "In Progress"), None
        )
        done_at = next(
            (
                e["changed_at"]
                for e in events
                if e["to_status"] == "Done" and in_progress_at and e["changed_at"] >= in_progress_at
            ),
            None,
        )
        if not in_progress_at or not done_at:
            continue
        cycle_hours = (done_at - in_progress_at).total_seconds() / 3600
        cycles.append(cycle_hours)

        review_at = next(
            (
                e["changed_at"]
                for e in events
                if e["to_status"] == "Code Review"
                and e["changed_at"] >= in_progress_at
                and e["changed_at"] <= done_at
            ),
            None,
        )
        review_hours = None
        if review_at:
            review_hours = (done_at - review_at).total_seconds() / 3600
            review_times.append(review_hours)

        items.append(
            {
                "item_id": item_id,
                "title": meta[item_id]["title"],
                "points": meta[item_id]["points"],
                "cycle_hours": round(cycle_hours, 1),
                "code_review_hours": round(review_hours, 1) if review_hours is not None else None,
            }
        )

    completed = fetch_all(
        db,
        """
        SELECT id, name, committed_points
        FROM sprints
        WHERE status = 'Completed'
        ORDER BY start_date ASC
        """,
    )
    reliability_rows = []
    total_committed = 0
    total_completed = 0
    for sprint in completed:
        committed = int(sprint["committed_points"] or 0)
        done = sprint_completed_points(db, sprint["id"])
        if committed == 0:
            committed = done
        total_committed += committed
        total_completed += done
        reliability_rows.append(
            {
                "sprint_id": sprint["id"],
                "name": sprint["name"],
                "committed": committed,
                "completed": done,
                "reliability": round(done / committed * 100, 1) if committed else 0,
            }
        )

    overall_reliability = (
        round(total_completed / total_committed * 100, 1) if total_committed else 0.0
    )
    return {
        "avg_cycle_hours": round(sum(cycles) / len(cycles), 1) if cycles else 0.0,
        "avg_code_review_hours": (
            round(sum(review_times) / len(review_times), 1) if review_times else 0.0
        ),
        "cycle_samples": len(cycles),
        "review_samples": len(review_times),
        "commitment_reliability": overall_reliability,
        "reliability_by_sprint": reliability_rows,
        "items": sorted(items, key=lambda x: x["cycle_hours"], reverse=True)[:12],
    }


def wip_overrides_data(db, limit: int = 20) -> dict:
    rows = fetch_all(
        db,
        """
        SELECT w.id, w.sprint_id, w.column_name, w.reason, w.created_at,
               u.name AS overridden_by_name, u.avatar_initials,
               s.name AS sprint_name
        FROM wip_overrides w
        LEFT JOIN users u ON u.id = w.overridden_by
        LEFT JOIN sprints s ON s.id = w.sprint_id
        ORDER BY w.created_at DESC
        LIMIT :limit
        """,
        {"limit": limit},
    )
    total = fetch_one(db, "SELECT COUNT(*) AS count FROM wip_overrides")
    return {"total": int(total["count"] or 0) if total else 0, "items": rows}


def summary_data(db) -> dict:
    active = fetch_one(
        db,
        "SELECT * FROM sprints WHERE status = 'Active' ORDER BY start_date DESC LIMIT 1",
    )
    active_payload = None
    if active:
        committed = int(active["committed_points"] or 0) or sprint_scope_points(db, active["id"])
        completed = sprint_completed_points(db, active["id"])
        counts = fetch_one(
            db,
            """
            SELECT COUNT(*) AS total,
                   SUM(status = 'Done') AS done,
                   SUM(status IN ('In Progress', 'Code Review')) AS in_flight
            FROM backlog_items
            WHERE sprint_id = :sprint_id AND item_type = 'Story'
            """,
            {"sprint_id": active["id"]},
        )
        wip = {}
        for column in ("In Progress", "Code Review"):
            wip[column] = {
                "used": get_wip_usage(db, active["id"], column),
                "limit": get_wip_limit(db, column),
            }
        days_remaining = max(0, (active["end_date"] - date.today()).days)
        active_payload = {
            **active,
            "committed": committed,
            "completed": completed,
            "reliability": round(completed / committed * 100, 1) if committed else 0,
            "total_items": int(counts["total"] or 0),
            "done_items": int(counts["done"] or 0),
            "in_flight": int(counts["in_flight"] or 0),
            "days_remaining": days_remaining,
            "wip": wip,
        }

    open_impediments = fetch_all(
        db,
        "SELECT id, description, severity, created_at, status FROM impediments WHERE status = 'Open'",
    )
    now = datetime.now()
    breached = 0
    for impediment in open_impediments:
        hours = (now - impediment["created_at"]).total_seconds() / 3600
        if hours > SLA_HOURS:
            breached += 1

    backlog = fetch_one(
        db,
        """
        SELECT
            SUM(item_type = 'Story') AS stories,
            SUM(item_type = 'Story'
                AND acceptance_criteria IS NOT NULL
                AND TRIM(acceptance_criteria) <> ''
                AND story_points IN (1, 2, 3, 5, 8, 13)
                AND priority IS NOT NULL) AS ready,
            SUM(item_type = 'Story' AND sprint_id IS NULL) AS unassigned
        FROM backlog_items
        """,
    )
    carryover = fetch_one(
        db,
        """
        SELECT COUNT(*) AS count FROM backlog_items
        WHERE carryover_reason IS NOT NULL AND item_type = 'Story'
        """,
    )
    planned = fetch_one(
        db, "SELECT COUNT(*) AS count FROM sprints WHERE status = 'Planned'"
    )
    flow = flow_data(db)
    overrides = wip_overrides_data(db, limit=5)

    return {
        "active_sprint": active_payload,
        "average_velocity": average_velocity(db),
        "flow": {
            "avg_cycle_hours": flow["avg_cycle_hours"],
            "avg_code_review_hours": flow["avg_code_review_hours"],
            "commitment_reliability": flow["commitment_reliability"],
            "cycle_samples": flow["cycle_samples"],
        },
        "impediments": {
            "open": len(open_impediments),
            "sla_breached": breached,
            "sla_hours": SLA_HOURS,
        },
        "wip_overrides": {"total": overrides["total"], "recent": overrides["items"]},
        "backlog": {
            "stories": int(backlog["stories"] or 0),
            "ready": int(backlog["ready"] or 0),
            "unassigned": int(backlog["unassigned"] or 0),
            "carryover": int(carryover["count"] or 0),
        },
        "planned_sprints": int(planned["count"] or 0) if planned else 0,
    }
