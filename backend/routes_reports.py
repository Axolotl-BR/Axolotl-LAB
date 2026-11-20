"""Reports: números calculados na hora a partir do banco. Finanças só para ADMIN/MANAGER."""
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from deps import aware, current_user, get_db
from models import TASK_STATUSES, Project, Task, User
from routes_finance import month_totals

router = APIRouter(prefix="/api", dependencies=[Depends(current_user)])
WEEKS = 8


@router.get("/reports")
def reports(user: User = Depends(current_user), dbs=Depends(get_db)):
    tasks = dbs.scalars(select(Task).join(Project).where(Project.status != "ARCHIVED")).all()
    today = date.today()
    monday = today - timedelta(days=today.weekday())
    weeks = []
    for k in range(WEEKS - 1, -1, -1):
        lo = datetime.combine(monday - timedelta(weeks=k), time.min, tzinfo=timezone.utc)
        hi = lo + timedelta(weeks=1)
        weeks.append({
            "week": lo.date().isoformat(),
            "created": sum(lo <= aware(t.created_at) < hi for t in tasks),
            "completed": sum(t.completed_at is not None and lo <= aware(t.completed_at) < hi for t in tasks),
        })
    by_project: dict[int, dict] = {}
    people: dict[str, int] = {}
    for t in tasks:
        p = t.project
        row = by_project.setdefault(p.id, {"slug": p.slug, "name": p.name, "color": p.color, "icon": p.icon, "total": 0, "done": 0})
        row["total"] += 1
        row["done"] += t.status == "DONE"
        if t.assignee and t.status != "DONE":
            people[t.assignee.name] = people.get(t.assignee.name, 0) + 1
    return {
        "tasks_by_status": {s: sum(t.status == s for t in tasks) for s in TASK_STATUSES},
        "overdue_tasks": sum(t.status != "DONE" and t.due_date is not None and t.due_date < today for t in tasks),
        "projects_by_status": dict(dbs.execute(select(Project.status, func.count()).group_by(Project.status)).all()),
        "weeks": weeks,
        "projects": sorted(by_project.values(), key=lambda r: (-r["total"], r["name"])),
        "people": [{"name": n, "open": c} for n, c in sorted(people.items(), key=lambda x: (-x[1], x[0]))][:8],
        "finance": month_totals(dbs, 6) if user.role in ("ADMIN", "MANAGER") else None,
    }
