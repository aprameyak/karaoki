import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlsplit

import httpx

from app.errors import ApiError
from app.validation import SAFE_INPUT

ARCHIVE_HOST = "archive.org"
ARCHIVE_URL = f"https://{ARCHIVE_HOST}"
USER_AGENT = "karaoki-discovery/1.0"
AUDIO_EXTENSIONS = ("mp3", "m4a", "flac", "wav")
VIDEO_EXTENSIONS = ("mp4",)
EXTENSION_PREFERENCE = (*AUDIO_EXTENSIONS, *VIDEO_EXTENSIONS)
MAX_RESULTS = 20
VERIFY_LIMIT = 12
VERIFY_WORKERS = 6
SEARCH_ROWS = 60
MAX_REDIRECTS = 4
DOWNLOAD_DEADLINE_SECONDS = 300
IDENTIFIER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
LICENSE_URL = re.compile(
    r"^https?://(?:www\.)?creativecommons\.org/"
    r"(?:licenses/(?P<cc>by|by-sa|by-nc|by-nc-sa)/[0-9.]+(?:/[A-Za-z-]*)?"
    r"|publicdomain/(?P<pd>zero|mark)/[0-9.]+)/?$"
)
LABELS = {
    "by": "CC BY",
    "by-sa": "CC BY-SA",
    "by-nc": "CC BY-NC",
    "by-nc-sa": "CC BY-NC-SA",
    "zero": "CC0",
    "mark": "Public domain",
}
SEARCH_STRIP = re.compile(r"[^\w\s'-]", re.UNICODE)


@dataclass(frozen=True)
class License:
    code: str
    label: str
    url: str


@dataclass(frozen=True)
class Result:
    identifier: str
    title: str
    creator: str | None
    license: License
    media: str
    url: str

    def to_dict(self) -> dict:
        return {
            "identifier": self.identifier,
            "title": self.title,
            "creator": self.creator,
            "license": {
                "code": self.license.code,
                "label": self.license.label,
                "url": self.license.url,
            },
            "media": self.media,
            "url": self.url,
        }


@dataclass(frozen=True)
class Candidate:
    name: str
    extension: str
    size: int
    length: float | None


@dataclass(frozen=True)
class Item:
    result: Result
    candidates: list[Candidate]


def parse_license(value: object) -> License | None:
    if isinstance(value, list):
        values = {v for v in value if isinstance(v, str)}
        if len(values) != 1:
            return None
        value = next(iter(values))
    if not isinstance(value, str):
        return None
    match = LICENSE_URL.match(value.strip())
    if not match:
        return None
    code = match.group("cc") or match.group("pd")
    return License(code=code, label=LABELS[code], url=value.strip())


def first_text(value: object, limit: int = 200) -> str | None:
    if isinstance(value, list):
        value = next((v for v in value if isinstance(v, str) and v.strip()), None)
    if not isinstance(value, str):
        return None
    text = " ".join(value.split())
    return text[:limit] or None


def clean_query(query: str) -> str:
    text = SEARCH_STRIP.sub(" ", query)
    text = " ".join(text.split())[:80]
    if len(text) < 2:
        raise ApiError(422, "invalid_query", "Type at least two characters to search")
    return text


def build_search(term: str, about: str | None = None) -> dict:
    mention = f' AND (title:("{about}") OR creator:("{about}") OR description:("{about}"))' if about else ""
    return {
        "q": (
            "mediatype:(audio OR movies) AND licenseurl:(*creativecommons.org*) "
            "AND NOT licenseurl:(*-nd*) "
            f'AND (title:("{term}") OR creator:("{term}")){mention}'
        ),
        "fl[]": ["identifier", "title", "creator", "licenseurl", "mediatype"],
        "sort[]": "downloads desc",
        "rows": SEARCH_ROWS,
        "output": "json",
    }


def unavailable() -> ApiError:
    return ApiError(502, "discovery_unavailable", "Song search is not available right now")


