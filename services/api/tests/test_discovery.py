import httpx
import pytest

from app import discovery
from app.errors import ApiError

CC_BY = "http://creativecommons.org/licenses/by/4.0/"
CC_BY_NC_SA = "https://creativecommons.org/licenses/by-nc-sa/3.0/de/"
CC_BY_ND = "http://creativecommons.org/licenses/by-nd/3.0/"
CC_BY_NC_ND = "http://creativecommons.org/licenses/by-nc-nd/2.5/"
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
MARK = "http://creativecommons.org/publicdomain/mark/1.0/"


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.mark.parametrize(
    "url,code",
    [
        (CC_BY, "by"),
        (CC_BY_NC_SA, "by-nc-sa"),
        (CC0, "zero"),
        (MARK, "mark"),
        ("http://creativecommons.org/licenses/by-sa/2.0", "by-sa"),
    ],
)
def test_open_licenses_are_accepted(url, code):
    assert discovery.parse_license(url).code == code


@pytest.mark.parametrize(
    "value",
    [
        CC_BY_ND,
        CC_BY_NC_ND,
        "",
        None,
        42,
        "https://evilcreativecommons.org/licenses/by/4.0/",
        "https://creativecommons.org.evil.test/licenses/by/4.0/",
        "https://example.com/?u=http://creativecommons.org/licenses/by/4.0/",
        "all rights reserved",
        [CC_BY, CC0],
    ],
)
def test_other_licenses_are_rejected(value):
    assert discovery.parse_license(value) is None


def test_single_item_license_list_is_accepted():
    assert discovery.parse_license([CC_BY, CC_BY]).code == "by"


def test_query_is_cleaned():
    assert discovery.clean_query('  "piano" OR (title:x)  ') == "piano OR title x"
    with pytest.raises(ApiError) as exc:
        discovery.clean_query(" * ")
    assert exc.value.code == "invalid_query"


def test_search_builds_a_license_restricted_query_and_filters_results():
    seen = {}

    def handler(request):
        seen["params"] = dict(request.url.params.multi_items())
        assert request.url.host == "archive.org"
        return httpx.Response(
            200,
            json={
                "response": {
                    "docs": [
                        {
                            "identifier": "good",
                            "title": "Good",
                            "creator": ["Ann"],
                            "licenseurl": CC_BY,
                        },
                        {"identifier": "nd", "title": "No", "licenseurl": CC_BY_ND},
                        {"identifier": "none", "title": "None"},
                        {"identifier": "../bad", "title": "Bad", "licenseurl": CC_BY},
                        {
                            "identifier": "pd",
                            "title": "PD",
                            "licenseurl": MARK,
                            "mediatype": "movies",
                        },
                        "junk",
                    ]
                }
            },
        )

    results = discovery.search("piano", client_for(handler))
    assert [r.identifier for r in results] == ["good", "pd"]
    assert results[0].creator == "Ann"
    assert results[0].license.label == "CC BY"
    assert results[1].media == "movies"
    assert "NOT licenseurl:(*-nd*)" in seen["params"]["q"]
    assert 'title:("piano")' in seen["params"]["q"]


def test_search_reports_an_unavailable_service():
    with pytest.raises(ApiError) as exc:
        discovery.search("piano", client_for(lambda r: httpx.Response(503)))
    assert exc.value.status == 502 and exc.value.code == "discovery_unavailable"

    def broken(request):
        raise httpx.ConnectError("down")

    with pytest.raises(ApiError):
        discovery.search("piano", client_for(broken))
    with pytest.raises(ApiError):
        discovery.search("piano", client_for(lambda r: httpx.Response(200, json={"response": {}})))


def item_json(**meta):
    base = {"mediatype": "audio", "title": "Song", "creator": "Ann", "licenseurl": CC_BY}
    base.update(meta)
    return {
        "metadata": base,
        "files": [
            {"name": "song.flac", "format": "Flac", "size": "900", "length": "60.5"},
            {"name": "song.mp3", "format": "VBR MP3", "size": "400", "length": "60.5"},
            {"name": "video/clip.mp4", "format": "MPEG4", "size": "300", "length": "61"},
            {"name": "cover.png", "format": "PNG", "size": "10"},
            {"name": "__ia_thumb.jpg", "format": "Item Tile", "size": "10"},
            {"name": "../escape.mp3", "format": "VBR MP3", "size": "10"},
            {"name": "hidden.mp3", "format": "VBR MP3", "size": "10", "private": "true"},
            {"name": "empty.mp3", "format": "VBR MP3", "size": "0"},
        ],
    }


