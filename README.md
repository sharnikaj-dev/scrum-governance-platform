# ScrumGuard - Agile Execution & Scrum Governance System

A complete, locally runnable Scrum governance platform. The React front end is a real operational console, and the FastAPI back end enforces every Scrum rule server-side: Definition of Ready, sprint capacity, WIP limits with audited overrides, impediment SLAs, carryover discipline and delivery analytics.

No external services, no placeholder screens, no client-only guardrails.

---

## 1. What is included

| Layer | Technology | Location |
| --- | --- | --- |
| Front end | React 18 + Vite 6 + Recharts | `frontend/` |
| Back end | FastAPI + SQLAlchemy 2 + PyMySQL | `backend/` |
| Database | MySQL / MariaDB (XAMPP compatible) | `database/schema.sql`, `database/seed.py` |
| Demo data | Seeder with 5 users, 4 epics, 7 sprints, 98 work items | `database/seed.py` |

### Product surfaces

- **Backlog & DoR** - epics, product backlog, refinement form, live Definition of Ready verdicts, DoR gate failures with exact missing criteria, sprint placement and capacity radar.
- **Sprint Planning** - sprint calendar, sprint goal, scope vs capacity, 3-sprint rolling velocity recommendation, add/remove scope, start sprint, close sprint with mandatory carryover reasons.
- **Active Board** - drag-and-drop or button-based Kanban, legal transition enforcement, live WIP counters, Scrum Master override modal with audit reason, card detail drawer with subtasks, impediments and full status history.
- **Impediments** - live aging timers, 24-hour SLA calculation, breach highlighting, resolution timestamps and escalation guidance.
- **Retrospective** - Went Well / Needs Improvement / Action Item board, card capture, and conversion of action items into DoR-ready backlog stories.
- **Analytics** - sprint burndown, committed vs completed velocity, average cycle time, code-review wait time, commitment reliability, WIP override audit and slowest stories.

---

## 2. Prerequisites

- **Node.js 18+** (tested with Node 26) and npm
- **Python 3.11+** (tested with Python 3.14)
- **MySQL 8 or MariaDB 10.4+**, default credentials assumed: `root` with an empty password
- XAMPP is fine; the default database name is `scrum_governance_db`

Verify the tools:

```powershell
node --version
npm --version
python --version
```

---

## 3. Quick start (Windows / PowerShell)

All commands below assume the project folder is the current directory:

```powershell
cd "C:\Users\user\OneDrive\Dokumen\Default Project\scrum-governance-platform"
```

### Step 1 - Start MySQL

Use XAMPP Control Panel and start **MySQL**, or run:

```powershell
& "C:\xampp\mysql_start.bat"
```

Confirm port 3306 is listening:

```powershell
Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -InformationLevel Quiet
```

Expected: `True`.

### Step 2 - Create the Python environment and install the back end

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

### Step 3 - Create and seed the database

```powershell
.\.venv\Scripts\python.exe database\seed.py
```

This command is **destructive by design**: it drops and recreates the tables in `scrum_governance_db`, then inserts the full demo data set. Run it whenever you want a clean demo.

Expected output:

```text
[ok] Database `scrum_governance_db` reset and schema applied (23 statements).
[ok] Seed data committed.
     Sprints: 7 (active id=6)
     Users: 5 | Epics: 4
     Rows: users=5, epics=4, sprints=7, backlog_items=98,
           status_history=375, impediments=4, retrospectives=13, wip_overrides=2
```

If you prefer to apply the schema manually first, it is safe to run:

```powershell
Get-Content database\schema.sql | & "C:\xampp\mysql\bin\mysql.exe" -u root
.\.venv\Scripts\python.exe database\seed.py
```

The seeder also applies `schema.sql` on its own.

### Step 4 - Run the API

Open a second terminal:

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 5001 --reload
```

Check it:

```powershell
(Invoke-RestMethod -Uri "http://127.0.0.1:5001/api/health").status
```

Expected: `healthy`.

Interactive API documentation: <http://127.0.0.1:5001/docs>

> Port **5001** is used because port 5000 is often occupied on Windows and macOS. You can override it with `BACKEND_PORT`.

### Step 5 - Run the front end

Open a third terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>.

Vite proxies `/api` to `http://127.0.0.1:5001`, so no CORS configuration is needed during development.

### Step 6 - Sign in

