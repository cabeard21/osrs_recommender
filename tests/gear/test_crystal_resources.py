"""Internal bow ammunition, charge reporting and upkeep have separate semantics."""

from datetime import UTC, datetime

import pytest

from tests.gear.test_combat_options import account
from tracker.gear.combat_options import enumerate_combat_options
from tracker.gear.compact_costs import CostEvaluator
from tracker.gear.models import EquipmentBonuses, EquipmentDefinition
from tracker.gear.running_costs import evaluate_running_cost

NOW = datetime(2026, 12, 26, tzinfo=UTC)


def bow(item_id):
    return EquipmentDefinition(
        id=item_id,
        name="Crystal test bow",
        slot="weapon",
        attack_styles=("ranged",),
        attack_speed=5,
        attack_profiles=(("ranged", "rapid"),),
        bonuses=EquipmentBonuses(ranged=100, ranged_strength=78),
    )


@pytest.mark.parametrize("weapon_id", [23983, 24123, 25865, 25867, 25896, 33021])
def test_internal_standard_shots(weapon_id):
    (option,) = enumerate_combat_options(bow(weapon_id), account(), discipline="ranged", levels={})
    assert option.attack_type == "standard"
    assert option.ammunition == "not_applicable"
    charged = weapon_id in {23983, 24123, 25865}
    assert option.charges == ("unknown" if charged else "not_applicable")


@pytest.mark.parametrize("weapon_id", [23983, 24123, 25865, 25867, 25896, 33021])
@pytest.mark.parametrize("armour", [None, ("head", 23971), ("body", 27745), ("legs", 33027)])
def test_crystal_upkeep(weapon_id, armour):
    equipment = {
        "weapon": bow(weapon_id),
        "cape": EquipmentDefinition(id=10499, name="Ava's accumulator", slot="cape"),
        "ammunition": EquipmentDefinition(id=892, name="Rune arrow", slot="ammunition"),
    }
    if armour:
        slot, item_id = armour
        equipment[slot] = EquipmentDefinition(id=item_id, name="Crystal armour", slot=slot)
    option = {"attack_type": "standard"}
    stats = {"dps": 5, "accuracy": 0.5, "attack_interval": 2.4}
    report = evaluate_running_cost(equipment, option, stats, {}, NOW)
    recipe = CostEvaluator({}, NOW).prepare(equipment, option)
    assert report == recipe.report(recipe.score(2.4, 5, 0.5), 0.5, interval=2.4)
    assert report["resources"] == []
    unknown = armour or weapon_id in {23983, 24123, 25865}
    assert report["status"] == ("unavailable" if unknown else "known")
    assert report["gp_per_hour"] == (None if unknown else 0)
    assert report["gp_per_damage"] == (None if unknown else 0)
    if unknown:
        assert report["reasons"]
        assert all("crystal" in s.lower() for s in report["reasons"])


@pytest.mark.parametrize("weapon_id,body", [(23983, False), (25867, False), (25867, True)])
def test_native_internal_shots(weapon_id, body):
    pytest.importorskip("tracker.gear.native._scoring")
    from tests.gear.test_native_effect_costs import assert_cost_projection, cost_scorer
    from tests.gear.test_native_stages import stage_search
    from tracker.gear.optimizer import RoleConfig

    with stage_search() as search:
        search.items = {
            weapon_id: bow(weapon_id),
            23975: EquipmentDefinition(id=23975, name="Crystal body", slot="body"),
        }
        search.eligible = search.items
        search.facts = dict.fromkeys(search.items, search.facts[2])
        role = RoleConfig(id="z", style="ranged", stance="rapid")
        search.request = search.request.model_copy(update={"roles": (role,)})
        search.running_at = NOW
        search.running_prices = {}
        equipment = {"weapon": weapon_id, **({"body": 23975} if body else {})}
        assert_cost_projection(search, cost_scorer(search), equipment)
