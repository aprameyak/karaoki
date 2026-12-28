import httpx
import pytest

from app import rights
from app.routes.discover import get_client
from app.routes.sheets import get_catalogue_client

WORK = "11111111-1111-1111-1111-111111111111"
CC_BY = "http://creativecommons.org/licenses/by/4.0/"


def catalogue(died="1827-03-26", composer="c1"):
    def handler(request):
        path = request.url.path
        relations = [{"type": "composer", "artist": {"id": composer, "name": "Ludwig van Beethoven"}}]
        if path == "/ws/2/work":
            return httpx.Response(200, json={"works": [{"id": WORK, "title": "Ode", "relations": relations}]})
        if path.startswith("/ws/2/work/"):
            return httpx.Response(200, json={"title": "Ode", "relations": relations if composer else []})
        return httpx.Response(200, json={"life-span": {"end": died} if died else {}})

    return httpx.Client(transport=httpx.MockTransport(handler))


def archive(title="Ode played on piano"):
    def handler(request):
        if request.url.path == "/advancedsearch.php":
            return httpx.Response(200, json={"response": {"docs": [{"identifier": "ode", "title": title, "licenseurl": CC_BY}]}})
        return httpx.Response(
            200,
            json={
                "metadata": {"mediatype": "audio", "title": title, "licenseurl": CC_BY},
                "files": [{"name": "ode.mp3", "size": "1000", "length": "3"}],
            },
        )

    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def services(app, redis_client):
    def install(**kwargs):
        title = kwargs.pop("title", "Ode played on piano")
        app.dependency_overrides[get_catalogue_client] = lambda: catalogue(**kwargs)
        app.dependency_overrides[get_client] = lambda: archive(title)

    return install


def test_public_domain_work_creates_a_sheet(client, login, make_user, services):
    login(make_user())
    services()
    created = client.post("/v1/sheets", json={"workId": WORK})
    assert created.status_code == 202, created.text
    sheet = created.json()["sheet"]
    assert sheet["status"] == "queued" and sheet["source_license"] == "CC BY"
    assert [s["id"] for s in client.get("/v1/sheets").json()["sheets"]] == [sheet["id"]]
    again = client.post("/v1/sheets", json={"workId": WORK})
    assert again.json()["error"]["code"] == "sheet_in_progress"


@pytest.mark.parametrize("died", ["1990-01-01", None])
def test_protected_or_unknown_work_is_refused_with_alternatives(client, login, make_user, services, died):
    login(make_user())
    services(died=died)
    report = client.get(f"/v1/sheets/rights/{WORK}").json()
    assert report["allowed"] is False and report["alternatives"]
    assert client.post("/v1/sheets", json={"workId": WORK}).status_code == 403


def test_recording_must_name_the_work(client, login, make_user, services):
    login(make_user())
    services(title="Something else entirely")
    assert client.post("/v1/sheets", json={"workId": WORK}).json()["error"]["code"] == "no_recording"


def test_work_without_credits_is_refused(redis_client):
    assert rights.check(WORK, catalogue(composer=None), redis_client)["allowed"] is False


def test_traditional_work_is_allowed(redis_client):
    assert rights.check(WORK, catalogue(composer=rights.TRADITIONAL_ID, died=None), redis_client)["allowed"]


def test_other_users_cannot_read_or_delete(client, login, make_user, services):
    login(make_user())
    services()
    sheet = client.post("/v1/sheets", json={"workId": WORK}).json()["sheet"]
    login(make_user())
    assert client.get(f"/v1/sheets/{sheet['id']}").status_code == 404
    assert client.delete(f"/v1/sheets/{sheet['id']}").status_code == 404
