import httpx
from app import db
from audio_helpers import make_tone

from worker.sheet import run_sheet, transcribe

CC_BY = "http://creativecommons.org/licenses/by/4.0/"


def archive(audio: bytes, license_url=CC_BY):
    def handler(request):
        if request.url.path.startswith("/metadata/"):
            return httpx.Response(
                200,
                json={
                    "metadata": {"mediatype": "audio", "title": "Ode", "licenseurl": license_url},
                    "files": [{"name": "ode.wav", "size": str(len(audio)), "length": "2"}],
                },
            )
        return httpx.Response(200, content=audio)

    return httpx.Client(transport=httpx.MockTransport(handler))


def reserve(user):
    return db.reserve_sheet(
        user,
        {
            "work_id": "11111111-1111-1111-1111-111111111111",
            "title": "Ode",
            "composers": ["Ludwig van Beethoven"],
            "identifier": "ode",
            "url": "https://archive.org/details/ode",
            "license": "CC BY",
            "creator": None,
            "settings": {},
        },
    )


def usage(sql, user):
    return sql("select used from public.sheet_usage where user_id = %s", (user,))[0]["used"]


def test_the_model_hears_the_right_pitch(tmp_path):
    tone = make_tone(tmp_path / "a.wav", 440, 2, ["-c:a", "pcm_s16le"])
    notes, tempo = transcribe(tone)
    assert 69 in [n[2] for n in notes]
    assert 40 <= tempo <= 240


def test_sheet_job_saves_notes(make_user, storage, sql, tmp_path):
    user = make_user()
    sheet = reserve(user)
    tone = make_tone(tmp_path / "a.wav", 440, 2, ["-c:a", "pcm_s16le"])
    run_sheet(sheet, archive(tone.read_bytes()), lambda wav: ([[0.0, 1.0, 69, 0.9]], 90.0))
    row = db.get_sheet(sheet)
    assert row["status"] == "completed" and row["notes"] == [[0.0, 1.0, 69, 0.9]]
    assert float(row["tempo"]) == 90.0 and usage(sql, user) == 1


def test_a_license_that_changed_fails_and_returns_the_allowance(make_user, sql):
    user = make_user()
    sheet = reserve(user)
    run_sheet(sheet, archive(b"x", license_url="http://example.com/all-rights"), transcribe)
    row = db.get_sheet(sheet)
    assert row["status"] == "failed" and row["error"]
    assert usage(sql, user) == 0


def test_monthly_limit_holds_after_deleting(make_user, sql):
    user = make_user()
    for _ in range(5):
        sheet = reserve(user)
        db.finish_sheet(sheet, "completed")
        db.delete_sheet(sheet)
    try:
        reserve(user)
    except Exception as exc:
        assert "sheet_quota_exceeded" in str(getattr(exc, "code", exc))
    else:
        raise AssertionError("the sixth sheet should be refused")
