"""Decide whether a composition may be transcribed, using MusicBrainz credits.

Only public domain compositions pass: every credited writer is [traditional] or died at
least 71 years ago. Anything unknown is refused.
"""

import json
import re
import time
from datetime import UTC, datetime
from urllib.parse import quote_plus

import httpx
from redis import Redis

from app.errors import ApiError

BASE_URL = "https://musicbrainz.org/ws/2"
USER_AGENT = "Karaoki/1.0 (+https://github.com/karaoki)"
TRADITIONAL_ID = "9be7f096-97ec-4615-8957-8d40b5dcbc41"
WRITER_ROLES = ("composer", "writer", "lyricist", "librettist")
CACHE_SECONDS = 86400
TERM_STRIP = re.compile(r"[^\w\s']", re.UNICODE)


def _unavailable() -> ApiError:
    return ApiError(502, "catalogue_unavailable", "The song catalogue is busy. Try again in a moment.")


def fetch(path: str, client: httpx.Client, redis: Redis) -> dict:
    key = f"mb:{path}"
    cached = redis.get(key)
    if cached:
        return json.loads(cached)
    for attempt in range(3):
        # MusicBrainz allows one request a second for each application.
        while not redis.set("mb:throttle", 1, px=1100, nx=True):
            time.sleep(0.1)
        try:
            res = client.get(f"{BASE_URL}/{path}", headers={"User-Agent": USER_AGENT})
        except httpx.HTTPError as exc:
            raise _unavailable() from exc
        if res.status_code == 404:
            raise ApiError(404, "not_found", "That song could not be found")
        if res.status_code == 200:
            data = res.json()
            redis.setex(key, CACHE_SECONDS, json.dumps(data))
            return data
        time.sleep(attempt + 1)
    raise _unavailable()


def writers(work: dict) -> list[dict]:
    found: dict[str, dict] = {}
    for relation in work.get("relations") or []:
        artist = relation.get("artist")
        if artist and relation.get("type") in WRITER_ROLES:
            found[artist["id"]] = {"id": artist["id"], "name": artist["name"]}
    return list(found.values())


def search_works(query: str, client: httpx.Client, redis: Redis) -> list[dict]:
    term = " ".join(TERM_STRIP.sub(" ", query).split())[:80]
    if len(term) < 2:
        raise ApiError(422, "invalid_query", "Type at least two characters to search")
    data = fetch(f"work?query={quote_plus(f'work:({term})')}&limit=15&fmt=json", client, redis)
    return [
        {"id": w["id"], "title": w["title"], "composers": [a["name"] for a in writers(w)]}
        for w in data.get("works", [])
        if writers(w)
    ]


def death_year(artist: dict) -> int | None:
    end = (artist.get("life-span") or {}).get("end") or ""
    return int(end[:4]) if end[:4].isdigit() else None


def check(work_id: str, client: httpx.Client, redis: Redis, year: int | None = None) -> dict:
    year = year or datetime.now(UTC).year
    work = fetch(f"work/{work_id}?inc=artist-rels&fmt=json", client, redis)
    credited = writers(work)
    blocked = []
    if not credited:
        blocked.append("No composer is on record, so its copyright status cannot be confirmed")
    for artist in credited:
        if artist["id"] == TRADITIONAL_ID:
            continue
        died = death_year(fetch(f"artist/{artist['id']}?fmt=json", client, redis))
        if died is None:
            blocked.append(f"{artist['name']} has no recorded year of death")
        elif year - died <= 70:
            blocked.append(f"{artist['name']} died in {died}, so the work is still protected")
    title = work["title"]
    names = [a["name"] for a in credited]
    term = quote_plus(f"{title} {names[0] if names else ''}".strip())
    return {
        "workId": work_id,
        "title": title,
        "composers": names,
        "allowed": not blocked,
        "reasons": blocked,
        "alternatives": [
            {"name": "Musicnotes", "url": f"https://www.musicnotes.com/search/go?w={term}"},
            {"name": "Sheet Music Plus", "url": f"https://www.sheetmusicplus.com/search?Ntt={term}"},
        ],
    }
