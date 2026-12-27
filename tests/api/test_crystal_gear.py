"""Exact crystal gear access through the dashboard and shared optimizer service."""

import pytest

from tests.api.test_gear_optimizations import NOW, scenario
from tracker.accounts.service import AccountService
from tracker.db.models import Player, QuestState, SkillSnapshot
from tracker.domain.types import QuestStatus, Source
from tracker.gear.evaluation import item_problems
from tracker.gear.optimizer import OptimizationRequest
from tracker.gear.pvp_pools import reviewed_items


def crystal_scenario(client, session_factory, ids):
    request = scenario(client, session_factory, ids=ids)
    with session_factory() as session:
        session.get(Player, 1).members = True
        session.add(
            SkillSnapshot(
                player_id=1, skill="agility", level=70, source=Source.RUNELITE, observed_at=NOW
            )
        )
        session.add(
            QuestState(
                player_id=1,
                quest_id="roving_elves",
                status=QuestStatus.COMPLETE,
                source=Source.RUNELITE,
                observed_at=NOW,
            )
        )
        session.commit()
    return {
        **request,
        "roles": [{"id": "single", "style": "ranged", "stance": "rapid"}],
        "expected_snapshot_id": AccountService(session_factory).get_snapshot(1).fingerprint,
    }


@pytest.mark.parametrize("policy", ["verified_only", "community_best_effort"])
def test_owned_crystal_bow_without_ammo(client, app, session_factory, policy):
    ids = (23983, 23971, 23975, 23979)
    request = crystal_scenario(client, session_factory, ids)
    reply = client.post("/ui-api/gear/optimizations", json={**request, "support_policy": policy})
    assert reply.status_code == 200, reply.text
    data = reply.json()
    row = data["result"]["selected_solution"]["loadouts"]["single"]
    assert set(row["equipment"].values()) == set(ids)
    assert row["performance"]["crystal_armour_bonus"] == {
        "accuracy_percent": 30,
        "damage_percent": 15,
    }
    assert data["baseline"]["performance"] == row["performance"]
    gear = app.state.gear_service
    snapshot = AccountService(session_factory).get_snapshot(1)
    for i in ids:
        fact = gear.physical_item(snapshot, i)
        assert fact["preparation"]["charges"] == "unknown"
        assert fact["preparation"]["source_item_id"] == i
        assert fact["acquisition"] == "untradeable"


def test_only_exact_forms_can_be_assumed(client, app, session_factory):
    request = crystal_scenario(client, session_factory, (4207, 25862, 23977))
    gear = app.state.gear_service
    snapshot = AccountService(session_factory).get_snapshot(1)
    pvp = reviewed_items(gear.equipment_catalog().items)
    for i in (23983, 24123, 25865, 25867, 23975, 27745):
        assert i not in pvp
        fact = gear.physical_item(snapshot, i)
        assert fact["planning_ownership"]["status"] != "owned"
        assert fact["price"]["amount_gp"] is None
        usable = OptimizationRequest.model_validate(
            {
                **request,
                "mode": "usable",
                "include_untradeables": True,
                "budget_gp": 100000000,
            }
        )
        assert "explicit" in item_problems(i, fact, usable)[0]
        future = usable.model_copy(update={"mode": "future", "assumed_item_ids": (i,)})
        assert not item_problems(i, fact, future)
        assert item_problems(i, fact, future.model_copy(update={"excluded_item_ids": (i,)}))
    reply = client.post(
        "/ui-api/gear/optimizations",
        json={
            **request,
            "mode": "future",
            "assumed_item_ids": [25867],
        },
    )
    assert reply.status_code == 200, reply.text
    row = reply.json()["result"]["selected_solution"]["loadouts"]["single"]
    assert row["equipment"]["weapon"] == 25867


def test_crystal_mcp_auto_and_melee_switch(client, app, session_factory):
    from pathlib import Path
    from types import SimpleNamespace

    from fastapi.testclient import TestClient

    from tracker.mcp.server import build_server, create_http_app
    from tracker.mcp.settings import MCPSettings
    from tracker.quest_cape.catalog import load_catalog
    from tracker.quest_cape.service import QuestCapeService

    base = crystal_scenario(client, session_factory, (4151, 25865, 23975))
    snapshot = AccountService(session_factory).get_snapshot(1)
    server = build_server(
        SimpleNamespace(get_snapshot=lambda: snapshot),
        QuestCapeService(load_catalog(Path("content/quest_cape/catalog.json"))),
        app.state.gear_service,
        SimpleNamespace(get_prices=dict),
    )
    request = {
        **base,
        "max_swaps": 3,
        "roles": [
            {
                "id": "auto",
                "style": "ranged",
                "allowed_disciplines": ["melee", "ranged"],
                "combat_options": {
                    "attack_types": ["standard", "slash"],
                    "stances": ["rapid", "accurate"],
                    "spells": [],
                },
                "locks": {"weapon": 25865},
            },
            {"id": "melee", "style": "slash", "stance": "accurate"},
        ],
    }
    endpoint = create_http_app(server, MCPSettings(enabled=True, player_id=1))
    with TestClient(endpoint, base_url="http://127.0.0.1:8503") as mcp:
        result = mcp.post(
            "/mcp",
            headers={"Accept": "application/json, text/event-stream"},
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "optimize_gear", "arguments": {"request": request}},
            },
        ).json()["result"]
    assert not result.get("isError"), result
    rows = result["structuredContent"]["selected_solution"]["loadouts"]
    assert rows["auto"]["discipline"] == "ranged"
    assert rows["auto"]["performance"]["crystal_armour_bonus"]["damage_percent"] == 7.5
    assert rows["melee"]["equipment"]["weapon"] == 4151
    assert not rows["melee"]["performance"].get("crystal_armour_bonus")


@pytest.mark.parametrize(
    "query,expected",
    [("Crystal bow", {23983, 24123}), ("Bow of Faerdhinen", {25865, 25867})],
)
def test_usable_bows_visible_in_first_five_results(client, query, expected):
    page = client.get("/ui-api/gear/items", params={"slot": "weapon", "q": query, "limit": 5})
    assert page.status_code == 200, page.text
    assert expected <= {item["item_id"] for item in page.json()["items"]}
