"""Manual PvP spells use their own timing and per-hit protection rules."""

from types import SimpleNamespace

import pytest

from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.prayers import PrayerEffects
from tracker.gear.pvp_combat import evaluate
from tracker.gear.pvp_pools import _beam
from tracker.gear.pvp_targets import ResolvedTarget


@pytest.fixture(scope="module")
def items():
    return load_catalog(load_content()).items


def manual(items, ids, spell="fire_blast", protection="none"):
    gear = {items[i].slot: items[i] for i in ids}
    target = ResolvedTarget("Player", 1, {"magic": 5000}, protection, 99)
    return evaluate("magic", gear, {"magic": 99}, PrayerEffects(), (target,), spell, "", 0)[0]


@pytest.mark.parametrize("weapon,bonus", [(11998, 12), (12000, 14), (30634, 12)])
def test_smoke_manual_standard_only(items, weapon, bonus):
    attack = manual(items, [weapon])
    roll = 108 * (64 + bonus)
    assert attack.outcomes[0].accuracy == pytest.approx(1 - 2501 / (roll * 11 // 10 + 1))
    assert len(attack.outcomes[0].damage) - 1 == (23 if weapon == 30634 else 17)
    ancient = manual(items, [weapon], "ice_barrage")
    assert len(ancient.outcomes[0].damage) - 1 == 30
    assert ancient.outcomes[0].accuracy == pytest.approx(1 - 2501 / (roll + 1))


@pytest.mark.parametrize("protection", ["none", "magic"])
def test_twinflame_correlated_hit(items, protection):
    attack = manual(items, [30634], protection=protection)
    assert attack.ticks == 6
    result = attack.outcomes[0]
    expected = [1 - result.accuracy] + [0.0] * (13 if protection == "magic" else 23)
    for roll in range(18):
        hits = (max(roll, 1), roll * 2 // 5)
        total = sum(h * 3 // 5 for h in hits) if protection == "magic" else sum(hits)
        expected[total] += result.accuracy / 18
    assert result.damage == pytest.approx(expected)
    assert len(manual(items, [30634], "fire_surge").outcomes[0].damage) - 1 == 26
    assert manual(items, [24423]).ticks == 5


def test_ahrim_proc_only_with_full_set(items):
    gear = [4708, 4710, 4712, 4714, 12851]
    result = manual(items, gear, "ice_barrage").outcomes[0]
    high = int(30 * (100 + sum(items[i].bonuses.magic_damage for i in gear)) // 100)
    assert len(result.damage) - 1 == high * 13 // 10
    assert result.damage[-1] == pytest.approx(result.accuracy / (high + 1) / 4)
    assert len(manual(items, gear[:-1], "ice_barrage").outcomes[0].damage) <= high + 1


def test_magic_beam_retains_conditional_candidates(items):
    ids = [4708, 4710, 4712, 4714, 12851, 11998, 12000, 30634]
    slots = {"weapon": [items[1381].model_copy(update={"id": i}) for i in range(1, 50)]}
    for i in ids:
        slots.setdefault(items[i].slot, []).append(items[i])
    beam = _beam(
        "magic",
        SimpleNamespace(spell="fire_blast", optimization_mode="fast", budget_gp=0),
        slots,
        {},
        lambda *_: True,
        lambda _: 0,
        dict.fromkeys(ids, 0),
        lambda _: (1,),
        None,
    )
    assert {11998, 12000, 30634} <= {row.get("weapon") for row in beam}
    assert any(set(ids[:5]) <= set(row.values()) for row in beam)
