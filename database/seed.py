"""Idempotent database seeder for the Scrum Governance Platform.

Usage (from the project root, with MySQL/XAMPP running):

    python database/seed.py

It creates `scrum_governance_db` if needed, runs schema.sql, and inserts a
realistic two-quarter Scrum history: 5 completed sprints, 1 active sprint
mid-flight, a planned sprint, 40+ stories/subtasks, status history, WIP
overrides, retro cards and live impediments (one beyond its 24h SLA).
"""
from __future__ import annotations

import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path

import pymysql
from pymysql.cursors import DictCursor

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))

from config import DB_HOST, DB_NAME, DB_PASSWORD, DB_PORT, DB_USER, DEMO_PASSWORD  # noqa: E402
from security import hash_password  # noqa: E402

SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"

EPICS = [
    (
        "Unified Checkout Experience",
        "Reduce checkout friction across web and mobile with a single, observable payment journey.",
        "In Progress",
    ),
    (
        "Analytics & Reporting Hub",
        "Give revenue teams trustworthy self-serve reporting without engineering tickets.",
        "In Progress",
    ),
    (
        "Customer Self-Service Portal",
        "Let customers manage orders, returns and preferences without contacting support.",
        "Open",
    ),
    (
        "Platform Reliability & Security",
        "Harden the critical purchase path for peak traffic, accessibility and audit readiness.",
        "In Progress",
    ),
]

USERS = [
    ("Priya Raman", "priya@scrumdemo.com", "Product Owner", "PR"),
    ("Marcus Chen", "marcus@scrumdemo.com", "Scrum Master", "MC"),
    ("Aisha Bello", "aisha@scrumdemo.com", "Developer", "AB"),
    ("Diego Alvarez", "diego@scrumdemo.com", "Developer", "DA"),
    ("Lena Fischer", "lena@scrumdemo.com", "Developer", "LF"),
]

# (sprint name, goal, capacity, committed, story specs)
# story spec: (title, points, epic_index, assignee_email_prefix, priority)
COMPLETED_SPRINTS = [
    (
        "Sprint 18 - Foundation",
        "Prove the guest checkout path end-to-end in the sandbox.",
        30,
        26,
        [
            ("Guest checkout entry point", 8, 0, "aisha", "High"),
            ("Address autocomplete for US addresses", 5, 0, "diego", "Medium"),
            ("Payment provider sandbox integration", 5, 0, "lena", "High"),
            ("Checkout telemetry event schema", 3, 1, "aisha", "Medium"),
            ("Cart summary component refresh", 3, 0, "diego", "Low"),
        ],
    ),
    (
        "Sprint 19 - Convenience",
        "Cut repeat-purchase effort with saved methods and clearer confirmation.",
        32,
        30,
        [
            ("Saved payment methods shell", 8, 0, "lena", "High"),
            ("Order confirmation email redesign", 5, 2, "aisha", "Medium"),
            ("Discount code validation service", 8, 0, "diego", "High"),
            ("Mobile checkout layout pass", 5, 0, "lena", "High"),
            ("Tax calculation fallback copy", 2, 0, "aisha", "Low"),
        ],
    ),
    (
        "Sprint 20 - Conversion",
        "Validate a one-page checkout and ship wallet payments.",
        30,
        28,
        [
            ("One-page checkout architecture spike", 13, 0, "diego", "High"),
            ("Apple Pay wallet button", 5, 0, "aisha", "High"),
            ("Fraud signal handoff", 5, 1, "lena", "High"),
            ("Checkout error state audit", 3, 0, "diego", "Medium"),
        ],
    ),
    (
        "Sprint 21 - Post-purchase",
        "Make order tracking and returns self-service for customers.",
        34,
        30,
        [
            ("Real-time order tracking API", 8, 2, "aisha", "High"),
            ("Customer dashboard navigation", 8, 2, "diego", "High"),
            ("Returns self-service flow", 5, 2, "lena", "High"),
            ("Saved addresses management", 5, 2, "aisha", "Medium"),
            ("Analytics event QA harness", 3, 1, "diego", "Medium"),
            ("Support handoff deep links", 2, 2, "lena", "Low"),
        ],
    ),
    (
        "Sprint 22 - Reporting",
        "Launch the first self-serve funnel and export experience.",
        34,
        32,
        [
            ("Reporting export service", 13, 1, "diego", "High"),
            ("Funnel visualization widgets", 8, 1, "lena", "High"),
            ("CSV export streaming", 5, 1, "aisha", "Medium"),
            ("Report scheduling preferences", 3, 1, "diego", "Medium"),
            ("Empty-state copy polish", 1, 1, "lena", "Low"),
        ],
    ),
]

