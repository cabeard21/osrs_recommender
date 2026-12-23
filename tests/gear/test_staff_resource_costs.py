"""Independent expectations for physical staff supply, savings and scale upkeep."""

import pytest

from tests.gear.test_running_costs import NOW, prices
from tracker.accounts.snapshot import AccountSnapshot, ObservedItemFact
from tracker.content.loader import Content
from tracker.domain.types import Container
from tracker.gear.compact_costs import CostEvaluator
from tracker.gear.facts import equipment_fact
from tracker.gear.models import EquipmentDefinition
from tracker.gear.running_costs import evaluate_running_cost, resource_item_ids
from tracker.gear.wilderness_data import CHARGED_RECIPES
from tracker.gear.wilderness_runes import wilderness_spell_runes


def staff(item_id):
    return EquipmentDefinition(id=item_id, name="Staff", slot="weapon", attack_speed=4)


@pytest.mark.parametrize(
    ("weapon", "spell", "carried", "expected"),
    [
        (11998, "fire_blast", {560: 1}, 70),
        (12000, "fire_blast", {560: 1}, 70),
        (30634, "fire_blast", {560: 1, 556: 4}, 98),
        (12795, "fire_blast", {560: 1, 556: 4}, 98),
        (12796, "water_blast", {560: 1, 556: 3}, 91),
        (21198, "earth_blast", {560: 1, 556: 3}, 91),
        (21200, "fire_blast", {560: 1, 556: 4}, 98),
        (21006, "ice_barrage", {560: 4, 565: 2}, (280 + 140) * 0.85),
        *(
            (i, "fire_blast", {560: 1, 556: 4, 554: 5}, 133 * 6 / 7)
            for i in (11791, 12902, 22296, 24144)
        ),
    ],
)
def test_expected_cost_and_guaranteed_wilderness_supply(weapon, spell, carried, expected):
    gear = {"weapon": staff(weapon)}
    option = {"attack_type": "magic", "spell": spell}
    records = prices(**{"560": 70, "565": 70, "556": 7, "554": 7})
    interval = 3.6 if weapon == 30634 else 3
    result = evaluate_running_cost(
        gear, option, {"attack_interval": interval, "dps": 3}, records, NOW
    )
    compact = CostEvaluator(records, NOW).prepare(gear, option).score(interval, 3)
    assert compact.gp_per_attack == pytest.approx(expected)
    assert result["gp_per_attack"] == pytest.approx(expected)
    assert result["gp_per_hour"] == pytest.approx(expected * 3600 / interval)
    assert result["gp_per_damage"] == pytest.approx(expected / interval / 3)
    assert wilderness_spell_runes({"magic": {"weapon": weapon}}, {"magic": option}, {}, 100) == {
        i: n * 100 for i, n in carried.items()
    }


@pytest.mark.parametrize(("duration", "scales"), [(1, 10), (60, 10), (61, 20), (120, 20)])
def test_toxic_scales_are_consumed_at_entry_and_each_minute(duration, scales):
    gear = {"weapon": staff(12904)}
    option = {"attack_type": "magic", "spell": "fire_blast"}
    records = prices(**{"560": 70, "556": 7, "554": 7, "12934": 100})
    result = evaluate_running_cost(
        gear,
        option,
        {"attack_interval": 3, "dps": 3},
        records,
        NOW,
        fight_duration_seconds=duration,
    )
    assert result["gp_per_attack"] == pytest.approx(133 * 6 / 7 + 100 * scales * 3 / duration)
    assert "scales" in result["charging_assumption"]
    assert (
        evaluate_running_cost(
            gear,
            option,
            {"attack_interval": 3, "dps": 3},
            {i: r for i, r in records.items() if i != 12934},
            NOW,
        )["status"]
        == "unavailable"
    )


def test_toxic_staff_preparation_and_wilderness_loss():
    seen = ObservedItemFact(12902, Container.BANK, 1, "test", NOW)
    snapshot = AccountSnapshot(1, "test", observed_items={(12902, Container.BANK): seen})
    fact = equipment_fact(snapshot, staff(12904), Content(), prices(**{"12902": 1000}), NOW)
    assert fact["ownership"]["status"] == "unknown"
    assert fact["planning_ownership"]["status"] == "owned"
    assert fact["preparation"]["source_item_id"] == 12902
    assert fact["preparation"]["charging_required"] is True
    assert fact["price"]["amount_gp"] == 1000
    assert {12902, 12934} <= resource_item_ids()
    assert CHARGED_RECIPES[12904] == (12902, 11000, ((12934, 1),))


@pytest.mark.parametrize("item_id", [4710, 4862, 4708, 4712, 4714, 12851, 12853])
def test_unpriced_degradation_cost_never_claims_free_use(item_id):
    result = evaluate_running_cost(
        {"weapon": staff(item_id)}, {"attack_type": "crush"}, {"attack_interval": 3}, {}, NOW
    )
    assert result["gp_per_attack"] is None
    assert "degradation" in result["reasons"][0]


