"""Scrum Master analytics endpoints."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from db import get_db
from deps import get_current_user
from services import analytics_service

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/burndown")
def burndown(
    sprint_id: int | None = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    return analytics_service.burndown_data(db, sprint_id)


@router.get("/velocity")
def velocity(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    return analytics_service.velocity_data(db)


@router.get("/flow")
def flow(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    return analytics_service.flow_data(db)


@router.get("/wip-overrides")
def wip_overrides(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    return analytics_service.wip_overrides_data(db)


@router.get("/summary")
def summary(
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user),
):
    return analytics_service.summary_data(db)
