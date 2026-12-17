"""PvP browser endpoints use the active local snapshot and the shared search gate."""

import pytest

from tests.api.test_gear_optimizations import scenario
from tracker.gear.native import NativeSearchUnavailable, NativeSearchUnsupported

URL = "/ui-api/gear/pvp"


def test_pvp_catalog_available_without_account(client):
    reply = client.get(URL)
    assert reply.status_code == 200, reply.text
    assert reply.headers["cache-control"] == "no-store"
    data = reply.json()
    assert data["model_version"]
    assert len(data["presets"]) == 8
    assert data["names"]["11802"] == "Armadyl godsword"
    assert all(
        str(item_id) in data["names"]
        for preset in data["presets"]
        for item_id in preset["equipment"].values()
    )


def test_pvp_rejects_malformed_scenarios(client):
    reply = client.post(URL, json={"unexpected": True})
    assert reply.status_code == 422
    assert reply.json()["error"]["code"] == "invalid_request"


def test_pvp_missing_account(client):
    body = {
        "expected_snapshot_id": "missing",
        "roles": {"tank": {}, "melee": {}},
        "targets": [{"name": "Target"}],
        "objectives": {"dps": 1},
    }
    reply = client.post(URL, json=body)
    assert reply.status_code == 409
    assert reply.json()["error"]["code"] == "account_unavailable"


def request_body(client, session_factory):
    data = scenario(client, session_factory, ids=(1333, 1163))
    return {
        "expected_snapshot_id": data["expected_snapshot_id"],
        "mode": "owned",
        "roles": {"tank": {}, "melee": {"locks": {"weapon": 1333}}},
        "targets": [{"name": "Unarmoured"}],
        "objectives": {"dps": 1, "defence_roll:mean:slash": 1},
    }


def test_pvp_admission(client, app, session_factory):
    body = request_body(client, session_factory)
    assert (
        client.post(URL, json=body, headers={"Origin": "https://foreign.example"}).status_code
        == 403
    )
    assert client.post(URL, json={**body, "expected_snapshot_id": "stale"}).status_code == 409
    with app.state.gear_service._optimization_lock:
        reply = client.post(URL, json=body)
    assert reply.status_code == 503, reply.text
    assert reply.json()["error"]["code"] == "optimizer_busy"


def test_pvp_real_search(client, session_factory):
    body = request_body(client, session_factory)
    progress_id = "7285363f-b5f6-4057-8755-630ec899e86b"
    reply = client.post(URL, json=body, headers={"X-Pvp-Progress": progress_id})
    progress = client.get(
        "/ui-api/gear/optimizations/progress", params={"progress_id": progress_id}
    ).json()
    assert progress["progress"]["phase"] == "complete"
    assert reply.status_code == 200, reply.text
    assert reply.headers["cache-control"] == "no-store"
    result = reply.json()
    assert result["references"]["dps"] > 0
    point = next(group for group in result["frontiers"] if group["limit"] is None)["points"][0]
    assert point["loadouts"]["melee"]["equipment"]["weapon"] == 1333
    assert point["score"] == point["objective_values"]["dps"]
    assert 0 < point["aggregate_score"] <= 100
    assert len(point["transitions"]) == 2


@pytest.mark.parametrize(
    ("failure", "status", "code"),
    [
        (ValueError("optimization_cancelled"), 499, "optimization_cancelled"),
        (ValueError("Invalid item"), 422, "invalid_request"),
        (NativeSearchUnsupported("Bad inputs"), 422, "native_search_unsupported"),
        (NativeSearchUnavailable("Internal details"), 503, "native_search_unavailable"),
    ],
)
def test_pvp_failure_releases_gate(
    client, session_factory, monkeypatch, app, failure, status, code
):
    body = request_body(client, session_factory)

    def fail(*args):
        raise failure

    monkeypatch.setattr("tracker.api.gear_pvp.optimize_pvp", fail)
    reply = client.post(URL, json=body)
    assert reply.status_code == status
    assert reply.json()["error"]["code"] == code
    assert "Internal details" not in reply.text
    assert not app.state.gear_service._optimization_lock.locked()
