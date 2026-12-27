"""Crystal bow modifiers. Oracle order follows OSRS Wiki PlayerVsNPCCalc."""

import pytest

from tests.gear.test_native_scoring import context
from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import evaluate_loadout, evaluate_prepared_score
from tracker.gear.prepared_combat import prepared_combat
from tracker.gear.ranged_numerics import ranged_experiment
from tracker.gear.scoring import prepare_equipment


@pytest.fixture(scope="module")
def items():
    return load_catalog(load_content()).items


def compare(items, ids, stance, task=False, undead=False):
    search = context("ranged", stance)
    search.levels = {**search.levels, "ranged": 99}
    original = search.request.roles[0]
    target = original.target.model_copy(
        update={"traits": ("undead",) if undead else (), "ranged_light": 80, "ranged_standard": 20}
    )
    role = original.model_copy(update={"on_slayer_task": task, "target": target})
    gear = [items[i] for i in ids]
    report = evaluate_loadout(gear, role, search.levels)
    assert report.supported, report.limitations
    with prepared_combat(), ranged_experiment(8):
        prepared = evaluate_prepared_score(prepare_equipment(gear), role, search.levels)
        assert (prepared.dps, prepared.accuracy) == (report.dps, report.accuracy)
    return report


@pytest.mark.parametrize("bow", [23983, 25865, 25867])
@pytest.mark.parametrize("stance", ["accurate", "rapid", "longrange"])
@pytest.mark.parametrize("mask", range(8))
def test_crystal_bonus(items, bow, stance, mask):
    pieces = [i for bit, i in enumerate((23971, 23979, 23975)) if mask & (1 << bit)]
    report = compare(items, [bow, *pieces], stance)
    points = sum(k for k in (1, 2, 3) if mask & (1 << (k - 1)))
    level = 110 if stance == "accurate" else 107
    roll = level * (64 + sum(items[i].bonuses.ranged for i in [bow, *pieces]))
    base = (320 + level * (64 + items[bow].bonuses.ranged_strength)) // 640
    assert report.attack_roll == roll * (20 + points) // 20
    assert report.max_hit == base * (40 + points) // 40
    assert report.defence_roll == (125 + 9) * (20 + 64)
    bonus = report.crystal_armour_bonus
    if points:
        assert (bonus.accuracy_percent, bonus.damage_percent) == (points * 5, points * 2.5)
    else:
        assert bonus is None


def test_crystal_rounds_before_slayer_and_salve(items):
    gear = [25865, 23975, 23979, 11865]
    assert compare(items, gear, "accurate", task=True).max_hit == 36
    salve = compare(items, [*gear, 12018], "accurate", task=True, undead=True)
    assert salve.max_hit == 32 * 6 // 5


def test_crystal_armour_does_not_buff_other_bows(items):
    report = compare(items, [861, 892, 23971, 23979, 23975], "rapid")
    assert report.crystal_armour_bonus is None


@pytest.mark.parametrize("ammo", [892, 9144])
def test_crystal_ignores_external_ammunition(items, ammo):
    gear = [23983, 23971, 23975, 23979]
    bare = compare(items, gear, "rapid")
    loaded = compare(items, [*gear, ammo], "rapid")
    assert (loaded.attack_roll, loaded.max_hit, loaded.dps) == (
        bare.attack_roll,
        bare.max_hit,
        bare.dps,
    )
