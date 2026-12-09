import logging
import re
import shutil
import uuid
from collections.abc import Iterator
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from redis import Redis

from app import assist, db, discovery, rate_limit, service
from app.auth import current_user
from app.config import get_settings
from app.deps import get_redis, get_storage
from app.errors import ApiError, DomainError
from app.storage import Storage
from app.validation import CONTENT_TYPES, inspect_audio

router = APIRouter(prefix="/v1/discover")
log = logging.getLogger("karaoki.discover")

FILENAME_STRIP = re.compile(r"[\x00-\x1f\x7f/\\]")


class ImportBody(BaseModel):
    identifier: str = Field(min_length=1, max_length=100)
    filename: str | None = Field(default=None, max_length=300)
    acknowledged: bool = False


class AssistBody(BaseModel):
    request: str = Field(min_length=2, max_length=300)


def get_llm_client() -> Iterator[httpx.Client]:
    with httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        yield client


def get_client() -> Iterator[httpx.Client]:
    with httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        yield client


def song_filename(title: str, extension: str) -> str:
    base = " ".join(FILENAME_STRIP.sub(" ", title).split())[:150] or "Untitled"
    return f"{base}.{extension}"


def added(song_id: str, item: discovery.Item, already: bool = False) -> dict:
    return {
        "song": {"id": song_id, "title": item.result.title},
        "alreadyAdded": already,
        "attribution": {
            "creator": item.result.creator,
            "license": item.result.license.label,
            "licenseUrl": item.result.license.url,
            "url": item.result.url,
        },
    }


@router.get("/search")
def search_songs(
    q: str = Query(min_length=1, max_length=120),
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
    client: httpx.Client = Depends(get_client),
):
    rate_limit.hit(redis, f"discover:{user['id']}", 20)
    plan = db.get_plan(user["id"])
    if plan is None:
        raise ApiError(404, "not_found", "Account not found")
    found = discovery.search(q, client)
    verified = discovery.verify_results(
        found, client, plan["max_file_bytes"], plan["max_duration_seconds"]
    )
    return {"results": verified}


@router.post("/assist")
def assist_search(
    body: AssistBody,
    user: dict = Depends(current_user),
    redis: Redis = Depends(get_redis),
    client: httpx.Client = Depends(get_client),
    llm_client: httpx.Client = Depends(get_llm_client),
):
    settings = get_settings()
    rate_limit.hit(redis, f"discover-assist:{user['id']}", 6)
    plan = db.get_plan(user["id"])
    if plan is None:
        raise ApiError(404, "not_found", "Account not found")
    outcome = assist.run(
        body.request,
        client,
        llm_client,
        settings.anthropic_api_key,
        settings.assist_model,
        plan["max_file_bytes"],
        plan["max_duration_seconds"],
    )
    return outcome.to_dict()


@router.post("/import")
def import_song(
    body: ImportBody,
    user: dict = Depends(current_user),
    storage: Storage = Depends(get_storage),
    redis: Redis = Depends(get_redis),
    client: httpx.Client = Depends(get_client),
):
    if not body.acknowledged:
        raise ApiError(
            422,
            "acknowledgement_required",
            "Confirm that you will follow the song's license before adding it",
        )
    settings = get_settings()
    user_id = user["id"]
    rate_limit.hit(redis, f"discover-import:{user_id}", 5)

    plan = db.get_plan(user_id)
    if plan is None:
        raise ApiError(404, "not_found", "Account not found")
    item = discovery.load_item(body.identifier, client)
    existing = db.find_song_by_source(user_id, item.result.url)
    if existing is not None:
        return added(existing, item, already=True)
    candidate = discovery.choose_candidate(
        item.candidates, plan["max_file_bytes"], plan["max_duration_seconds"], body.filename
    )
    if db.storage_used(user_id) + candidate.size > plan["max_storage_bytes"]:
        raise ApiError(413, "storage_full", "You have run out of storage space")

    work = Path(settings.temp_dir) / f"discover-{uuid.uuid4().hex}"
    work.mkdir(parents=True, exist_ok=True)
    song_id: str | None = None
    path: str | None = None
    try:
        source = work / f"source.{candidate.extension}"
        discovery.download(
            discovery.download_url(item.result.identifier, candidate.name),
            source,
            plan["max_file_bytes"],
            client,
        )
        audio = source
        if candidate.extension in discovery.VIDEO_EXTENSIONS:
            audio = work / "audio.m4a"
            discovery.extract_audio(source, audio)
        probe = inspect_audio(
            str(audio), plan["max_duration_seconds"], settings.probe_timeout_seconds
        )
        size = audio.stat().st_size
        if size > plan["max_file_bytes"]:
            raise ApiError(413, "file_too_large", "That file is larger than your plan allows")
        if db.storage_used(user_id) + size > plan["max_storage_bytes"]:
            raise ApiError(413, "storage_full", "You have run out of storage space")

        try:
            song_id = db.create_imported_song(
                user_id,
                item.result.title,
                song_filename(item.result.title, probe.format),
                item.result.url,
                item.result.license.label,
                item.result.creator,
            )
        except DomainError as exc:
            raise service.to_api_error(exc) from exc
        path = f"{user_id}/{song_id}/original.{probe.format}"
        storage.upload("originals", path, audio, CONTENT_TYPES[probe.format])
        db.register_original(
            song_id, user_id, path, probe.format, size, probe.duration, probe.sample_rate
        )
        db.record_audit(user_id, "song.import", "song", song_id)
    except Exception:
        if path is not None:
            try:
                storage.remove("originals", [path])
            except Exception:
                log.exception("could not remove import", extra={"fields": {"path": path}})
        if song_id is not None:
            db.delete_song(song_id)
        raise
    finally:
        shutil.rmtree(work, ignore_errors=True)

    return added(song_id, item)
