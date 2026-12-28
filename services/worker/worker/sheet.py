"""Fetch the licensed recording again and write down its notes."""

import logging
import shutil
from collections.abc import Callable
from pathlib import Path

import httpx
from app import db, discovery
from app.config import get_settings
from app.errors import ApiError
from app.validation import inspect_audio

from worker import audio

log = logging.getLogger("karaoki.worker")

MAX_NOTES = 4000
Transcriber = Callable[[Path], tuple[list[list[float]], float]]


def transcribe(wav: Path) -> tuple[list[list[float]], float]:
    """Notes as [start, end, midi pitch, strength] in seconds, and the estimated tempo."""
    import librosa
    import numpy as np
    from basic_pitch.inference import predict

    _, _, events = predict(str(wav))
    notes = sorted(
        [round(float(e[0]), 3), round(float(e[1]), 3), int(e[2]), round(float(e[3]), 3)]
        for e in events
    )
    samples, rate = librosa.load(str(wav), sr=22050)
    tempo = float(np.atleast_1d(librosa.beat.beat_track(y=samples, sr=rate)[0])[0])
    return notes[:MAX_NOTES], round(tempo, 2) if 40 <= tempo <= 240 else 100.0


def run_sheet(
    sheet_id: str, client: httpx.Client | None = None, transcriber: Transcriber = transcribe
) -> None:
    sheet = db.get_sheet(sheet_id)
    if sheet is None or not db.start_sheet(sheet_id):
        return
    settings = get_settings()
    work = Path(settings.temp_dir) / f"sheet-{sheet_id}"
    owned = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0))
    try:
        work.mkdir(parents=True, exist_ok=True)
        plan = db.get_plan(str(sheet["user_id"]))
        if plan is None:
            raise ApiError(404, "not_found", "Account not found")

        db.update_sheet_progress(sheet_id, "downloading", 10)
        item = discovery.load_item(sheet["source_identifier"], client)
        candidate = discovery.choose_candidate(
            item.candidates, plan["max_file_bytes"], plan["max_duration_seconds"]
        )
        source = work / f"source.{candidate.extension}"
        discovery.download(
            discovery.download_url(sheet["source_identifier"], candidate.name),
            source,
            plan["max_file_bytes"],
            client,
        )
        if candidate.extension in discovery.VIDEO_EXTENSIONS:
            extracted = work / "extracted.m4a"
            discovery.extract_audio(source, extracted)
            source = extracted
        inspect_audio(str(source), plan["max_duration_seconds"], settings.probe_timeout_seconds)
        wav = work / "input.wav"
        audio.to_wav(source, wav, plan["max_duration_seconds"] + 1)

        db.update_sheet_progress(sheet_id, "transcribing", 40)
        notes, tempo = transcriber(wav)
        if not notes:
            db.finish_sheet(sheet_id, "failed", "No notes could be heard in that recording")
            return
        db.save_sheet_notes(sheet_id, notes, tempo)
        db.finish_sheet(sheet_id, "completed")
    except (ApiError, audio.MediaError) as exc:
        db.finish_sheet(sheet_id, "failed", getattr(exc, "message", str(exc)))
    except Exception:
        log.exception("sheet crashed", extra={"fields": {"sheet_id": sheet_id}})
        db.finish_sheet(sheet_id, "failed", "Transcription failed unexpectedly. Please try again.")
    finally:
        if owned:
            client.close()
        shutil.rmtree(work, ignore_errors=True)