def get_json(client: httpx.Client, url: str, params: dict | None = None) -> dict:
    try:
        res = client.get(url, params=params, headers={"User-Agent": USER_AGENT})
    except httpx.HTTPError as exc:
        raise unavailable() from exc
    if res.status_code == 404:
        raise ApiError(404, "not_found", "That item could not be found")
    if res.status_code != 200:
        raise unavailable()
    try:
        data = res.json()
    except ValueError as exc:
        raise unavailable() from exc
    if not isinstance(data, dict):
        raise unavailable()
    return data


def make_result(identifier: str, meta: dict, license_: License) -> Result:
    media = meta.get("mediatype")
    return Result(
        identifier=identifier,
        title=first_text(meta.get("title")) or identifier,
        creator=first_text(meta.get("creator")),
        license=license_,
        media=media if isinstance(media, str) else "audio",
        url=f"{ARCHIVE_URL}/details/{identifier}",
    )


def search(query: str, client: httpx.Client, about: str | None = None) -> list[Result]:
    term = clean_query(query)
    params = build_search(term, clean_query(about) if about else None)
    data = get_json(client, f"{ARCHIVE_URL}/advancedsearch.php", params)
    response = data.get("response")
    docs = response.get("docs") if isinstance(response, dict) else None
    if not isinstance(docs, list):
        raise unavailable()
    results: list[Result] = []
    for doc in docs:
        if not isinstance(doc, dict):
            continue
        identifier = doc.get("identifier")
        license_ = parse_license(doc.get("licenseurl"))
        if not isinstance(identifier, str) or not IDENTIFIER.match(identifier) or license_ is None:
            continue
        results.append(make_result(identifier, doc, license_))
        if len(results) >= MAX_RESULTS:
            break
    return results


def extension_of(name: str) -> str | None:
    if "." not in name:
        return None
    ext = name.rsplit(".", 1)[1].lower()
    return ext if ext in EXTENSION_PREFERENCE else None


def parse_candidates(files: object) -> list[Candidate]:
    found: list[Candidate] = []
    if not isinstance(files, list):
        return found
    for entry in files:
        if not isinstance(entry, dict):
            continue
        name = entry.get("name")
        if not isinstance(name, str) or name.startswith("__ia") or ".." in name.split("/"):
            continue
        if str(entry.get("private", "")).lower() == "true":
            continue
        ext = extension_of(name)
        size = entry.get("size")
        if ext is None or not str(size).isdigit() or int(size) <= 0:
            continue
        try:
            length = float(entry["length"]) if entry.get("length") else None
        except (TypeError, ValueError):
            length = None
        found.append(Candidate(name=name, extension=ext, size=int(size), length=length))
    return found


def load_item(identifier: str, client: httpx.Client) -> Item:
    if not IDENTIFIER.match(identifier):
        raise ApiError(422, "invalid_item", "That item is not valid")
    data = get_json(client, f"{ARCHIVE_URL}/metadata/{identifier}")
    meta = data.get("metadata")
    if not isinstance(meta, dict) or data.get("is_dark"):
        raise ApiError(404, "not_found", "That item could not be found")
    if str(meta.get("access-restricted-item", "")).lower() == "true":
        raise ApiError(403, "not_free", "That item is not freely available")
    if meta.get("mediatype") not in ("audio", "movies"):
        raise ApiError(422, "invalid_item", "That item is not a song")
    license_ = parse_license(meta.get("licenseurl"))
    if license_ is None:
        raise ApiError(
            403,
            "license_not_allowed",
            "Only songs with an open Creative Commons or public domain license can be added",
        )
    return Item(make_result(identifier, meta, license_), parse_candidates(data.get("files")))


def choose_candidate(
    candidates: list[Candidate], max_bytes: int, max_seconds: int, name: str | None = None
) -> Candidate:
    fits = [
        c
        for c in candidates
        if c.size <= max_bytes and (c.length is None or c.length <= max_seconds)
    ]
    if name is not None:
        for candidate in fits:
            if candidate.name == name:
                return candidate
        raise ApiError(404, "not_found", "That file is not part of this item")
    if not fits:
        raise ApiError(
            413, "no_suitable_file", "No file in this item fits within your plan's limits"
        )
    return sorted(fits, key=lambda c: (EXTENSION_PREFERENCE.index(c.extension), c.size))[0]


