"""Compiled magic attack resolution must match full Python loadout scoring."""

import pytest

from tests.gear.test_native_scoring import context
from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import evaluate_prepared_score, numeric_attack_interval
from tracker.gear.models import CombatTarget
from tracker.gear.scoring import prepare_equipment


@pytest.fixture(scope="module")
def catalog():
    return load_catalog(load_content())


@pytest.mark.parametrize(
    "ids, spell, supported",
    [
        ((11998, 20714, 34425), "fire_blast", True),
        ((12000, 11865), "earth_wave", True),
        ((30634, 20714), "fire_blast", True),
        ((30634,), "fire_surge", True),
        ((30634,), "fire_strike", True),
        ((24423,), "fire_bolt", True),
        ((4710,), "ice_barrage", False),
        ((4710, 4708, 4712, 4714, 12851), "ice_barrage", True),
        ((4710, 4708, 4712, 4714, 12851), "fire_wave", True),
        ((12904,), "water_bolt", True),
        ((12904, 20714, 21140), "fire_wave", True),
        ((30634, 20714, 21140), "fire_wave", True),
        ((30634,), "water_wave", False),
        ((4710, 4708, 4712, 4714, 12851, 21140), "smoke_barrage", True),
        ((4710, 4708, 4712, 4714, 12851), "dark_demonbane", True),
        ((12904, 12931), "earth_blast", True),
        ((27624,), "smoke_barrage", True),
        ((4675,), "smoke_rush", True),
    ],
)
@pytest.mark.parametrize("pages", ["burnt", "searing"])
def test_native_staff_effects(catalog, ids, spell, supported, pages):
    native = pytest.importorskip("tracker.gear.native._scoring")
    search = context("magic")
    search.items = {i: catalog.items[i] for i in ids}
    search.eligible = search.items
    role = search.request.roles[0].model_copy(
        update={
            "spell": spell,
            "mark_of_darkness": spell == "dark_demonbane",
            "on_slayer_task": True,
            "fire_tome_pages": pages,
            "target": CombatTarget(
                traits=("vampyre2",) if 21140 in ids else ("demon",),
                poison_susceptibility="susceptible",
                venom_susceptibility="susceptible",
                magic_level=95,
                weakness_element="fire",
                weakness_percent=50,
            ),
        }
    )
    search.request.roles = (role,)
    equipment = {item.slot: item.id for item in search.items.values()}
    expected = evaluate_prepared_score(
        prepare_equipment(list(search.items.values())), role, search.levels
    )
    actual = native.ScoringContext(search).score(equipment, 0, False)
    assert expected.supported == actual["supported"] == supported
    if supported:
        assert actual["accuracy"] == expected.accuracy
        assert actual["dps"] == expected.dps
        assert actual["interval"] == numeric_attack_interval(search.items[ids[0]], role)


@pytest.mark.parametrize(
    "ids,spells",
    [
        ((11998, 12000, 30634, 20714, 34425), ("fire_blast", "water_blast")),
        ((4710, 4708, 4712, 4714, 12851), ("ice_barrage",)),
        ((12904, 12931, 21006, 6914), ("earth_blast",)),
    ],
)
def test_native_staff_search(catalog, ids, spells):
    from dataclasses import replace

    from tools.benchmark_gear_desktop import result_digest
    from tools.gear_search_quality_fixture import load_case
    from tracker.accounts.snapshot import ObservedItemFact
    from tracker.domain.types import Container, QuestStatus, SkillState, Source
    from tracker.gear.catalog import EquipmentCatalog
    from tracker.gear.native import capture
    from tracker.gear.optimizer import CombatOptionFilters, RoleConfig, optimize

    pytest.importorskip("tracker.gear.native._scoring")
    case = load_case("melee_1m")
    content = load_content()
    snapshot = replace(
        case.snapshot,
        skills={k: SkillState(99, None, Source.MANUAL, case.at) for k in content.skills},
        quests={**case.snapshot.quests, "desert_treasure_i": QuestStatus.COMPLETE},
        observed_items={
            (i, Container.BANK): ObservedItemFact(i, Container.BANK, 1, "staves", case.at)
            for i in ids
        },
    )
    role = RoleConfig(
        id="mage",
        style="magic",
        target=CombatTarget(
            weakness_element="fire", weakness_percent=50, venom_susceptibility="susceptible"
        ),
        combat_options=CombatOptionFilters(
            attack_types=("magic",), stances=("accurate",), spells=spells
        ),
    )
    request = case.request.model_copy(update={"roles": (role,), "mode": "owned"})
    gear = EquipmentCatalog({i: catalog.items[i] for i in ids}, revision=catalog.revision)
    args = snapshot, request, gear, content, case.prices, case.at
    flags = {
        "_execution_profile": "combined",
        "_fixed_reporting": True,
        "_factored_evaluation": True,
        "_compact_states": True,
        "_complete_frontiers": True,
        "_running_frontier": True,
    }
    reference = optimize(*args, **flags)
    with capture() as evidence:
        actual = optimize(*args, **flags, _native_search=True)
    assert actual["selected_solution"] is not None
    assert actual["selected_solution"]["loadouts"]["mage"]["equipment"]["weapon"] in ids
    assert result_digest(actual) == result_digest(reference)
    assert evidence.snapshot()["native_requests"] > 0
    assert evidence.snapshot()["fallback_requests"] == 0