Use the role buttons on the login page for one-click demo access, or sign in with any account below. The password for every account is **`demo123`**.

| Role | Name | Email |
| --- | --- | --- |
| Product Owner | Priya Raman | `priya@scrumdemo.com` |
| Scrum Master | Marcus Chen | `marcus@scrumdemo.com` |
| Developer | Aisha Bello | `aisha@scrumdemo.com` |
| Developer | Diego Alvarez | `diego@scrumdemo.com` |
| Developer | Lena Fischer | `lena@scrumdemo.com` |

The **Demo role** switcher in the top bar re-issues a real token for the chosen role, so permissions change immediately without signing out.

---

## 4. Production-style front-end build

```powershell
cd frontend
npm run build
```

The build output goes to `frontend/dist/`.

When serving the built files without the Vite dev proxy, point the client at the API explicitly. Create `frontend/.env` before building:

```text
VITE_API_URL=http://127.0.0.1:5001/api
```

Then build and preview:

```powershell
npm run build
npm run preview
```

The API already allows CORS from any origin by default. Restrict it with the `CORS_ORIGINS` environment variable in production.

---

## 5. Configuration

The back end reads environment variables, with safe local defaults:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB_HOST` | `127.0.0.1` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` | `root` | MySQL user |
| `DB_PASSWORD` | empty | MySQL password |
| `DB_NAME` | `scrum_governance_db` | Database name |
| `SCRUM_SECRET_KEY` | local development key | HMAC token signing key |
| `TOKEN_TTL_HOURS` | `24` | Bearer token lifetime |
| `DEMO_PASSWORD` | `demo123` | Password returned by the demo-login helper |
| `BACKEND_HOST` | `127.0.0.1` | API bind host |
| `BACKEND_PORT` | `5001` | API bind port |
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins |

Example with a password-protected MySQL install:

```powershell
$env:DB_PASSWORD = "your-mysql-root-password"
.\.venv\Scripts\python.exe database\seed.py
cd backend
..\.venv\Scripts\python.exe -m uvicorn app:app --port 5001
```

---

## 6. Roles and permissions

| Capability | Product Owner | Scrum Master | Developer |
| --- | --- | --- | --- |
| View backlog, board, analytics, retro | Yes | Yes | Yes |
| Create epics, stories and subtasks | Yes | Yes | No |
| Refine items and set DoR fields | Yes | Yes | No |
| Plan items into a sprint | Yes | Yes | No |
| Exceed sprint capacity | **No** (HTTP 400) | Yes, with warning | **No** |
| Move cards through the board | Yes | Yes | Yes |
| Exceed a WIP limit | **No** (HTTP 409) | Yes, with mandatory reason | **No** |
| Start and close sprints | Yes | Yes | No |
| Log and resolve impediments | Yes | Yes | Yes |
| Add retrospective cards | Yes | Yes | Yes |
| Convert action items to stories | Yes | Yes | No |
| View WIP override audit | Yes | Yes | Yes |

Passwords are stored as PBKDF2-HMAC-SHA256 hashes with per-user salts. API authentication uses HMAC-SHA256 signed bearer tokens. This is a self-contained demo implementation, not a replacement for an enterprise identity provider.

---

## 7. Enforced guardrails

All rules are implemented in `backend/guardrails.py` and applied by the API, regardless of what the UI allows.

### 7.1 Definition of Ready (DoR)

Every story entering a sprint must have:

1. Non-empty acceptance criteria
2. Story points in `{1, 2, 3, 5, 8, 13}`
3. An explicit priority of `High`, `Medium` or `Low`

A failing assignment returns **HTTP 400** with the exact missing criteria:

```json
{
  "detail": {
    "code": "DOR_NOT_READY",
    "message": "Story does not meet the Definition of Ready and cannot enter a sprint.",
    "missing": [
      "Acceptance criteria are empty",
      "Priority is not set"
    ],
    "checks": [
      { "criterion": "Acceptance criteria provided", "passed": false },
      { "criterion": "Story points in [1, 2, 3, 5, 8, 13]", "passed": true },
      { "criterion": "Priority set", "passed": false }
    ]
  }
}
```

Check any item directly:

```powershell
# after logging in and storing the token in $token
Invoke-RestMethod -Uri "http://127.0.0.1:5001/api/backlog/37/dor" -Headers @{ Authorization = "Bearer $token" }
```

