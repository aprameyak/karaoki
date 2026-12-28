import json
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Query
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field, field_validator
from redis import Redis
from rq import Queue

from app import db, discovery, rate_limit, rights, service
from app.auth import current_user
from app.config import get_settings
from app.deps import get_redis, parse_uuid
from app.errors import ApiError, DomainError
from app.routes.discover import get_client

router = APIRouter(prefix="/v1/sheets")

SHEET_TASK = "worker.tasks.process_sheet"
MAX_SCORE_BYTES = 500_000


def get_catalogue_client():
    with httpx.Client(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
        yield client


class SheetSettings(BaseModel):
    instrument: Literal["piano", "guitar", "violin", "flute", "trumpet", "alto_sax", "cello"] = "piano"
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    arrangement: Literal["melody", "melody_chords", "two_hands"] = "melody"
    semitones: int = Field(default=0, ge=-12, le=12)
    tempo: int | None = Field(default=None, ge=40, le=240)


class CreateSheet(BaseModel):
    workId: str
    settings: SheetSettings = Field(default_factory=SheetSettings)


class SaveSheet(BaseModel):
    settings: SheetSettings
    score: dict | None = None

    @field_validator("score")
    @classmethod
    def bounded(cls, value):
        if value is not None and len(json.dumps(value)) > MAX_SCORE_BYTES:
            raise ValueError("That score is too large to save")
        return value


def find_source(report: dict, client: httpx.Client, plan: dict) -> dict:
    """An openly licensed recording that names both the work and who wrote it."""
    composer = report["composers"][0]
    about = "traditional" if composer == "[traditional]" else composer.split()[-1]
    wanted = {w for w in discovery.SEARCH_STRIP.sub(" ", report["title"].lower()).split()}
    found = [
        r
        for r in discovery.search(report["title"], client, about)
        if wanted <= set(discovery.SEARCH_STRIP.sub(" ", r.title.lower()).split())
    ]
    for entry in discovery.verify_results(
        found, client, plan["max_file_bytes"], plan["max_duration_seconds"], limit=6
    ):
        if entry["fits"]:
            return entry
    raise ApiError(
        404, "no_recording", "No openly licensed recording of this piece was found in the Internet Archive"
    )


def require_plan(user_id: str) -> dict:
    plan = db.get_plan(user_id)
    if plan is None:
        raise ApiError(404, "not_found", "Account not found")
    return plan


def owned(user_id: str, sheet_id: str) -> dict:
    sheet = db.get_sheet(parse_uuid(sheet_id), user_id)
    if sheet is None:
        raise ApiError(404, "not_found", "Sheet not found")
    return sheet


@router.get("/search")
def search(
    q: str = Query(min_length=2, max_length=120),
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
    client: httpx.Client = Depends(get_catalogue_client),
):
    rate_limit.hit(redis, f"sheet-search:{user['id']}", 12)
    return {"works": rights.search_works(q, client, redis)}


@router.get("/rights/{work_id}")
def check_rights(
    work_id: str,
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
    client: httpx.Client = Depends(get_catalogue_client),
):
    rate_limit.hit(redis, f"sheet-rights:{user['id']}", 12)
    return rights.check(parse_uuid(work_id), client, redis)


@router.get("")
def list_sheets(user: dict = Depends(current_user)):
    return {"sheets": jsonable_encoder(db.list_sheets(user["id"]))}


@router.post("", status_code=202)
def create_sheet(
    body: CreateSheet,
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
    catalogue: httpx.Client = Depends(get_catalogue_client),
    archive: httpx.Client = Depends(get_client),
):
    user_id = user["id"]
    rate_limit.hit(redis, f"sheet-create:{user_id}", 4)
    plan = require_plan(user_id)
    report = rights.check(parse_uuid(body.workId), catalogue, redis)
    if not report["allowed"]:
        raise ApiError(403, "not_permitted", "; ".join(report["reasons"]))
    source = find_source(report, archive, plan)
    try:
        sheet_id = db.reserve_sheet(
            user_id,
            {
                "work_id": report["workId"],
                "title": report["title"][:200],
                "composers": report["composers"],
                "identifier": source["identifier"],
                "url": source["url"],
                "license": source["license"]["label"],
                "creator": source["creator"],
                "settings": body.settings.model_dump(),
            },
        )
    except DomainError as exc:
        raise service.to_api_error(exc) from exc
    try:
        Queue(get_settings().export_queue_name, connection=redis).enqueue(
            SHEET_TASK, sheet_id, job_id=f"sheet-{sheet_id}", job_timeout=900, failure_ttl=86400
        )
    except Exception as exc:
        db.finish_sheet(sheet_id, "failed", "The processing queue is unavailable")
        raise ApiError(503, "queue_unavailable", "Processing is temporarily unavailable") from exc
    db.record_audit(user_id, "sheet.create", "sheet", sheet_id)
    return {"sheet": jsonable_encoder(db.get_sheet(sheet_id))}


@router.get("/{sheet_id}")
def get_sheet(sheet_id: str, user: dict = Depends(current_user)):
    return {"sheet": jsonable_encoder(owned(user["id"], sheet_id))}


@router.post("/{sheet_id}")
def save_sheet(
    sheet_id: str,
    body: SaveSheet,
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
):
    rate_limit.hit(redis, f"sheet-save:{user['id']}", 30)
    sheet = owned(user["id"], sheet_id)
    db.save_sheet_edit(str(sheet["id"]), body.settings.model_dump(), body.score)
    return {"saved": True}


@router.delete("/{sheet_id}")
def delete_sheet(sheet_id: str, user: dict = Depends(current_user)):
    sheet = owned(user["id"], sheet_id)
    if sheet["status"] in ("queued", "processing"):
        raise ApiError(409, "sheet_in_progress", "Wait for this sheet to finish")
    db.delete_sheet(str(sheet["id"]))
    return {"deleted": True}
