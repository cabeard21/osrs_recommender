"""Golembane reaches optimization and exact evaluation for selected NPCs."""

import pytest

from tests.api.test_gear_optimizations import scenario
from tracker.gear.npcs import npc_catalog


@pytest.mark.parametrize(
    ("npc_id", "weapon_id", "percent", "on_task"),
    [
        (16305, 21742, 30, False),
        (16309, 25641, 15, False),
        (412, 25643, 15, True),
    ],
)
def test_catalog_golem_optimization_and_exact_evaluation_agree(
    client, session_factory, monkeypatch, npc_id, weapon_id, percent, on_task
):
    from tracker.api import gear_evaluations

    head = {"head": 11864} if on_task else {}
    equipment = {"weapon": weapon_id, **head}
    body = scenario(client, session_factory, ids=tuple(equipment.values()))
    entry = next(e for e in npc_catalog().entries.values() if e["npc_id"] == npc_id)
    body["locks"] = equipment
    body["roles"][0].update(
        style="crush",
        on_slayer_task=on_task,
        target=entry["target"],
        target_selection={"key": entry["key"], "catalog_revision": entry["catalog_revision"]},
    )

    optimized = client.post("/ui-api/gear/optimizations", json=body)
    assert optimized.status_code == 200, optimized.text
    result = optimized.json()["result"]
    assert result["selected_solution"] is not None, result
    performance = result["selected_solution"]["loadouts"]["single"]["performance"]
    assert performance["golembane_bonus"] == {
        "item_id": weapon_id,
        "accuracy_percent": percent,
        "damage_percent": percent,
    }
    assert bool(performance["slayer_effects"]) is on_task
    assert result["assumptions"]["golembane_model_version"] == "golembane-v1"

    request = {
        "scenario": body,
        "baseline_loadouts": {"single": equipment},
        "proposed_loadouts": {"single": equipment},
    }
    evaluated = client.post("/ui-api/gear/evaluations", json=request)
    assert evaluated.status_code == 200, evaluated.text
    assert evaluated.json()["proposed"]["performance"] == performance
    monkeypatch.setattr(gear_evaluations, "GOLEMBANE_MODEL_VERSION", "golembane-test")
    versioned = client.post("/ui-api/gear/evaluations", json=request)
    assert versioned.status_code == 200, versioned.text
    assert (
        versioned.json()["assumptions_fingerprint"] != evaluated.json()["assumptions_fingerprint"]
    )
