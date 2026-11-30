"""Ordinary Golembane scoring in the native optimizer."""

from dataclasses import replace

import pytest

from tests.gear.test_native_scoring import context
from tracker.accounts.snapshot import ObservedItemFact
from tracker.content.loader import load_content
from tracker.domain.types import Container, SkillState, Source
from tracker.gear.catalog import EquipmentCatalog, load_catalog
from tracker.gear.models import CombatTarget
from tracker.gear.native import capture
from tracker.gear.optimizer import CombatOptionFilters, RoleConfig, optimize


@pytest.mark.parametrize(("item_id", "multiplier"), [(21742, 130), (25641, 115), (25643, 115)])
@pytest.mark.parametrize("on_task", [False, True])
def test_native_golembane_scoring(item_id, multiplier, on_task):
    native = pytest.importorskip("tracker.gear.native._scoring")
    search = context("crush")
    weapon = search.items[1].model_copy(update={"id": item_id})
    head = search.items[2].model_copy(update={"slayer_bonus": "all"})
    search.items = search.eligible = {item_id: weapon, 2: head}
    role = search.request.roles[0].model_copy(update={"on_slayer_task": on_task})
    search.request.roles = (role,)
    equipment = {"weapon": item_id, "head": 2}
    base = native.ScoringContext(search).score(equipment, 0, False)
    search.request.roles = (
        role.model_copy(update={"target": CombatTarget(defence_level=125, traits=("golem",))}),
    )
    actual = native.ScoringContext(search).score(equipment, 0, False)

    # Accurate style gives 102 effective Attack and 95 effective Strength.
    attack, max_hit = (7616, 22) if on_task else (6528, 19)
    attack = attack * multiplier // 100
    max_hit = max_hit * multiplier // 100
    defence = 134 * 64
    accuracy = (
        1 - (defence + 2) / (2 * (attack + 1)) if attack > defence else attack / (2 * (defence + 1))
    )
    assert actual["supported"]
    assert actual["accuracy"] == pytest.approx(accuracy)
    assert actual["dps"] == pytest.approx(accuracy * (max_hit / 2 + 1 / (max_hit + 1)) / 2.4)
    assert actual["dps"] > base["dps"]


def test_golembane_mixed_auto_search_native_parity():
    from tools.benchmark_gear_desktop import result_digest
    from tools.gear_search_quality_fixture import load_case

    case = load_case("melee_1m")
    content = load_content()
    catalog = load_catalog(content)
    ids = (21742, 25641, 25643, 11865, 1305)
    snapshot = replace(
        case.snapshot,
        skills={key: SkillState(99, None, Source.MANUAL, case.at) for key in content.skills},
        observed_items={
            (item_id, Container.BANK): ObservedItemFact(
                item_id, Container.BANK, 1, "golembane", case.at
            )
            for item_id in ids
        },
    )
    golem = RoleConfig(
        id="golem",
        style="crush",
        allowed_disciplines=("melee", "ranged", "magic"),
        target=CombatTarget(traits=("golem",), defence_level=175),
        combat_options=CombatOptionFilters(
            attack_types=("crush", "heavy", "magic"),
            stances=("accurate",),
            spells=("fire_bolt",),
        ),
    )
    request = case.request.model_copy(
        update={"roles": (golem, RoleConfig(id="ordinary", style="crush")), "mode": "owned"}
    )
    args = (
        snapshot,
        request,
        EquipmentCatalog({item_id: catalog.items[item_id] for item_id in ids}, catalog.revision),
        content,
        case.prices,
        case.at,
    )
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

    selected = actual["selected_solution"]
    assert selected is not None
    assert selected["loadouts"]["golem"]["performance"]["golembane_bonus"]["item_id"] == 21742
    assert selected["loadouts"]["ordinary"]["performance"]["golembane_bonus"] is None
    assert result_digest(actual) == result_digest(reference)
    assert evidence.snapshot()["native_requests"] > 0
    assert evidence.snapshot()["fallback_requests"] == 0
