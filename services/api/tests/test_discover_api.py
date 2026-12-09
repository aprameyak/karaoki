import httpx
import pytest

from app.routes.discover import get_client

CC_BY = "http://creativecommons.org/licenses/by/4.0/"


def archive(audio, files=None, license_url=CC_BY, search=None):
    served = {"requests": []}
    default_files = [
        {"name": "song.mp3", "format": "VBR MP3", "size": str(len(audio)), "length": "3"}
    ]

    def handler(request):
        served["requests"].append(str(request.url))
        host, path = request.url.host, request.url.path
        if host == "archive.org" and path == "/advancedsearch.php":
            return httpx.Response(200, json={"response": {"docs": search or []}})
        if host == "archive.org" and path.startswith("/metadata/"):
            return httpx.Response(
                200,
                json={
                    "metadata": {
                        "mediatype": "audio",
                        "title": "A Free Song",
                        "creator": "Ann Artist",
                        "licenseurl": license_url,
                    },
                    "files": files or default_files,
                },
            )
        if host == "archive.org" and path.startswith("/download/"):
            return httpx.Response(
                302, headers={"location": f"https://dn1.us.archive.org/0/items{path[9:]}"}
            )
        if host == "dn1.us.archive.org":
            return httpx.Response(200, content=audio)
        return httpx.Response(404)

    return httpx.Client(transport=httpx.MockTransport(handler)), served


@pytest.fixture
def use_archive(app):
    def install(*args, **kwargs):
        client, served = archive(*args, **kwargs)
        app.dependency_overrides[get_client] = lambda: client
        return served

    return install


def test_search_returns_verified_open_licenses_only(client, login, make_user, use_archive):
    login(make_user())
    use_archive(
        b"x" * 400,
        search=[
            {"identifier": "a", "title": "A", "licenseurl": CC_BY},
            {
                "identifier": "b",
                "title": "B",
                "licenseurl": "http://creativecommons.org/licenses/by-nd/3.0/",
            },
        ],
    )
    res = client.get("/v1/discover/search", params={"q": "piano"})
    assert res.status_code == 200, res.text
    results = res.json()["results"]
    assert [r["identifier"] for r in results] == ["a"]
    assert results[0]["fits"] is True
    assert results[0]["format"] == "mp3"
    assert results[0]["sizeBytes"] == 400
    assert results[0]["durationSeconds"] == 3


def test_search_drops_results_whose_item_is_not_open(client, login, make_user, use_archive):
    login(make_user())
    use_archive(
        b"x",
        license_url="http://creativecommons.org/licenses/by-nd/3.0/",
        search=[{"identifier": "a", "title": "A", "licenseurl": CC_BY}],
    )
    res = client.get("/v1/discover/search", params={"q": "piano"})
    assert res.json()["results"] == []


def test_search_marks_songs_that_do_not_fit_the_plan(client, login, make_user, use_archive, sql):
    login(make_user())
    sql("update public.plans set max_file_bytes = 100")
    use_archive(b"x" * 400, search=[{"identifier": "a", "title": "A", "licenseurl": CC_BY}])
    result = client.get("/v1/discover/search", params={"q": "piano"}).json()["results"][0]
    assert result["fits"] is False
    assert result["reason"] == "no_suitable_file"


def test_adding_the_same_song_twice_returns_the_first_copy(
    client, login, make_user, use_archive, audio_file, sql
):
    login(make_user())
    use_archive(audio_file("mp3", 3))
    first = client.post(
        "/v1/discover/import", json={"identifier": "free-song", "acknowledged": True}
    ).json()
    second = client.post(
        "/v1/discover/import", json={"identifier": "free-song", "acknowledged": True}
    ).json()
    assert first["alreadyAdded"] is False and second["alreadyAdded"] is True
    assert second["song"]["id"] == first["song"]["id"]
    assert sql("select count(*) as n from public.songs")[0]["n"] == 1


def test_search_requires_a_login_and_a_query(client, login, make_user, use_archive):
    use_archive(b"")
    assert client.get("/v1/discover/search", params={"q": "piano"}).status_code == 401
    login(make_user())
    assert client.get("/v1/discover/search", params={"q": ""}).status_code == 422
    assert client.get("/v1/discover/search", params={"q": "*"}).status_code == 422


def test_import_adds_a_song_with_attribution(
    client, login, make_user, use_archive, audio_file, storage, sql
):
    user = make_user()
    login(user)
    use_archive(audio_file("mp3", 3))
    res = client.post("/v1/discover/import", json={"identifier": "free-song", "acknowledged": True})
    assert res.status_code == 200, res.text
    body = res.json()
    song = body["song"]["id"]
    assert body["attribution"] == {
        "creator": "Ann Artist",
        "license": "CC BY",
        "licenseUrl": CC_BY,
        "url": "https://archive.org/details/free-song",
    }
    row = sql("select * from public.songs where id = %s", (song,))[0]
    assert row["status"] == "uploaded"
    assert row["title"] == "A Free Song"
    assert row["original_filename"] == "A Free Song.mp3"
    assert row["source_license"] == "CC BY"
    assert row["source_url"] == "https://archive.org/details/free-song"
    assert row["rights_confirmed_at"] is not None
    assert storage.exists("originals", f"{user}/{song}/original.mp3")
    original = sql("select format, size_bytes from public.audio_files where song_id = %s", (song,))
    assert original[0]["format"] == "mp3" and original[0]["size_bytes"] > 0