ACTIVE_STORY_SPECS = [
    # title, points, epic, assignee, priority, status
    ("Peak traffic load test", 8, 3, "aisha", "High", "Done"),
    ("Payment retry with idempotency keys", 5, 0, "lena", "High", "Done"),
    ("Inventory reservation race fix", 5, 3, "diego", "High", "Code Review"),
    ("Checkout accessibility remediation", 3, 0, "aisha", "High", "In Progress"),
    ("Observability dashboard for checkout", 3, 3, "diego", "Medium", "To Do"),
    ("Feature flag rollout checklist", 2, 3, "lena", "Medium", "To Do"),
    ("Customer notification preferences", 2, 2, "aisha", "Low", "To Do"),
]

# title, points, epic, priority, acceptance_criteria (None = not ready)
BACKLOG_STORIES = [
    ("Saved payment methods v2", 8, 0, "High", "Shoppers can save, rename and remove cards; PCI scope is unchanged."),
    ("Guest checkout A/B experiment", 5, 0, "Medium", "50/50 split is configurable; conversion and abandonment are tracked daily."),
    ("B2B invoice checkout", 13, 0, "High", "Approved business accounts can pay on invoice terms with audit logging."),
    ("Refund status timeline", 5, 2, "Medium", "Customers see submitted, approved and refunded timestamps per refund."),
    ("Team velocity drill-down filters", 3, 1, "Low", "Reports can filter by team, sprint and issue type without page reloads."),
    ("Localized checkout copy (ES/FR)", 8, 0, "Medium", None),
    ("Wishlist-to-cart merge", None, 2, "High", "Wishlist items merge into an existing cart without duplicates."),
    ("Support chat in checkout", 5, 0, None, "Chat opens with cart context and survives payment step transitions."),
    ("Checkout performance budget alerts", 2, 0, "Medium", "CI fails when LCP or JS payload exceeds the agreed budget."),
    ("Automate checkout regression suite", 3, 0, "Medium", "Smoke suite runs on every PR and blocks merge on payment failures."),
]

SUBTASK_TEMPLATES = [
    ("Write integration tests", 1),
    ("Update API contract", 1),
    ("Add analytics events", 2),
    ("QA exploratory pass", 1),
    ("Design review", 1),
    ("Update runbook", 1),
]

AC_TEMPLATE = (
    "Given the {title} workflow, when a shopper completes the happy path and one "
    "failure path, then the agreed behaviour is observed, analytics events fire "
    "with the correct payload, and no accessibility regressions are introduced."
)


def dt(day: date, hour: int = 9, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour=hour, minute=minute))


