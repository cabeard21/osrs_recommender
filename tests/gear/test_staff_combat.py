"""Ordinary staff interactions, using explicit per-roll distributions as the oracle."""

import pytest

from tracker.gear.combat import evaluate_loadout, evaluate_prepared_score, numeric_attack_interval
from tracker.gear.models import CombatTarget, EquipmentBonuses, EquipmentDefinition, TomeEffect
from tracker.gear.optimizer import RoleConfig
from tracker.gear.prepared_combat import freeze_levels, prepared_combat
from tracker.gear.scoring import prepare_equipment
from tracker.gear.status_damage import expected_damage

LEVELS = {"attack": 99, "strength": 99, "defence": 99, "magic": 99}


def item(item_id, slot="weapon", **kwargs):
    return EquipmentDefinition(id=item_id, name=str(item_id), slot=slot, **kwargs)


def cast(gear, spell, target=None, fire_tome_pages="burnt", **kwargs):
    role = RoleConfig(id="cast", style="magic", spell=spell, target=target, **kwargs).model_copy(
        update={"fire_tome_pages": fire_tome_pages}
    )
    result = evaluate_loadout(gear, role, LEVELS)
    with prepared_combat():
        levels = freeze_levels(LEVELS)
        assert evaluate_loadout(gear, role, levels) == result
        score = evaluate_prepared_score(prepare_equipment(gear), role, levels)
        assert score.dps == result.dps
        assert score.supported == result.supported
        if result.supported:
            assert numeric_attack_interval(gear[0], role) == result.attack_interval
    return result


@pytest.mark.parametrize("staff", [11998, 12000, 30634])
def test_standard_buffs_add_to_salve_and_do_not_inflate_weakness(staff):
    gear = [
        item(staff, bonuses=EquipmentBonuses(magic=12, magic_damage=5)),
        item(12018, "neck", salve_bonus=4),
        item(11865, "head", slayer_bonus="all"),
    ]
    target = CombatTarget(traits=("undead",), weakness_element="fire", weakness_percent=50)
    result = cast(gear, "fire_surge", target, on_slayer_task=True)
    base_roll = 110 * (64 + 12)
    assert result.attack_roll == base_roll * 130 // 100 + base_roll // 2
    assert result.max_hit == 24 * 135 // 100 + 12
    assert result.staff_effect.accuracy_percent == result.staff_effect.damage_percent == 10
    assert result.staff_effect.secondary_hit_percent == 0
    assert result.bonuses.magic_damage == 5


@pytest.mark.parametrize("staff,ticks", [(1387, 5), (24423, 4), (30634, 6)])
def test_autocast_ticks_do_not_modify_melee(staff, ticks):
    weapon = item(staff, attack_speed=5, attack_styles=("crush",))
    result = cast([weapon], "water_strike")
    assert result.attack_interval == ticks * 0.6
    if staff != 1387:
        assert result.staff_effect.cast_ticks == ticks
    melee = evaluate_loadout([weapon], "crush", LEVELS)
    assert melee.attack_interval == 3
    assert melee.staff_effect is None