def load(payload, identifier="song-1"):
    return discovery.load_item(identifier, client_for(lambda r: httpx.Response(200, json=payload)))


def test_item_lists_only_usable_files():
    item = load(item_json())
    assert [c.name for c in item.candidates] == ["song.flac", "song.mp3", "video/clip.mp4"]
    assert item.result.license.url == CC_BY
    assert item.result.url == "https://archive.org/details/song-1"


@pytest.mark.parametrize(
    "payload,code,status",
    [
        (item_json(licenseurl=CC_BY_ND), "license_not_allowed", 403),
        (item_json(licenseurl=None), "license_not_allowed", 403),
        (item_json(mediatype="texts"), "invalid_item", 422),
        ({**item_json(), "is_dark": True}, "not_found", 404),
        (item_json(**{"access-restricted-item": "true"}), "not_free", 403),
        ({}, "not_found", 404),
    ],
)
def test_item_is_rechecked_on_the_server(payload, code, status):
    with pytest.raises(ApiError) as exc:
        load(payload)
    assert (exc.value.code, exc.value.status) == (code, status)


def test_item_identifier_is_validated():
    for bad in ("", "../x", "a/b", "a b", "-x", "x" * 101):
        with pytest.raises(ApiError) as exc:
            discovery.load_item(bad, client_for(lambda r: httpx.Response(200, json={})))
        assert exc.value.code == "invalid_item"


def test_best_file_prefers_small_common_formats_within_limits():
    candidates = load(item_json()).candidates
    assert discovery.choose_candidate(candidates, 1000, 600).name == "song.mp3"
    assert discovery.choose_candidate(candidates, 350, 600).name == "video/clip.mp4"
    with pytest.raises(ApiError) as exc:
        discovery.choose_candidate(candidates, 100, 600)
    assert exc.value.code == "no_suitable_file"
    with pytest.raises(ApiError):
        discovery.choose_candidate(candidates, 1000, 30)


def test_named_file_must_belong_to_the_item_and_fit():
    candidates = load(item_json()).candidates
    assert discovery.choose_candidate(candidates, 1000, 600, "song.flac").name == "song.flac"
    for name in ("other.mp3", "../etc/passwd", "song.flac "):
        with pytest.raises(ApiError) as exc:
            discovery.choose_candidate(candidates, 1000, 600, name)
        assert exc.value.code == "not_found"
    with pytest.raises(ApiError):
        discovery.choose_candidate(candidates, 500, 600, "song.flac")


def test_download_url_is_encoded():
    assert (
        discovery.download_url("abc", "dir/My Song #1.mp3")
        == "https://archive.org/download/abc/dir/My%20Song%20%231.mp3"
    )


@pytest.mark.parametrize(
    "url,ok",
    [
        ("https://archive.org/download/a/b.mp3", True),
        ("https://ia800000.us.archive.org/1/items/a/b.mp3", True),
        ("https://dn710308.ca.archive.org/0/items/a/b.mp3", True),
        ("http://archive.org/download/a/b.mp3", False),
        ("https://archive.org.evil.test/a", False),
        ("https://evilarchive.org/a", False),
        ("https://user:pw@archive.org/a", False),
        ("https://archive.org:8443/a", False),
        ("https://127.0.0.1/a", False),
        ("file:///etc/passwd", False),
        ("https://archive.org:abc/a", False),
    ],
)
def test_only_archive_hosts_are_allowed(url, ok):
    assert discovery.host_allowed(url) is ok