### 7.2 Capacity and rolling velocity

- A sprint stores `capacity_points`.
- The planning signal is the average completed points of the last three completed sprints.
- Adding a story computes projected scope = current scope + new points.
- If projected scope exceeds capacity, the API warns. If the caller is **not** a Scrum Master, the assignment is rejected with **HTTP 400** `CAPACITY_EXCEEDED`.
- Scrum Masters may deliberately over-commit; the server still returns the warning and stores the resulting scope.
- If projected scope is above the rolling velocity average (but within capacity), a non-blocking `ABOVE_ROLLING_VELOCITY` warning is returned.

Seeded velocity history is 24, 28, 26, 31 and 30 points. The 3-sprint rolling recommendation is **29 points**.

### 7.3 WIP limits and audited overrides

WIP limits are stored in the `wip_config` table:

| Column | Limit |
| --- | --- |
| In Progress | 3 |
| Code Review | 2 |

- Moving a third story into a full **In Progress** column, or a third story into a full **Code Review** column, returns **HTTP 409** with `code: "WIP_LIMIT_EXCEEDED"`.
- A Developer or Product Owner can never override the limit.
- A Scrum Master must supply a non-empty `override_reason`. The override is inserted into `wip_overrides` with sprint, column, actor, reason and timestamp.
- The move then succeeds and the board response includes `wip_override` with the override id.
- Overrides appear in the board audit panel and in Analytics.

Only legal transitions are accepted: `To Do -> In Progress`, `In Progress -> To Do / Code Review`, `Code Review -> In Progress / Done`, and `Done -> In Progress` (reopen).

### 7.4 Status history

Every card transition writes a row to `status_history` with:

- item id
- from status and to status
- actor (`changed_by`)
- timestamp

Creation, sprint assignment, unassignment, start-of-sprint activation, card moves and carryover all log history. Burndown and cycle-time analytics are reconstructed from these rows rather than from manually entered status reports.

### 7.5 Impediment SLA

- The SLA is **24 hours** from `created_at`.
- Every read computes `hours_open`, `sla_breached` and `overdue_hours` live from database timestamps.
- Resolving an impediment sets `resolved_at` and stops the clock.
- The seeded workspace contains two open impediments, one deliberately older than 24 hours, so the SLA breach states are visible immediately.

### 7.6 Sprint closure and carryover

Closing a sprint requires a valid reason for **every incomplete story**:

- `Scope Creep`
- `Underestimated`
- `External Dependency`
- `Technical Blocker`

If any incomplete story lacks a reason, the API returns **HTTP 400** `CARRYOVER_REASON_REQUIRED` and lists the missing stories. On success:

- Incomplete stories and their subtasks return to the product backlog (`sprint_id = NULL`, status `Backlog`) with `carryover_reason` set.
- Their transitions are logged in `status_history`.
- Completed stories keep their sprint reference so velocity and reliability remain accurate.
- The sprint becomes `Completed`.
- The committed baseline is preserved in `sprints.committed_points`.

Only one sprint may be active at a time, and sprint date windows may not overlap other planned or active sprints.

### 7.7 Demo flow to see the guardrails live

1. Sign in as **Product Owner**.
2. Open **Backlog & DoR**, filter **Needs refinement**, and press **Plan** on a story with missing criteria. The server rejects it with the exact missing fields.
3. Open **Active Board**. The seeded sprint starts with 1 card in **In Progress** and 1 in **Code Review**. Move enough cards to fill a column, then try one more:
   - Developer/PO gets HTTP 409 and a blocking toast.
   - Scrum Master gets the override dialog; enter a reason to move the card and write the audit record.
4. Open **Impediments**. One open blocker is already beyond 24h. Resolve it to stop the SLA clock.
5. Open **Sprint Planning**, select the active sprint, choose **Close sprint**, provide carryover reasons and confirm. Incomplete work returns to the backlog tagged with the reason.
6. Open **Analytics** to inspect burndown, velocity, cycle time, reliability and the WIP override audit.

Re-run `.\.venv\Scripts\python.exe database\seed.py` at any time to restore the pristine demo state.

---

## 8. API overview