def test_imported_song_can_be_processed(client, login, make_user, use_archive, audio_file):
    user = make_user()
    login(user)
    use_archive(audio_file("mp3", 3))
    song = client.post(
        "/v1/discover/import", json={"identifier": "free-song", "acknowledged": True}
    ).json()["song"]["id"]
    res = client.post(f"/v1/songs/{song}/process")
    assert res.status_code == 200, res.text
    assert res.json()["job"]["status"] == "queued"


def test_import_extracts_audio_from_mp4(client, login, make_user, use_archive, audio_file, sql):
    user = make_user()
    login(user)
    data = audio_file("m4a", 3)
    use_archive(
        data,
        files=[{"name": "clip.mp4", "format": "MPEG4", "size": str(len(data)), "length": "3"}],
    )
    res = client.post("/v1/discover/import", json={"identifier": "free-clip", "acknowledged": True})
    assert res.status_code == 200, res.text
    song = res.json()["song"]["id"]
    row = sql("select original_filename from public.songs where id = %s", (song,))[0]
    assert row["original_filename"].endswith(".m4a")


@pytest.mark.parametrize(
    "license_url",
    [
        "http://creativecommons.org/licenses/by-nd/3.0/",
        "http://creativecommons.org/licenses/by-nc-nd/2.5/",
        None,
    ],
)
def test_import_refuses_songs_without_an_open_license(
    client, login, make_user, use_archive, audio_file, sql, license_url
):
    user = make_user()
    login(user)
    use_archive(audio_file("mp3", 3), license_url=license_url)
    res = client.post("/v1/discover/import", json={"identifier": "free-song", "acknowledged": True})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "license_not_allowed"
    assert sql("select count(*) as n from public.songs")[0]["n"] == 0


def test_import_rejects_unknown_files_and_invalid_identifiers(
    client, login, make_user, use_archive, audio_file
):
    login(make_user())
    use_archive(audio_file("mp3", 3))
    res = client.post(
        "/v1/discover/import",
        json={"identifier": "free-song", "filename": "x.mp3", "acknowledged": True},
    )
    assert res.status_code == 404
    res = client.post("/v1/discover/import", json={"identifier": "../etc", "acknowledged": True})
    assert res.status_code == 422


def test_failed_import_leaves_nothing_behind(client, login, make_user, use_archive, storage, sql):
    user = make_user()
    login(user)
    use_archive(b"this is not audio")
    res = client.post("/v1/discover/import", json={"identifier": "free-song", "acknowledged": True})
    assert res.status_code == 422
    assert sql("select count(*) as n from public.songs")[0]["n"] == 0
    assert storage.removed == [] or all(bucket == "originals" for bucket, _ in storage.removed)


def test_import_respects_the_file_size_limit(
    client, login, make_user, use_archive, audio_file, sql
):
    user = make_user()
    login(user)
    sql("update public.plans set max_file_bytes = 1000")
    use_archive(audio_file("mp3", 3))
    res = client.post("/v1/discover/import", json={"identifier": "free-song", "acknowledged": True})
    assert res.status_code == 413
    assert sql("select count(*) as n from public.songs")[0]["n"] == 0


def test_import_needs_a_login(client, use_archive):
    use_archive(b"")
    assert (
        client.post(
            "/v1/discover/import", json={"identifier": "free-song", "acknowledged": True}
        ).status_code
        == 401
    )


def test_pending_upload_limit_is_reported(
    client, login, make_user, make_song, use_archive, audio_file, sql
):
    user = make_user()
    login(user)
    for _ in range(10):
        make_song(user, status="uploading")
    use_archive(audio_file("mp3", 3))
    res = client.post("/v1/discover/import", json={"identifier": "free-song", "acknowledged": True})
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "too_many_pending_uploads"
    assert sql("select count(*) as n from public.songs")[0]["n"] == 10


def test_import_requires_the_license_acknowledgement(
    client, login, make_user, use_archive, audio_file, sql
):
    login(make_user())
    use_archive(audio_file("mp3", 3))
    for payload in (
        {"identifier": "free-song"},
        {"identifier": "free-song", "acknowledged": False},
    ):
        res = client.post("/v1/discover/import", json=payload)
        assert res.status_code == 422
        assert res.json()["error"]["code"] == "acknowledgement_required"
    assert sql("select count(*) as n from public.songs")[0]["n"] == 0


def test_assist_works_without_a_model_key(client, login, make_user, use_archive):
    login(make_user())
    use_archive(b"x" * 400, search=[{"identifier": "a", "title": "A", "licenseurl": CC_BY}])
    res = client.post("/v1/discover/assist", json={"request": "something upbeat"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["assisted"] is False
    assert body["queries"] == ["something upbeat"]
    assert [r["identifier"] for r in body["results"]] == ["a"]


def test_assist_needs_a_login_and_a_request(client, login, make_user, use_archive):
    use_archive(b"")
    assert client.post("/v1/discover/assist", json={"request": "piano"}).status_code == 401
    login(make_user())
    assert client.post("/v1/discover/assist", json={"request": "a"}).status_code == 422