def summarize(item: Item, max_bytes: int, max_seconds: int) -> dict:
    try:
        candidate = choose_candidate(item.candidates, max_bytes, max_seconds)
    except ApiError as exc:
        return {"fits": False, "reason": exc.code}
    return {
        "fits": True,
        "format": candidate.extension,
        "sizeBytes": candidate.size,
        "durationSeconds": candidate.length,
    }


def verify_results(
    results: list[Result],
    client: httpx.Client,
    max_bytes: int,
    max_seconds: int,
    limit: int = VERIFY_LIMIT,
) -> list[dict]:
    def check(result: Result) -> dict | None:
        try:
            item = load_item(result.identifier, client)
        except ApiError:
            return None
        return {**item.result.to_dict(), **summarize(item, max_bytes, max_seconds)}

    chosen = results[:limit]
    with ThreadPoolExecutor(max_workers=VERIFY_WORKERS) as pool:
        checked = list(pool.map(check, chosen))
    return [entry for entry in checked if entry is not None]


def download_url(identifier: str, name: str) -> str:
    return f"{ARCHIVE_URL}/download/{identifier}/{quote(name, safe='/')}"


def host_allowed(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    try:
        port = parts.port
    except ValueError:
        return False
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443):
        return False
    return host == ARCHIVE_HOST or host.endswith(f".{ARCHIVE_HOST}")


def download(
    url: str, dest: Path, max_bytes: int, client: httpx.Client, deadline: float | None = None
) -> int:
    limit = deadline if deadline is not None else time.monotonic() + DOWNLOAD_DEADLINE_SECONDS
    current = url
    for _ in range(MAX_REDIRECTS + 1):
        if not host_allowed(current):
            raise ApiError(502, "download_blocked", "The file could not be fetched safely")
        try:
            with client.stream(
                "GET", current, headers={"User-Agent": USER_AGENT}, follow_redirects=False
            ) as res:
                if res.status_code in (301, 302, 303, 307, 308):
                    target = res.headers.get("location")
                    if not target:
                        raise ApiError(502, "download_failed", "The file could not be fetched")
                    current = str(httpx.URL(current).join(target))
                    continue
                if res.status_code != 200:
                    raise ApiError(502, "download_failed", "The file could not be fetched")
                declared = res.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > max_bytes:
                    raise ApiError(
                        413, "file_too_large", "That file is larger than your plan allows"
                    )
                written = 0
                with open(dest, "wb") as out:
                    for chunk in res.iter_bytes(1024 * 1024):
                        written += len(chunk)
                        if written > max_bytes:
                            raise ApiError(
                                413, "file_too_large", "That file is larger than your plan allows"
                            )
                        if time.monotonic() > limit:
                            raise ApiError(504, "download_timeout", "The download took too long")
                        out.write(chunk)
                if written == 0:
                    raise ApiError(502, "download_failed", "The file could not be fetched")
                return written
        except httpx.HTTPError as exc:
            raise ApiError(502, "download_failed", "The file could not be fetched") from exc
    raise ApiError(502, "download_failed", "The file could not be fetched")


def extract_audio(src: Path, dest: Path, timeout: int = 300) -> None:
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        *SAFE_INPUT,
        "-i",
        str(src),
        "-map",
        "0:a:0",
        "-vn",
        "-c:a",
        "aac",
        "-b:a",
        "256k",
        "-y",
        str(dest),
    ]
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise ApiError(422, "invalid_audio", "The audio could not be extracted in time") from exc
    except FileNotFoundError as exc:
        raise ApiError(500, "probe_unavailable", "Audio conversion is not available") from exc
    if out.returncode != 0 or not dest.exists():
        raise ApiError(422, "invalid_audio", "That file has no usable audio track")