def test_download_follows_archive_redirects_and_writes_the_file(tmp_path):
    def handler(request):
        if request.url.host == "archive.org":
            return httpx.Response(
                302, headers={"location": "https://dn1.us.archive.org/0/items/a/b.mp3"}
            )
        assert request.url.host == "dn1.us.archive.org"
        return httpx.Response(200, content=b"x" * 100)

    dest = tmp_path / "out.mp3"
    written = discovery.download(
        "https://archive.org/download/a/b.mp3", dest, 1000, client_for(handler)
    )
    assert written == 100 and dest.read_bytes() == b"x" * 100


def test_download_refuses_redirects_to_other_hosts(tmp_path):
    def handler(request):
        if request.url.host == "archive.org":
            return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})
        raise AssertionError("the redirect target must not be requested")

    with pytest.raises(ApiError) as exc:
        discovery.download(
            "https://archive.org/download/a/b.mp3", tmp_path / "o", 1000, client_for(handler)
        )
    assert exc.value.code == "download_blocked"
    assert not (tmp_path / "o").exists()


def test_download_stops_redirect_loops(tmp_path):
    def handler(request):
        return httpx.Response(302, headers={"location": "https://archive.org/loop"})

    with pytest.raises(ApiError) as exc:
        discovery.download(
            "https://archive.org/download/a/b.mp3", tmp_path / "o", 1000, client_for(handler)
        )
    assert exc.value.code == "download_failed"


def test_download_enforces_the_size_limit(tmp_path):
    declared = httpx.Response(200, content=b"x" * 50, headers={"content-length": "5000"})
    with pytest.raises(ApiError) as exc:
        discovery.download(
            "https://archive.org/a", tmp_path / "a", 100, client_for(lambda r: declared)
        )
    assert exc.value.status == 413

    def streamed(request):
        return httpx.Response(200, content=b"x" * (3 * 1024 * 1024))

    with pytest.raises(ApiError) as exc:
        discovery.download(
            "https://archive.org/a", tmp_path / "b", 2 * 1024 * 1024, client_for(streamed)
        )
    assert exc.value.code == "file_too_large"


def test_download_rejects_errors_and_empty_bodies(tmp_path):
    for response in (httpx.Response(404), httpx.Response(200, content=b"")):
        with pytest.raises(ApiError) as exc:
            discovery.download(
                "https://archive.org/a", tmp_path / "c", 100, client_for(lambda r, x=response: x)
            )
        assert exc.value.code == "download_failed"


def test_download_times_out(tmp_path):
    with pytest.raises(ApiError) as exc:
        discovery.download(
            "https://archive.org/a",
            tmp_path / "d",
            1000,
            client_for(lambda r: httpx.Response(200, content=b"x" * 10)),
            deadline=0.0,
        )
    assert exc.value.code == "download_timeout"


def test_summary_reports_fit_and_reason():
    item = load(item_json())
    assert discovery.summarize(item, 1000, 600) == {
        "fits": True,
        "format": "mp3",
        "sizeBytes": 400,
        "durationSeconds": 60.5,
    }
    assert discovery.summarize(item, 10, 600) == {"fits": False, "reason": "no_suitable_file"}


def test_verified_results_skip_items_that_fail_the_server_check():
    def handler(request):
        if request.url.path.endswith("/good"):
            return httpx.Response(200, json=item_json())
        if request.url.path.endswith("/nd"):
            return httpx.Response(200, json=item_json(licenseurl=CC_BY_ND))
        return httpx.Response(404)

    def result(identifier):
        return discovery.Result(
            identifier, identifier, None, discovery.parse_license(CC_BY), "audio", "u"
        )

    verified = discovery.verify_results(
        [result("good"), result("nd"), result("gone")], client_for(handler), 1000, 600
    )
    assert [r["identifier"] for r in verified] == ["good"]
    assert verified[0]["fits"] is True and verified[0]["license"]["label"] == "CC BY"


def test_verification_is_limited():
    calls = []

    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(200, json=item_json())

    results = [
        discovery.Result(f"id{n}", "t", None, discovery.parse_license(CC_BY), "audio", "u")
        for n in range(30)
    ]
    verified = discovery.verify_results(results, client_for(handler), 1000, 600, limit=5)
    assert len(verified) == 5 and len(calls) == 5
