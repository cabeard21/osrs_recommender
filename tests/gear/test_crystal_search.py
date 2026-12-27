"""Crystal weapons should survive bounded search with all partial armour bonuses."""

from dataclasses import replace
from itertools import product
from types import SimpleNamespace

import pytest

from tests.gear.test_catalog_coverage_phase2 import NOW, snapshot
from tracker.content.loader import load_content
from tracker.domain.types import QuestStatus
from tracker.gear.catalog import EquipmentCatalog, load_catalog
from tracker.gear.combat import evaluate_loadout
from tracker.gear.optimizer import OptimizationRequest, RoleConfig, optimize
from tracker.gear.search_scaffolds import attack_seeds, contextual_candidates


def test_crystal_candidates_and_seeds_respect_locks():
    role = RoleConfig(id="range", style="ranged", on_slayer_task=True)
    ids = (23983, 25865, 23971, 23975, 23979, 11865)
    search = SimpleNamespace(
        request=OptimizationRequest(mode="owned", roles=(role,)),
        eligible={i: SimpleNamespace(slayer_bonus="all" if i == 11865 else None) for i in ids},
        budget_item_rank=lambda i: i,
    )
    assert contextual_candidates(search, "weapon", [861, 23983, 25865]) == [23983, 25865]
    assert contextual_candidates(search, "body", [23975, 2503]) == [23975]
    seeds = attack_seeds(search, (role,))
    assert {"head": 23971, "body": 23975, "legs": 23979} in seeds
    assert {"head": 11865, "body": 23975, "legs": 23979} in seeds
    assert {"legs": 23979} in seeds
    assert len(attack_seeds(search, (role,), best_only=True)) == 1
    locked = role.model_copy(update={"locks": {"head": None, "body": 2503}})
    assert attack_seeds(search, (locked,)) == [{"legs": 23979}]
    shield = role.model_copy(update={"locks": {"shield": 1187}})
    assert not attack_seeds(search, (shield,))


@pytest.mark.parametrize("task", [False, True])
@pytest.mark.parametrize("native", [False, True])
def test_unlocked_crystal_search_matches_exhaustive_dps(task, native):
    if native:
        pytest.importorskip("tracker.gear.native._scoring")
    content = load_content()
    catalog = load_catalog(content)
    levels = dict.fromkeys(content.skills, 99)
    ids = (23983, 25865, 23971, 23975, 23979, 11865)
    items = {i: catalog.items[i] for i in ids}
    player = replace(
        snapshot(
            levels=levels, owned=ids, quests=dict.fromkeys(content.quests, QuestStatus.COMPLETE)
        ),
        members=True,
    )
    role = RoleConfig(id="range", style="ranged", stance="rapid", on_slayer_task=task)
    combinations = product(ids[:2], (None, 23971, 11865), (None, 23975), (None, 23979))
    best = max(
        evaluate_loadout([items[i] for i in loadout if i], role, levels).dps
        for loadout in combinations
    )
    result = optimize(
        player,
        OptimizationRequest(roles=(role,), mode="owned"),
        EquipmentCatalog(items, revision=catalog.revision),
        content,
        {},
        NOW,
        _native_search=native,
        _native_required=native,
        _execution_profile="combined",
        _fixed_reporting=True,
        _factored_evaluation=True,
        _compact_states=True,
    )
    loadout = result["selected_solution"]["loadouts"]["range"]
    assert loadout["performance"]["dps"] == pytest.approx(best)
    assert set(loadout["equipment"].values()) == {25865, 23975, 23979, 11865 if task else 23971}


@pytest.mark.parametrize("auto", [False, True])
def test_crystal_auto_and_joint_parity(auto):
    from tools.benchmark_gear_desktop import without_observations
    from tracker.gear.native import capture
    from tracker.gear.optimizer import CombatOptionFilters

    pytest.importorskip("tracker.gear.native._scoring")
    content = load_content()
    full = load_catalog(content)
    ids = (23983, 23971, 23975, 23979, 4151)
    catalog = EquipmentCatalog({i: full.items[i] for i in ids}, revision=full.revision)
    player = replace(
        snapshot(
            levels=dict.fromkeys(content.skills, 99),
            owned=ids,
            quests=dict.fromkeys(content.quests, QuestStatus.COMPLETE),
        ),
        members=True,
    )
    role = RoleConfig(
        id="range",
        style="ranged",
        stance="rapid",
        allowed_disciplines=("melee", "ranged") if auto else None,
        combat_options=CombatOptionFilters(
            attack_types=("slash", "standard"),
            stances=("rapid", "accurate"),
            spells=("fire_strike",),
        )
        if auto
        else None,
    )
    roles = (role,) if auto else (role, RoleConfig(id="melee", style="slash"))
    request = OptimizationRequest(mode="owned", roles=roles, max_swaps=1)
    args = player, request, catalog, content, {}, NOW
    flags = {
        "_execution_profile": "combined",
        "_fixed_reporting": True,
        "_factored_evaluation": True,
        "_compact_states": True,
        "_complete_frontiers": True,
        "_running_frontier": True,
    }
    expected = optimize(*args, **flags)
    with capture() as evidence:
        actual = optimize(*args, **flags, _native_search=True, _native_required=True)
    assert evidence.snapshot()["fallback_requests"] == 0
    assert evidence.snapshot()["native_requests"] > 0
    assert without_observations(actual) == without_observations(expected)
    assert set(actual["selected_solution"]["loadouts"]["range"]["equipment"].values()) == set(
        ids[:-1]
    )