Base URL: `http://127.0.0.1:5001`

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Email and password login |
| `POST` | `/api/auth/demo-login` | One-click demo login by role |
| `GET` | `/api/auth/users` | Demo users and password hint |
| `GET` | `/api/auth/me` | Current authenticated user |
| `GET` | `/api/epics` | Epics with story counts and points |
| `POST` | `/api/epics` | Create epic (PO / SM) |
| `GET` | `/api/backlog` | Filter by `sprint_id`, `status`, `item_type`, `epic_id`, `search`, `unassigned` |
| `POST` | `/api/backlog` | Create story or subtask (PO / SM) |
| `GET` | `/api/backlog/{id}` | Item with subtasks, history and impediments |
| `GET` | `/api/backlog/{id}/dor` | DoR verdict |
| `PATCH` | `/api/backlog/{id}` | Refine item (PO / SM) |
| `DELETE` | `/api/backlog/{id}` | Delete item (PO only) |
| `POST` | `/api/backlog/{id}/assign` | Plan into sprint with DoR and capacity checks (PO / SM) |
| `POST` | `/api/backlog/{id}/unassign` | Return to backlog (PO / SM) |
| `POST` | `/api/backlog/{id}/status` | Move card with transition and WIP checks |
| `GET` | `/api/sprints` | Sprint summaries |
| `GET` | `/api/sprints/recommendation` | 3-sprint velocity recommendation |
| `GET` | `/api/sprints/{id}` | Sprint detail, items, WIP and incomplete stories |
| `GET` | `/api/sprints/{id}/board` | Board columns, WIP, overrides and read-only flag |
| `POST` | `/api/sprints` | Create planned sprint (PO / SM) |
| `POST` | `/api/sprints/{id}/start` | Start sprint (PO / SM) |
| `POST` | `/api/sprints/{id}/close` | Close with carryover decisions (PO / SM) |
| `GET` | `/api/impediments` | Impediments with SLA enrichment |
| `POST` | `/api/impediments` | Log an impediment |
| `PATCH` | `/api/impediments/{id}/resolve` | Resolve and stop SLA clock |
| `PATCH` | `/api/impediments/{id}/reopen` | Reopen an impediment |
| `GET` | `/api/retrospectives` | Retro cards for a sprint |
| `POST` | `/api/retrospectives` | Add a retro card |
| `POST` | `/api/retrospectives/{id}/convert` | Convert action item to backlog story (PO / SM) |
| `GET` | `/api/analytics/summary` | Dashboard summary |
| `GET` | `/api/analytics/burndown` | Burndown for `sprint_id` or the active sprint |
| `GET` | `/api/analytics/velocity` | Velocity history and rolling average |
| `GET` | `/api/analytics/flow` | Cycle time, review time and reliability |
| `GET` | `/api/analytics/wip-overrides` | WIP override audit |
| `GET` | `/api/health` | API and database health |

All routes except `/`, `/api/health` and the auth entry points require `Authorization: Bearer <token>`.

### Quick PowerShell smoke test

```powershell
$base = "http://127.0.0.1:5001"
$login = Invoke-RestMethod -Uri "$base/api/auth/demo-login" -Method Post `
  -ContentType "application/json" -Body '{"role":"Scrum Master"}'
$headers = @{ Authorization = "Bearer $($login.token)" }

