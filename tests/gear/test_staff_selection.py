"""Regression tests for selecting legal staff casts and set scaffolds."""

from types import SimpleNamespace

import pytest

from tracker.gear.models import CombatTarget
from tracker.gear.optimizer import RoleConfig
from tracker.gear.search_scaffolds import attack_seeds, contextual_candidates
from tracker.gear.staff_selection import substituted_spell


@pytest.mark.parametrize(
    "spell,level,changed",
    [
        ("wind_blast", 69, True),
        ("wind_wave", 69, False),
        ("water_wave", 75, True),
        ("fire_wave", 75, False),
        ("ice_barrage", 99, False),
    ],
)
def test_autocast_requires_actual_spell(spell, level, changed):
    target = CombatTarget(weakness_element="fire", weakness_percent=50)
    assert substituted_spell(SimpleNamespace(id=30634), spell, target, {"magic": level}) is changed
    assert not substituted_spell(SimpleNamespace(id=11998), spell, target, {"magic": level})


def test_preserve_ahrim_and_affordable_rune_sources():
    role = RoleConfig(id="mage", style="magic")
    ids = [4708, 4710, 4712, 4714, 12851, 11998, 12000, 30634, 1393, 24423]
    request = SimpleNamespace(
        roles=(role,), locks={}, objectives=[SimpleNamespace(kind="gp_per_damage")], wilderness=None
    )
    search = SimpleNamespace(
        request=request, eligible=dict.fromkeys(ids), budget_item_rank=lambda i: i
    )
    assert attack_seeds(search, (role,)) == [
        {"head": 4708, "weapon": 4710, "body": 4712, "legs": 4714, "neck": 12851}
    ]
    assert contextual_candidates(search, "weapon", [4710, *ids[5:]]) == [4710, *ids[5:]]
    assert attack_seeds(search, (role.model_copy(update={"locks": {"neck": None}}),)) == []


@pytest.mark.parametrize("item_id", [24423, 24424, 24425, 27624, 28264, 4862, 12853, 12795, 22370])
def test_assembly_needs_ownership_or_specific_assumption(item_id):
    from tracker.gear.evaluation import item_problems
    from tracker.gear.optimizer import OptimizationRequest

    role = RoleConfig(id="mage", style="magic")
    request = OptimizationRequest(roles=(role,), mode="future", include_untradeables=True)
    fact = {
        "ownership": {"status": "unowned"},
        "acquisition": "untradeable",
        "wear": {"status": "satisfied"},
    }
    assert item_problems(item_id, fact, request)
    assert not item_problems(
        item_id, fact, request.model_copy(update={"assumed_item_ids": (item_id,)})
    )
    assert not item_problems(item_id, {**fact, "ownership": {"status": "owned"}}, request)


@pytest.mark.parametrize(
    "weapon,roll,dps",
    [
        (27785, 22005, 4.111591788),
        (11998, 23040, 4.429090173),
        (12000, 23328, 4.43832426),
        (30634, 23040, 5.072214265),
    ],
)
def test_chilled_jelly_swap(weapon, roll, dps):
    from tracker.content.loader import load_content
    from tracker.gear.catalog import load_catalog
    from tracker.gear.combat import evaluate_loadout
    from tracker.gear.support import project_catalog

    catalog = project_catalog(load_catalog(load_content()), "community_best_effort")
    ids = (3755, 13122, 34425, 20226, weapon, 6916, 20714, 6924, 7462, 29806, 22975)
    role = RoleConfig(
        id="mage",
        style="magic",
        spell="fire_blast",
        stance="accurate",
        on_slayer_task=True,
        target=CombatTarget(
            magic_level=95, defence_level=70, weakness_element="fire", weakness_percent=50
        ),
    )
    role = role.model_copy(update={"active_prayer_ids": ("mystic_might",)})
    result = evaluate_loadout([catalog.items[i] for i in ids], role, {"magic": 69})
    assert result.supported, result.limitations
    assert result.attack_roll == roll
    assert result.dps == pytest.approx(dps)


@pytest.mark.parametrize("native", [False, True])
@pytest.mark.parametrize(
    "staff,spells,expected",
    [
        (4710, ("ice_barrage",), "ice_barrage"),
        (30634, ("wind_blast", "fire_blast"), "fire_blast"),
        (30634, ("wind_blast",), None),
    ],
)
def test_complete_magic_search(native, staff, spells, expected):
    from tests.gear.test_catalog_coverage_phase2 import NOW, snapshot
    from tracker.content.loader import load_content
    from tracker.domain.types import QuestStatus
    from tracker.gear.catalog import EquipmentCatalog, load_catalog
    from tracker.gear.optimizer import CombatOptionFilters, OptimizationRequest, optimize

    if native:
        pytest.importorskip("tracker.gear.native._scoring")
    ids = (staff, 4708, 4712, 4714, 12851) if staff == 4710 else (staff,)
    content = load_content()
    catalog = load_catalog(content)
    player = snapshot(
        owned=ids,
        levels=dict.fromkeys(content.skills, 99),
        quests={"desert_treasure_i": QuestStatus.COMPLETE},
    )
    role = RoleConfig(
        id="mage",
        style="magic",
        target=CombatTarget(weakness_element="fire", weakness_percent=50),
        combat_options=CombatOptionFilters(
            attack_types=("magic",), stances=("accurate",), spells=spells
        ),
    )
    result = optimize(
        player,
        OptimizationRequest(roles=(role,), mode="owned", locks={"weapon": staff}),
        EquipmentCatalog({i: catalog.items[i] for i in ids}, revision=catalog.revision),
        content,
        {},
        NOW,
        _native_search=native,
        _execution_profile="combined",
        _fixed_reporting=True,
        _factored_evaluation=True,
        _compact_states=True,
        _complete_frontiers=True,
        _running_frontier=True,
    )
    solution = result["selected_solution"]
    if expected is None:
        assert solution is None
    else:
        assert solution["loadouts"]["mage"]["combat_option"]["spell"] == expected
        assert set(solution["loadouts"]["mage"]["equipment"].values()) == set(ids)