def ensure_database() -> None:
    server = pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        charset="utf8mb4",
        autocommit=True,
    )
    try:
        with server.cursor() as cur:
            cur.execute(
                f"CREATE DATABASE IF NOT EXISTS `{DB_NAME}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )

        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        lines = [line for line in schema.splitlines() if not line.strip().startswith("--")]
        statements = [part.strip() for part in "\n".join(lines).split(";") if part.strip()]
        with server.cursor() as cur:
            for statement in statements:
                cur.execute(statement)
        print(f"[ok] Database `{DB_NAME}` reset and schema applied ({len(statements)} statements).")
    finally:
        server.close()


def insert_user(cur, name, email, role, initials) -> int:
    cur.execute(
        """
        INSERT INTO users (name, email, password_hash, role, avatar_initials)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (name, email, hash_password(DEMO_PASSWORD), role, initials),
    )
    return cur.lastrowid


def log(cur, item_id, from_status, to_status, user_id, when: datetime):
    cur.execute(
        """
        INSERT INTO status_history (item_id, from_status, to_status, changed_by, changed_at)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (item_id, from_status, to_status, user_id, when),
    )


def insert_item(
    cur,
    *,
    title,
    item_type="Story",
    epic_id=None,
    sprint_id=None,
    parent_story_id=None,
    description=None,
    acceptance_criteria=None,
    story_points=None,
    priority=None,
    status="Backlog",
    assignee_id=None,
    carryover_reason=None,
    created_at=None,
    updated_at=None,
    backlog_order=0,
) -> int:
    created_at = created_at or datetime.now()
    updated_at = updated_at or created_at
    cur.execute(
        """
        INSERT INTO backlog_items
            (epic_id, sprint_id, parent_story_id, item_type, title, description,
             acceptance_criteria, story_points, priority, status, assignee_id,
             carryover_reason, backlog_order, created_at, updated_at)
        VALUES
            (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            epic_id,
            sprint_id,
            parent_story_id,
            item_type,
            title,
            description,
            acceptance_criteria,
            story_points,
            priority,
            status,
            assignee_id,
            carryover_reason,
            backlog_order,
            created_at,
            updated_at,
        ),
    )
    return cur.lastrowid


def seed(cur) -> dict:
    today = date.today()
    now = datetime.now()

    # ---- users -----------------------------------------------------------
    user_ids = {}
    for name, email, role, initials in USERS:
        user_ids[email] = insert_user(cur, name, email, role, initials)
    po = user_ids["priya@scrumdemo.com"]
    sm = user_ids["marcus@scrumdemo.com"]
    dev_ids = {
        "aisha": user_ids["aisha@scrumdemo.com"],
        "diego": user_ids["diego@scrumdemo.com"],
        "lena": user_ids["lena@scrumdemo.com"],
    }

    # ---- epics -----------------------------------------------------------
    epic_ids = []
    for title, description, status in EPICS:
        cur.execute(
            "INSERT INTO epics (title, description, status, created_at) VALUES (%s, %s, %s, %s)",
            (title, description, status, now - timedelta(days=140)),
        )
        epic_ids.append(cur.lastrowid)

    # ---- sprint calendar -------------------------------------------------
    active_start = today - timedelta(days=7)
    active_end = today + timedelta(days=7)

    windows = []
    end = active_start - timedelta(days=3)
    for _ in range(5):
        start = end - timedelta(days=13)
        windows.append((start, end))
        end = start - timedelta(days=3)
    windows.reverse()

    sprint_ids = []
    for idx, (name, goal, capacity, committed, _stories) in enumerate(COMPLETED_SPRINTS):
        start, finish = windows[idx]
        cur.execute(
            """
            INSERT INTO sprints
                (name, goal, start_date, end_date, capacity_points, committed_points, status, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, 'Completed', %s)
            """,
            (name, goal, start, finish, capacity, committed, dt(start) - timedelta(days=14)),
        )
        sprint_ids.append(cur.lastrowid)

    cur.execute(
        """
        INSERT INTO sprints
            (name, goal, start_date, end_date, capacity_points, committed_points, status, created_at)
        VALUES (%s, %s, %s, %s, 30, 28, 'Active', %s)
        """,
        (
            "Sprint 23 - Peak Readiness",
            "Remove peak-season purchase blockers while keeping WIP and scope honest.",
            active_start,
            active_end,
            dt(active_start) - timedelta(days=14),
        ),
    )
    active_sprint_id = cur.lastrowid
    sprint_ids.append(active_sprint_id)

    planned_start = active_end + timedelta(days=3)
    planned_end = planned_start + timedelta(days=13)
    cur.execute(
        """
        INSERT INTO sprints
            (name, goal, start_date, end_date, capacity_points, committed_points, status, created_at)
        VALUES (%s, %s, %s, %s, 29, 0, 'Planned', %s)
        """,
        (
            "Sprint 24 - Growth Experiments",
            "Test guest-checkout incentives without destabilising the purchase path.",
            planned_start,
            planned_end,
            now,
        ),
    )
    planned_sprint_id = cur.lastrowid

    story_ids: dict[str, int] = {}
    timeline_by_story: dict[int, dict] = {}
    order = 0

    # ---- completed sprint stories + histories ---------------------------
    for s_idx, (name, _goal, _capacity, _committed, stories) in enumerate(COMPLETED_SPRINTS):
        start, finish = windows[s_idx]
        sprint_id = sprint_ids[s_idx]
        start_dt = dt(start, 9)
        for idx, (title, points, epic_idx, dev, priority) in enumerate(stories):
            assignee = dev_ids[dev]
            created = start_dt - timedelta(days=12, hours=idx)
            order += 1
            item_id = insert_item(
                cur,
                title=title,
                epic_id=epic_ids[epic_idx],
                sprint_id=sprint_id,
                description=f"Deliver {title.lower()} for the {EPICS[epic_idx][0]} initiative.",
                acceptance_criteria=AC_TEMPLATE.format(title=title.lower()),
                story_points=points,
                priority=priority,
                status="Done",
                assignee_id=assignee,
                created_at=created,
                updated_at=finish,
                backlog_order=order,
            )
            story_ids[title] = item_id

            in_progress = start_dt + timedelta(
                days=1 + (idx * 2 + s_idx) % 5, hours=(idx * 3) % 8
            )
            review = in_progress + timedelta(hours=10 + ((idx * 7 + s_idx * 3) % 22))
            done = review + timedelta(hours=8 + ((idx * 5 + s_idx * 4) % 20))
            latest = dt(finish, 18)
            if done > latest:
                done = latest
            if review >= done:
                review = done - timedelta(hours=4)

            log(cur, item_id, None, "Backlog", po, created)
            log(cur, item_id, "Backlog", "To Do", sm, start_dt)
            log(cur, item_id, "To Do", "In Progress", assignee, in_progress)
            log(cur, item_id, "In Progress", "Code Review", assignee, review)
            log(cur, item_id, "Code Review", "Done", assignee, done)
            timeline_by_story[item_id] = {
                "sprint_id": sprint_id,
                "epic_id": epic_ids[epic_idx],
                "assignee": assignee,
                "created": created,
                "start": start_dt,
                "in_progress": in_progress,
                "review": review,
                "done": done,
                "status": "Done",
                "kind": "completed",
            }

    # ---- active sprint stories + histories ------------------------------
    active_start_dt = dt(active_start, 9)
    active_story_ids = []
    for idx, (title, points, epic_idx, dev, priority, status_value) in enumerate(ACTIVE_STORY_SPECS):
        assignee = dev_ids[dev]
        created = active_start_dt - timedelta(days=16 - idx)
        order += 1
        item_id = insert_item(
            cur,
            title=title,
            epic_id=epic_ids[epic_idx],
            sprint_id=active_sprint_id,
            description=f"Deliver {title.lower()} as part of peak-readiness hardening.",
            acceptance_criteria=AC_TEMPLATE.format(title=title.lower()),
            story_points=points,
            priority=priority,
            status=status_value,
            assignee_id=assignee,
            created_at=created,
            updated_at=now if status_value != "To Do" else active_start_dt,
            backlog_order=order,
        )
        story_ids[title] = item_id
        active_story_ids.append(item_id)

        log(cur, item_id, None, "Backlog", po, created)
        log(cur, item_id, "Backlog", "To Do", sm, active_start_dt)

        timeline = {
            "sprint_id": active_sprint_id,
            "epic_id": epic_ids[epic_idx],
            "assignee": assignee,
            "created": created,
            "start": active_start_dt,
            "status": status_value,
            "kind": "active",
            "in_progress": None,
            "review": None,
            "done": None,
        }

        if status_value == "Done":
            in_progress = active_start_dt + timedelta(days=1 + idx, hours=1)
            review = in_progress + timedelta(hours=14 + idx * 3)
            done = review + timedelta(hours=10 + idx * 4)
            log(cur, item_id, "To Do", "In Progress", assignee, in_progress)
            log(cur, item_id, "In Progress", "Code Review", assignee, review)
            log(cur, item_id, "Code Review", "Done", assignee, done)
            timeline.update(in_progress=in_progress, review=review, done=done)
        elif status_value == "Code Review":
            in_progress = active_start_dt + timedelta(days=2, hours=1)
            review = active_start_dt + timedelta(days=5, hours=6)
            log(cur, item_id, "To Do", "In Progress", assignee, in_progress)
            log(cur, item_id, "In Progress", "Code Review", assignee, review)
            timeline.update(in_progress=in_progress, review=review)
        elif status_value == "In Progress":
            in_progress = active_start_dt + timedelta(days=4, hours=2)
            log(cur, item_id, "To Do", "In Progress", assignee, in_progress)
            timeline.update(in_progress=in_progress)

        timeline_by_story[item_id] = timeline

    # ---- product backlog stories ----------------------------------------
    backlog_created = now - timedelta(days=20)
    for idx, (title, points, epic_idx, priority, ac) in enumerate(BACKLOG_STORIES):
        assignee = dev_ids[["aisha", "diego", "lena"][idx % 3]]
        order += 1
        item_id = insert_item(
            cur,
            title=title,
            epic_id=epic_ids[epic_idx],
            description=f"Unrefined candidate for the {EPICS[epic_idx][0]} roadmap.",
            acceptance_criteria=ac,
            story_points=points,
            priority=priority,
            status="Backlog",
            assignee_id=assignee if idx % 2 == 0 else None,
            created_at=backlog_created + timedelta(days=idx),
            updated_at=backlog_created + timedelta(days=idx),
            backlog_order=order,
        )
        story_ids[title] = item_id
        log(cur, item_id, None, "Backlog", po, backlog_created + timedelta(days=idx))

    # ---- subtasks --------------------------------------------------------
    for item_id, info in timeline_by_story.items():
        if info["kind"] == "completed":
            subtask_count = 2 if info["status"] == "Done" else 1
            subtask_status = "Done"
        elif info["kind"] == "active":
            subtask_count = 1 if info["status"] in {"In Progress", "Code Review", "Done"} else 0
            subtask_status = info["status"]
        else:
            subtask_count = 0
            subtask_status = "Backlog"

        for s_idx in range(subtask_count):
            template_title, subtask_points = SUBTASK_TEMPLATES[(item_id + s_idx) % len(SUBTASK_TEMPLATES)]
            title = f"{template_title} - story {item_id}"
            created = info["created"] + timedelta(hours=1 + s_idx)
            order += 1
            subtask_id = insert_item(
                cur,
                title=title,
                item_type="Subtask",
                epic_id=info["epic_id"],
                sprint_id=info["sprint_id"],
                parent_story_id=item_id,
                description="Supporting task for the parent story.",
                acceptance_criteria="Task completed, reviewed, and reflected in the parent story.",
                story_points=subtask_points,
                priority="Medium",
                status=subtask_status,
                assignee_id=info["assignee"],
                created_at=created,
                updated_at=info.get("done") or now,
                backlog_order=order,
            )
            log(cur, subtask_id, None, "Backlog", po, created)
            log(cur, subtask_id, "Backlog", "To Do", sm, info["start"])
            if subtask_status == "Done" and info.get("done"):
                log(cur, subtask_id, "To Do", "In Progress", info["assignee"], info["in_progress"] or info["start"])
                log(cur, subtask_id, "In Progress", "Done", info["assignee"], info["done"])
            elif subtask_status == "Code Review" and info.get("review"):
                log(cur, subtask_id, "To Do", "In Progress", info["assignee"], info["in_progress"] or info["start"])
                log(cur, subtask_id, "In Progress", "Code Review", info["assignee"], info["review"])
            elif subtask_status == "In Progress" and info.get("in_progress"):
                log(cur, subtask_id, "To Do", "In Progress", info["assignee"], info["in_progress"])

    # Backlog subtasks for two ready candidates
    for title in ("Saved payment methods v2", "Guest checkout A/B experiment"):
        parent_id = story_ids[title]
        parent = next((v for k, v in timeline_by_story.items() if k == parent_id), None)
        order += 1
        subtask_id = insert_item(
            cur,
            title=f"Refinement notes - {title}",
            item_type="Subtask",
            epic_id=epic_ids[0],
            parent_story_id=parent_id,
            acceptance_criteria="Notes reviewed in backlog refinement.",
            story_points=1,
            priority="Medium",
            status="Backlog",
            created_at=backlog_created - timedelta(days=2),
            backlog_order=order,
        )
        log(cur, subtask_id, None, "Backlog", po, backlog_created - timedelta(days=2))

    # ---- impediments -----------------------------------------------------
    sla_breach_id = story_ids["Inventory reservation race fix"]
    recent_id = story_ids["Checkout accessibility remediation"]
    cur.execute(
        """
        INSERT INTO impediments
            (item_id, sprint_id, description, severity, raised_by, status, created_at, resolved_at)
        VALUES (%s, %s, %s, %s, %s, 'Open', %s, NULL)
        """,
        (
            sla_breach_id,
            active_sprint_id,
            "Payment provider sandbox returns intermittent 503s during reservation tests; idempotency checks cannot be verified.",
            "Critical",
            dev_ids["diego"],
            now - timedelta(hours=31, minutes=20),
        ),
    )
    cur.execute(
        """
        INSERT INTO impediments
            (item_id, sprint_id, description, severity, raised_by, status, created_at, resolved_at)
        VALUES (%s, %s, %s, %s, %s, 'Open', %s, NULL)
        """,
        (
            recent_id,
            active_sprint_id,
            "Accessibility vendor has not delivered the WCAG report for the new address drawer.",
            "Medium",
            dev_ids["aisha"],
            now - timedelta(hours=3, minutes=10),
        ),
    )
    s3_start = windows[2][0]
    s5_start = windows[4][0]
    cur.execute(
        """
        INSERT INTO impediments
            (item_id, sprint_id, description, severity, raised_by, status, created_at, resolved_at)
        VALUES (%s, %s, %s, %s, %s, 'Resolved', %s, %s)
        """,
        (
            story_ids["Fraud signal handoff"],
            sprint_ids[2],
            "Fraud vendor key rotation blocked QA for half a day.",
            "Critical",
            dev_ids["lena"],
            dt(s3_start, 11),
            dt(s3_start, 20),
        ),
    )
    cur.execute(
        """
        INSERT INTO impediments
            (item_id, sprint_id, description, severity, raised_by, status, created_at, resolved_at)
        VALUES (%s, %s, %s, %s, %s, 'Resolved', %s, %s)
        """,
        (
            story_ids["Funnel visualization widgets"],
            sprint_ids[4],
            "Chart library licence confirmation delayed the first build.",
            "Low",
            dev_ids["lena"],
            dt(s5_start, 10),
            dt(s5_start, 16),
        ),
    )

    # ---- WIP overrides (audit trail) ------------------------------------
    cur.execute(
        """
        INSERT INTO wip_overrides (sprint_id, column_name, overridden_by, reason, created_at)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (
            active_sprint_id,
            "Code Review",
            sm,
            "Critical payment defect: allowed a second reviewer-led card in flight to avoid a peak-season regression.",
            now - timedelta(hours=9),
        ),
    )
    cur.execute(
        """
        INSERT INTO wip_overrides (sprint_id, column_name, overridden_by, reason, created_at)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (
            sprint_ids[3],
            "In Progress",
            sm,
            "External audit deadline required a short-lived fourth card in progress.",
            dt(windows[3][0], 14) + timedelta(days=4),
        ),
    )

    # ---- retrospectives --------------------------------------------------
    def retro(sprint_id, category, content, author, converted=None, created=None):
        cur.execute(
            """
            INSERT INTO retrospectives
                (sprint_id, category, content, created_by, converted_to_item_id, created_at)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (sprint_id, category, content, author, converted, created or now),
        )

    s4_end = windows[3][1]
    s5_end = windows[4][1]
    retro(sprint_ids[3], "Went Well", "Pairing on the checkout spike removed three days of rework.", dev_ids["aisha"], created=dt(s4_end, 16))
    retro(sprint_ids[3], "Went Well", "Daily blocker sweep kept the WIP board inside its limits.", sm, created=dt(s4_end, 16, 5))
    retro(sprint_ids[3], "Needs Improvement", "Code review queue peaked at four cards on Thursday.", dev_ids["lena"], created=dt(s4_end, 16, 10))
    retro(sprint_ids[3], "Needs Improvement", "Acceptance criteria were still being clarified after sprint start.", dev_ids["diego"], created=dt(s4_end, 16, 15))
    retro(
        sprint_ids[3],
        "Action Item",
        "Add a performance budget check to CI before the next sprint.",
        po,
        converted=story_ids["Checkout performance budget alerts"],
        created=dt(s4_end, 16, 20),
    )
    retro(sprint_ids[4], "Went Well", "Rolling velocity guided a realistic 30-point commitment.", sm, created=dt(s5_end, 16))
    retro(sprint_ids[4], "Went Well", "Design QA happened before code review, not after.", dev_ids["lena"], created=dt(s5_end, 16, 5))
    retro(sprint_ids[4], "Needs Improvement", "Two stories carried silent API dependencies into day three.", dev_ids["aisha"], created=dt(s5_end, 16, 10))
    retro(
        sprint_ids[4],
        "Action Item",
        "Automate the checkout regression suite before peak season.",
        dev_ids["diego"],
        converted=story_ids["Automate checkout regression suite"],
        created=dt(s5_end, 16, 15),
    )
    retro(
        sprint_ids[4],
        "Action Item",
        "Add a feature flag rollout checklist to every risky release.",
        sm,
        converted=story_ids["Feature flag rollout checklist"],
        created=dt(s5_end, 16, 20),
    )
    retro(active_sprint_id, "Went Well", "The load test caught the reservation race before it reached production.", dev_ids["aisha"], created=now - timedelta(days=2))
    retro(active_sprint_id, "Needs Improvement", "The payment provider sandbox has been unstable for two days.", dev_ids["diego"], created=now - timedelta(hours=30))
    retro(
        active_sprint_id,
        "Action Item",
        "Schedule a pairing session on the inventory race fix and document the idempotency contract.",
        sm,
        created=now - timedelta(hours=20),
    )

    return {
        "users": len(USERS),
        "epics": len(EPICS),
        "sprints": len(sprint_ids) + 1,
        "active_sprint_id": active_sprint_id,
        "planned_sprint_id": planned_sprint_id,
    }


def main() -> None:
    ensure_database()
    conn = pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        charset="utf8mb4",
        autocommit=False,
        cursorclass=DictCursor,
    )
    try:
        with conn.cursor() as cur:
            summary = seed(cur)
        conn.commit()
        with conn.cursor() as cur:
            counts = {}
            for table in (
                "users",
                "epics",
                "sprints",
                "backlog_items",
                "status_history",
                "impediments",
                "retrospectives",
                "wip_overrides",
            ):
                cur.execute(f"SELECT COUNT(*) AS count FROM {table}")
                counts[table] = cur.fetchone()["count"]
        print("[ok] Seed data committed.")
        print(f"     Sprints: {summary['sprints']} (active id={summary['active_sprint_id']})")
        print(f"     Users: {summary['users']} | Epics: {summary['epics']}")
        print(
            "     Rows: "
            + ", ".join(f"{table}={count}" for table, count in counts.items())
        )
        print("\nDemo logins (password: %s)" % DEMO_PASSWORD)
        print("  Product Owner : priya@scrumdemo.com")
        print("  Scrum Master  : marcus@scrumdemo.com")
        print("  Developer     : aisha@scrumdemo.com")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
