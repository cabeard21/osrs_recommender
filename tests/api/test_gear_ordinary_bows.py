"""Check the ten-tile bow choice and exact comparison through the Gear API."""

import pytest

from tests.api.test_gear_optimizations import scenario
from tracker.db.models import Player


def test_ten_tile_rapid_bow_optimization_and_exact_trial(client, session_factory):
    body = scenario(client, session_factory, ids=(10284, 859, 861, 892))
    with session_factory() as session:
        session.query(Player).one().members = True
        session.commit()
    role = {
        "id": "single",
        "style": "ranged",
        "stance": "rapid",
        "safe_spotting": True,
        "minimum_attack_range": 10,
        "combat_options": {"attack_types": ["standard"], "stances": ["rapid"], "spells": []},
    }
    request = {
        **body,
        "roles": [role],
        "expected_snapshot_id": client.get("/ui-api/gear/context").json()["account"]["snapshot_id"],
    }
    reply = client.post("/ui-api/gear/optimizations", json=request)
    assert reply.status_code == 200, reply.text
    result = reply.json()["result"]
    assert result["selected_solution"] is not None
    loadout = result["selected_solution"]["loadouts"]["single"]
    assert loadout["equipment"] == {"weapon": 10284, "ammunition": 892}
    option = loadout["combat_option"]
    assert option["attack_type"] == "standard" and option["stance"] == "rapid"
    assert loadout["performance"]["attack_range_tiles"] == 10
    assert loadout["performance"]["attack_interval"] == pytest.approx(2.4)
    trial = client.post(
        "/ui-api/gear/evaluations",
        json={
            "scenario": request,
            "baseline_loadouts": {"single": loadout["equipment"]},
            "proposed_loadouts": {"single": {"weapon": 859, "ammunition": 892}},
            "baseline_combat_options": {"single": option},
            "proposed_combat_options": {"single": option},
        },
    )
    assert trial.status_code == 200, trial.text
    comparison = trial.json()
    assert comparison["assumptions_fingerprint"] == result["assumptions_fingerprint"]
    assert comparison["baseline"]["performance"] == loadout["performance"]
    longbow = comparison["proposed"]["performance"]
    assert longbow["attack_range_tiles"] == 10
    assert longbow["attack_interval"] == pytest.approx(3)
    assert 0 < longbow["dps"] < loadout["performance"]["dps"]