@pytest.mark.parametrize("spell,base", [("wind_bolt", 12), ("fire_blast", 16), ("earth_wave", 20)])
def test_twinflame_uses_the_first_hit_instead_of_an_independent_roll(spell, base):
    result = cast([item(30634)], spell)
    maximum = base * 110 // 100
    rolls = [max(1, n) for n in range(maximum + 1)]
    expected = sum(n + n * 2 // 5 for n in rolls) / len(rolls)
    assert result.staff_effect.secondary_hit_percent == 40
    assert result.dps == pytest.approx(result.accuracy * expected / 3.6)
    assert [h.max_hit for h in result.hitsplats] == [maximum, maximum * 2 // 5]


def test_twinflame_tome_minimum_and_target_limit_apply_per_hit():
    gear = [item(30634), item(20714, "shield", tome_effect=TomeEffect(element="fire", rune_id=554))]
    target = CombatTarget(damage_cap=24)
    result = cast(gear, "fire_wave", target, fire_tome_pages="searing")
    assert result.supported
    assert result.max_hit == 24 + 9
    expected = sum(n + n * 2 // 5 for n in range(2, 25)) / 23
    assert result.dps == pytest.approx(result.accuracy * expected / 3.6)


def test_twinflame_rejects_substitution_only_when_actual_cast_is_unlocked():
    target = CombatTarget(weakness_element="fire", weakness_percent=50)
    gear = [item(30634)]
    assert not cast(gear, "water_wave", target).supported
    assert cast(gear, "fire_wave", target).supported
    lower = evaluate_loadout(gear, "magic", {"magic": 70}, target, spell="water_wave")
    assert lower.supported and not lower.elemental_weakness.applied


def test_twinflame_halves_the_two_hits_independently_on_tier_two_vampyres():
    gear = [item(30634), item(21140, "ring")]
    target = CombatTarget(traits=("vampyre2",))
    result = cast(gear, "fire_wave", target)
    expected = sum(n // 2 + (n * 2 // 5) // 2 for n in range(23)) / 23
    assert result.max_hit == 11 + 4
    assert result.dps == pytest.approx(result.accuracy * expected / 3.6)


def test_ahrim_proc_rounds_after_mark_of_darkness_per_roll():
    gear = [
        item(4710, spell_compatibility=("dark_demonbane",)),
        item(4708, "head"),
        item(4712, "body"),
        item(4714, "legs"),
        item(12851, "neck"),
    ]
    target = CombatTarget(traits=("demon",))
    result = cast(gear, "dark_demonbane", target, mark_of_darkness=True)
    marked = [n + n // 4 for n in range(31)]
    expected = sum(3 * max(1, n) + max(1, n * 13 // 10) for n in marked) / (31 * 4)
    assert result.dps == pytest.approx(result.accuracy * expected / 3)
    assert result.max_hit == 37 * 13 // 10


@pytest.mark.parametrize("ids", [(4710, 4708, 4712, 4714, 12851), (4863, 4857, 4869, 4876, 12853)])
def test_ahrim_requires_complete_set_and_applies_proc_on_rolled_damage(ids):
    gear = [
        item(i, slot, spell_compatibility=("ice_barrage", "fire_wave"))
        for i, slot in zip(ids, ("weapon", "head", "body", "legs", "neck"), strict=True)
    ]
    assert not cast(gear[:-1], "ice_barrage").supported
    assert cast(gear[:-1], "fire_wave").staff_effect is None
    result = cast(gear, "ice_barrage")
    expected = sum(3 * max(1, n) + max(1, n * 13 // 10) for n in range(31)) / (31 * 4)
    assert result.dps == pytest.approx(result.accuracy * expected / 3)
    assert result.max_hit == 39
    assert result.staff_effect.proc_chance == 0.25
    assert result.staff_effect.proc_damage_percent == 30
    assert not cast(gear, "ice_barrage", CombatTarget(damage_cap=38)).supported


@pytest.mark.parametrize("style", ["magic", "crush"])
@pytest.mark.parametrize("serpentine", [False, True])
def test_charged_toxic_venom(style, serpentine):
    gear = [item(12904, attack_speed=5, attack_styles=("crush",))]
    if serpentine:
        gear.append(item(12931, "head"))
    result = evaluate_loadout(gear, style, LEVELS, CombatTarget(venom_susceptibility="susceptible"))
    assert result.status_damage.application_chance == (1.0 if serpentine else 0.25)
    assert result.status_damage.kind == "venom"
    assert result.dps > result.direct_dps


@pytest.mark.parametrize(
    "staff,spell,severity",
    [
        (4675, "smoke_rush", 10),
        (4675, "smoke_barrage", 20),
        (27624, "smoke_burst", 11),
        (28476, "smoke_blitz", 22),
    ],
)
def test_smoke_spell_poison_even_when_target_is_venom_susceptible(staff, spell, severity):
    target = CombatTarget(poison_susceptibility="susceptible", venom_susceptibility="susceptible")
    gear = [item(staff, spell_compatibility=(spell,))]
    result = cast(gear, spell, target)
    assert result.status_damage.kind == "poison"
    assert result.status_damage.application_chance == 0.125
    assert result.status_damage.expected_damage == expected_damage(
        result.accuracy / 8, 5, 60, "poison", severity
    )
    assert cast(gear, spell).status_damage.kind == "unknown"
    assert cast(gear, spell, CombatTarget(poison_susceptibility="immune")).status_damage is None


def test_ice_sceptre_does_not_assume_persistent_freeze_eligibility():
    weapon = item(28262, spell_compatibility=("ice_barrage",))
    report = cast([weapon], "ice_barrage")
    assert any("freeze eligibility" in note for note in report.limitations)
    assert report.attack_roll == 110 * 64