def test_toxic_staff_respects_excluded_source():
    seen = ObservedItemFact(12902, Container.BANK, 1, "test", NOW)
    snapshot = AccountSnapshot(1, "test", observed_items={(12902, Container.BANK): seen})
    fact = equipment_fact(snapshot, staff(12904), Content(), {}, NOW, excluded_item_ids=(12902,))
    assert fact["planning_ownership"]["status"] != "owned"
    assert fact["preparation"]["source_item_id"] is None


@pytest.mark.parametrize(
    ("weapon", "supplier", "expected"),
    [
        (21006, "Staff", 0.85 * (70 + 21)),
        (11791, "Tome", 6 / 7 * (70 + 21)),
    ],
)
def test_tome_and_staff_never_double_count_free_runes(weapon, supplier, expected):
    from tracker.gear.models import TomeEffect

    tome = EquipmentDefinition(
        id=25574, name="Tome", slot="shield", tome_effect=TomeEffect(element="water", rune_id=555)
    )
    report = evaluate_running_cost(
        {"weapon": staff(weapon), "shield": tome},
        {"attack_type": "magic", "spell": "water_blast"},
        {"attack_interval": 3, "dps": 2},
        prices(**{"556": 7, "560": 70}),
        NOW,
    )
    water = next(row for row in report["resources"] if row["item_id"] == 555)
    assert water["consumed_quantity"] == 0
    assert water["supplied_by"] == supplier
    assert report["gp_per_attack"] == pytest.approx(expected)
    assert "saves" in report["charging_assumption"]


def test_combined_serpentine_and_toxic_upkeep_uses_spell_timing():
    report = evaluate_running_cost(
        {"weapon": staff(12904), "head": EquipmentDefinition(id=12931, name="Helm", slot="head")},
        {"attack_type": "magic", "spell": "fire_blast"},
        {"attack_interval": 3, "dps": 3},
        prices(**{"560": 70, "556": 7, "554": 7, "12934": 100}),
        NOW,
        fight_duration_seconds=60,
    )
    # Two 54-second helm batches and one 60-second staff batch per 20 casts.
    assert report["gp_per_attack"] == pytest.approx(133 * 6 / 7 + 30 * 100 / 20)
    assert "Serpentine helm" in report["charging_assumption"]
    assert "Toxic staff" in report["charging_assumption"]


def test_sync_includes_new_tradeable_staves_and_toxic_charging_inputs():
    from tracker.content.loader import load_content
    from tracker.sync.pipeline import _price_scope

    scope = _price_scope(load_content())
    assert {11998, 12000, 30634, 1393, 20736, 6914, 12902, 12934} <= scope


@pytest.mark.parametrize(
    "mode,source,quantity,expected",
    [
        ("owned", 12902, 1, None),
        ("owned", 12902, 2, 0),
        ("owned", 12904, 2, 0),
        ("usable", 12902, 1, 50),
        ("usable", 12902, 0, 100),
    ],
)
def test_joint_toxic_staff_allocation_matches_native_cost_table(mode, source, quantity, expected):
    from tracker.gear.compact_acquisition import AcquisitionFacts
    from tracker.gear.evaluation import purchases
    from tracker.gear.native.stage_context import UNKNOWN_COPY_COST, _pack_copy_adjustments
    from tracker.gear.optimizer import OptimizationRequest, RoleConfig
    from tracker.gear.revenant_acquisition import (
        copies_available,
        joint_sources,
        loadout_preparations,
    )

    ids = frozenset({12902, 12904})
    seen = ObservedItemFact(source, Container.BANK, quantity, "test", NOW)
    snapshot = AccountSnapshot(
        1, "test", observed_items={(source, Container.BANK): seen} if quantity else {}
    )
    request = OptimizationRequest(
        mode=mode,
        roles=tuple(RoleConfig(id=str(i), style="magic", locks={"weapon": i}) for i in sorted(ids)),
    )
    facts = {
        i: equipment_fact(snapshot, staff(i), Content(), prices(**{"12902": 50}), NOW) for i in ids
    }
    compact = AcquisitionFacts.from_facts(facts, request)
    plans = joint_sources(ids, facts, request)
    assert copies_available(plans, facts, request) == (expected is not None)
    offsets, bits, costs = _pack_copy_adjustments((0, 12902, 12904), compact.revenant_adjustments)
    assert costs[offsets[1] + (bits[1] | bits[2])] == (
        UNKNOWN_COPY_COST if expected is None else compact.ready_copy_adjustment(ids)
    )
    if expected is None:
        assert compact.ready_copy_adjustment(ids) is None
        return
    assert compact.totals(ids)[0] == expected
    rows = purchases(set(ids), facts, request)
    assert sum(row["cost_gp"] for row in rows) == expected
    assert sum(row.get("quantity", 1) for row in rows) == 2 - quantity
    preparations = loadout_preparations(ids, facts, request)
    assert preparations[12904]["charging_required"] == (source == 12902)
    assert preparations[12904]["source_item_id"] == (source if quantity == 2 else None)