(Invoke-RestMethod -Uri "$base/api/analytics/summary" -Headers $headers).active_sprint.name
(Invoke-RestMethod -Uri "$base/api/backlog" -Headers $headers).items.Count
(Invoke-RestMethod -Uri "$base/api/impediments" -Headers $headers).summary
```

Seeded expectations:

- Active sprint: `Sprint 23 - Peak Readiness`
- 98 work items (stories + subtasks), including 5 completed sprints of 24/28/26/31/30 points
- 2 open impediments, 1 SLA breach
- 4 epics, 7 sprints, 13 retro cards, 2 WIP overrides

---

## 9. Project structure

```text
scrum-governance-platform/
├─ README.md
├─ database/
│  ├─ schema.sql              # tables, keys, indexes, WIP seed config
│  └─ seed.py                 # destructive reset + complete demo data
├─ backend/
│  ├─ app.py                  # FastAPI assembly, CORS, health, validation
│  ├─ config.py               # environment-based configuration
│  ├─ db.py                   # SQLAlchemy engine + query helpers
│  ├─ security.py             # PBKDF2 hashing + HMAC bearer tokens
│  ├─ deps.py                 # authentication and role dependencies
│  ├─ guardrails.py           # DoR, capacity, WIP, SLA and carryover rules
│  ├─ requirements.txt
│  ├─ routes/
│  │  ├─ auth_routes.py
│  │  ├─ backlog_routes.py
│  │  ├─ sprint_routes.py
│  │  ├─ impediment_routes.py
│  │  ├─ retro_routes.py
│  │  └─ analytics_routes.py
│  └─ services/
│     ├─ item_service.py      # item enrichment and status logging
│     └─ analytics_service.py # burndown, velocity, flow, summary
└─ frontend/
   ├─ index.html
   ├─ package.json
   ├─ vite.config.js
   └─ src/
      ├─ main.jsx
      ├─ App.jsx
      ├─ api/client.js
      ├─ context/
      │  ├─ AuthContext.jsx
      │  └─ ToastContext.jsx
      ├─ components/
      │  ├─ Navbar.jsx
      │  ├─ BacklogBoard.jsx
      │  ├─ SprintPlanning.jsx
      │  ├─ ActiveSprintKanban.jsx
      │  ├─ ImpedimentPanel.jsx
      │  ├─ RetroBoard.jsx
      │  ├─ AnalyticsDashboard.jsx
      │  └─ ui.jsx
      └─ styles/app.css
```

---

## 10. Data model

Core tables:

- `users` - role, email, PBKDF2 password hash, avatar initials
- `epics` - product themes and status
- `sprints` - name, goal, dates, capacity, status, committed-points snapshot
- `backlog_items` - stories and subtasks, estimates, priority, status, sprint, assignee, carryover reason
- `status_history` - immutable transition log used by burndown and flow metrics
- `impediments` - story or sprint blockers, severity, status, resolved timestamp
- `retrospectives` - sprint cards and converted-story references
- `wip_config` - per-column WIP limits
- `wip_overrides` - audited Scrum Master exceptions

Foreign keys protect epic, parent story, sprint, assignee, actor and retro conversion relationships. Indexes cover sprint status, item status, parent story, status-history item/time and impediment status.

Analytics definitions:

- **Burndown**: ideal remaining points across the sprint window vs actual remaining points. Actual completion uses the first `Done` transition per story inside the sprint window.
- **Velocity**: completed points per completed sprint; active sprint appears as in-progress context.
- **Commitment reliability**: completed points divided by the committed-points snapshot taken at sprint start.
- **Cycle time**: first `In Progress` transition to first subsequent `Done` transition.
- **Code review wait**: first `Code Review` transition to `Done` inside the same cycle.
- **Rolling velocity**: average completed points of the last three completed sprints; used as the next capacity recommendation.

---

## 11. Troubleshooting

**`Can't connect to MySQL server on '127.0.0.1'`**

Start MySQL in XAMPP or run:

```powershell
& "C:\xampp\mysql_start.bat"
Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -InformationLevel Quiet
```

**`Access denied for user 'root'@'localhost'`**

Set `DB_PASSWORD` before seeding and running the API:

```powershell
$env:DB_PASSWORD = "your-password"
```

**`Port 5001 is already in use`**

Stop the previous API process or choose another port, then update `frontend/vite.config.js` proxy target (or set `VITE_API_URL`).

```powershell
Get-NetTCPConnection -LocalPort 5001 -State Listen |
  Select-Object -ExpandProperty OwningProcess |
  ForEach-Object { Stop-Process -Id $_ -Force }
```

**Front end says it cannot reach the API**

Confirm <http://127.0.0.1:5001/api/health> returns `healthy`. The Vite dev server must be started from `frontend/` so the `/api` proxy is active.

**Want a clean demo again**

```powershell
.\.venv\Scripts\python.exe database\seed.py
```

**Reset the whole schema manually**

```powershell
Get-Content database\schema.sql | & "C:\xampp\mysql\bin\mysql.exe" -u root
```

The schema file creates the database if missing and recreates the application tables.

---

## 12. Security and scope notes

- This project is designed for local demonstration and evaluation.
- Tokens are stateless HMAC signatures with a 24-hour lifetime; there is no refresh-token or revocation list.
- The demo password is intentionally weak and shared.
- CORS is permissive by default; set `CORS_ORIGINS` to a strict list for any shared deployment.
- All role checks are performed server-side, but the UI also hides actions a role cannot perform to keep the workflow understandable.
