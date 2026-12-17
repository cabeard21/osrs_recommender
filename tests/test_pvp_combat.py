from itertools import product
from types import SimpleNamespace

import pytest

from tracker.gear.models import EquipmentBonuses, EquipmentDefinition
from tracker.gear.prayers import NO_PRAYERS
from tracker.gear.pvp_combat import SPECIALS, evaluate

LEVELS = dict.fromkeys(("ranged", "attack", "strength", "magic"), 99)
TARGETS = tuple(
    SimpleNamespace(
        rolls=dict.fromkeys(("ranged", "slash", "magic", "crush", "stab"), 0), protection=p
    )
    for p in ("none", "magic", "melee")
)


def run(role, item, style, stance="aggressive", energy=100, spell="ice_barrage"):
    gear = {
        "weapon": EquipmentDefinition(
            id=item,
            name="weapon",
            slot="weapon",
            attack_profiles=((style, stance),),
            bonuses=EquipmentBonuses(melee_strength=64, ranged_strength=64),
        )
    }
    return evaluate(role, gear, LEVELS, NO_PRAYERS, TARGETS, spell, "ice_barrage", energy)


@pytest.mark.parametrize(
    "item,style,high,low,hits",
    [
        (11802, "slash", 30, 0, 1),
        (1215, "stab", 25, 0, 2),
        (4153, "crush", 22, 0, 1),
        (27690, "slash", 33, 11, 1),
        (861, "ranged", 11, 0, 2),
    ],
)
def test_spec_distribution(item, style, high, low, hits):
    assert not run("spec", item, style, energy=SPECIALS[item][1] - 1)
    attack = run("spec", item, style)[0]
    for target, out in zip(TARGETS, attack.outcomes, strict=True):
        hit_type = "magic" if item == 27690 else "ranged" if item == 861 else "melee"
        outcomes = [(0, 1 - out.accuracy)] + [
            (max(1, n), out.accuracy / (high - low + 1)) for n in range(low, high + 1)
        ]
        expected = [0.0] * (high * hits + 1)
        for (a, p), (b, q) in product(outcomes, outcomes if hits == 2 else [(0, 1)]):
            damage = (a * 3 // 5 + b * 3 // 5) if target.protection == hit_type else a + b
            expected[damage] += p * q
        assert sum(out.damage) == pytest.approx(1)
        assert out.damage == pytest.approx(expected[: len(out.damage)])
        assert not any(expected[len(out.damage) :])


def test_manual_freeze():
    action = run("magic", 4587, "slash")[0]
    regular, protected, _ = action.outcomes
    assert action.ticks == 5
    assert regular.freeze == regular.accuracy == protected.freeze
    assert len(regular.damage) == 31
    assert len(protected.damage) == 19
    assert not run("magic", 4587, "slash", spell="unknown")


def test_speeds():
    assert run("ranged", 861, "ranged", "rapid")[0].ticks == 3
    assert run("melee", 4587, "slash")[0].ticks == 4


def test_virtus_ice_accuracy_and_damage():
    gear = {
        "weapon": EquipmentDefinition(id=28262, name="sceptre", slot="weapon"),
        "head": EquipmentDefinition(
            id=26241, name="mask", slot="head", bonuses=EquipmentBonuses(magic_damage=2)
        ),
    }
    result = evaluate("magic", gear, LEVELS, NO_PRAYERS, TARGETS, "ice_barrage", "ice_rush", 100)[0]
    assert len(result.outcomes[0].damage) == 32
    assert result.outcomes[0].accuracy == pytest.approx(1 - 1 / (108 * 64 * 11 // 10 + 1))
    assert result.outcomes[0].freeze == result.outcomes[0].accuracy


@pytest.mark.parametrize("element,high", [("fire", 36), ("water", 28), ("earth", 26)])
def test_tome(element, high):
    from tracker.gear.models import TomeEffect

    gear = {
        "shield": EquipmentDefinition(
            id=1, name="Tome", slot="shield", tome_effect=TomeEffect(element=element, rune_id=1)
        )
    }
    out = evaluate("magic", gear, LEVELS, NO_PRAYERS, TARGETS, element + "_surge", "", 100)[
        0
    ].outcomes[0]
    assert len(out.damage) == high + 1 and not out.freeze


def test_slayer_dart_unboosted_and_iban_gates():
    assert not run("magic", 4587, "slash", spell="iban_blast")
    assert len(run("magic", 1409, "slash", spell="iban_blast")[0].outcomes[0].damage) == 26
    assert len(run("magic", 4170, "slash", spell="magic_dart")[0].outcomes[0].damage) == 20


def test_invalid_spells_and_unsupported_profiles():
    assert not run("magic", 4587, "slash", spell="powered")
    assert not run("spec", 4587, "slash")
    assert not evaluate("melee", {}, LEVELS, NO_PRAYERS, TARGETS, "", "", 100)


@pytest.mark.parametrize(
    "item,style,roll,defence",
    [
        (11802, "crush", 2 * 107 * 64, 12000),
        (1215, "stab", 107 * 64 * 115 // 100, 12000),
        (4153, "crush", 107 * 64, 25000),
        (27690, "slash", 0, 0),
        (861, "ranged", 107 * 64 * 10 // 7, 24000),
    ],
)
def test_accuracy_vs_nonzero_opponent(item, style, roll, defence):
    from tracker.gear.pvp_targets import ResolvedTarget

    player = ResolvedTarget(
        "target", 1.0, {"crush": 25000, "slash": 12000, "stab": 22000, "ranged": 24000}, "none", 99
    )
    weapon = EquipmentDefinition(
        id=item, name="Weapon", slot="weapon", attack_profiles=((style, "aggressive"),)
    )
    outcome = evaluate("spec", {"weapon": weapon}, LEVELS, NO_PRAYERS, (player,), "", "", 100)[
        0
    ].outcomes[0]
    expected = (
        1
        if item == 27690
        else 1 - (defence + 2) / (2 * (roll + 1))
        if roll > defence
        else roll / (2 * (defence + 1))
    )
    assert outcome.accuracy == pytest.approx(expected)


def test_powered_and_ammo_gate():
    weapon = EquipmentDefinition(
        id=11907, name="Trident", slot="weapon", powered_attack_model="seas"
    )
    attack = evaluate("magic", {"weapon": weapon}, LEVELS, NO_PRAYERS, TARGETS, "powered", "", 100)[
        0
    ]
    assert attack.ticks == 4
    assert len(attack.outcomes[0].damage) == 29
    bow = EquipmentDefinition(
        id=861,
        name="bow",
        slot="weapon",
        ammo_for=("arrows",),
        attack_profiles=(("ranged", "rapid"),),
    )
    assert not evaluate("spec", {"weapon": bow}, LEVELS, NO_PRAYERS, TARGETS, "", "", 100)


@pytest.mark.parametrize("weapon", [732, 29305])
def test_nonstandard_ranged_profiles_are_not_ordinary(weapon):
    assert not run("ranged", weapon, "ranged", "rapid")
