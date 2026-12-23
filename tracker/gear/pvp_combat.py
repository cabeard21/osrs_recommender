"""Player actions. Eligibility and unlocks are checked before numeric scoring.

Rules: https://oldschool.runescape.wiki/w/Special_attack and each linked weapon
page, /w/Protection_prayers, /w/Magic_damage, /w/Ice_ancient_sceptre.
Snapshot uses the wiki's estimated 10/7 accuracy multiplier. Direct hits only.
"""

from __future__ import annotations

from collections.abc import Mapping
from functools import lru_cache
from types import MappingProxyType
from typing import TYPE_CHECKING, NamedTuple

from tracker.gear.combat import ANCIENT_SPELLS, ELEMENTAL_SPELLS, IBAN_STAVES, accuracy_probability
from tracker.gear.elemental_amulets import applied_spell_bonus
from tracker.gear.models import EquipmentBonuses, EquipmentDefinition
from tracker.gear.powered import base_hit
from tracker.gear.prayers import PrayerEffects
from tracker.gear.ranged_resources import HUNTER_SPEAR
from tracker.gear.scoring import prepare_equipment
from tracker.gear.slayer import MAGIC_DART_STAVES, dart_base
from tracker.gear.staff_combat import ahrim_set, twinflame_double
from tracker.gear.staff_reviews import ICE_SCEPTRES, SMOKE_STAVES, TWINFLAME

if TYPE_CHECKING:
    from tracker.gear.pvp_targets import ResolvedTarget

AGS = (11802, 20368)
DAGGERS = (1215, 1231, 5680, 5698)
BOWS = (861, 12788)
SPECIALS = MappingProxyType(
    {
        **dict.fromkeys(AGS, ("slash", 50)),
        **dict.fromkeys(DAGGERS, ("slash", 25)),
        27690: ("slash", 50),
        4153: ("crush", 60),
        12848: ("crush", 60),
        24225: ("crush", 50),
        24227: ("crush", 50),
        861: ("ranged", 55),
        12788: ("ranged", 50),
    }
)
Gear = Mapping[str, EquipmentDefinition]
Levels = Mapping[str, int]


class Outcome(NamedTuple):
    accuracy: float
    freeze: float
    damage: tuple[float, ...]


class Attack(NamedTuple):
    name: str
    stance: str
    ticks: int
    energy: int
    outcomes: tuple[Outcome, ...]


def bonuses(equipment: Gear) -> EquipmentBonuses:
    return prepare_equipment(equipment).bonuses


@lru_cache(maxsize=16384)
def _damage(chance: float, low: int, high: int, protected: bool, double: bool) -> tuple[float, ...]:
    """Apply mitigation per hitsplat before summing independent hits."""

    def mitigate(raw: int) -> int:
        hit = max(1, raw)
        return hit * 3 // 5 if protected else hit

    single = [0.0] * (mitigate(high) + 1)
    single[0] = 1 - chance
    mass = chance / (high - low + 1)
    for raw in range(low, high + 1):
        single[mitigate(raw)] += mass
    if not double:
        return tuple(single)
    total = [0.0] * (2 * len(single) - 1)
    for i, a in enumerate(single):
        for j, b in enumerate(single):
            total[i + j] += a * b
    return tuple(total)


def _physical(
    levels: Levels, b: EquipmentBonuses, p: PrayerEffects, style: str, stance: str
) -> tuple[int, int]:
    ranged = style == "ranged"
    accuracy = (
        levels["ranged" if ranged else "attack"]
        * (p.ranged_accuracy if ranged else p.attack)
        // 100
    )
    strength = (
        levels["ranged" if ranged else "strength"]
        * (p.ranged_strength if ranged else p.strength)
        // 100
    )
    accuracy += 8 + (3 if stance == "accurate" else int(stance == "controlled"))
    strength += 8 + (
        3 if stance == ("accurate" if ranged else "aggressive") else int(stance == "controlled")
    )
    power = b.ranged_strength if ranged else b.melee_strength
    return accuracy * (getattr(b, style) + 64), (320 + strength * (power + 64)) // 640


def _weapon_action(
    weapon: EquipmentDefinition,
    ammo: EquipmentDefinition | None,
    levels: Levels,
    b: EquipmentBonuses,
    p: PrayerEffects,
    style: str,
    stance: str,
    targets: tuple[ResolvedTarget, ...],
    special: bool,
) -> Attack:
    roll, high = _physical(levels, b, p, style, stance)
    low = 0
    spec = weapon.id if special else 0
    if spec in AGS:
        roll *= 2
        high = high * 11 // 10 * 5 // 4
    elif spec in DAGGERS:
        roll, high = roll * 115 // 100, high * 115 // 100
    elif spec in BOWS:
        roll = roll * 10 // 7
        strength = ammo.bonuses.ranged_strength if ammo else 0
        high = (320 + (levels["ranged"] + 10) * (strength + 64)) // 640
    elif spec == 27690:
        low, high = high // 2, high * 3 // 2
    defence, cost = SPECIALS[spec] if special else (style, 0)
    damage_style = "magic" if spec == 27690 else "ranged" if style == "ranged" else "melee"
    double = spec in DAGGERS or spec in BOWS

    def outcome(target: ResolvedTarget) -> Outcome:
        chance = 1.0 if spec == 27690 else accuracy_probability(roll, target.rolls[defence])
        return Outcome(
            chance,
            0.0,
            _damage(chance, low, max(0, high), target.protection == damage_style, double),
        )

    ticks = weapon.attack_speed + int(weapon.id in (12926, 28688)) - int(stance == "rapid")
    name = f"{weapon.name} special ({style})" if special else style
    return Attack(name, stance, max(1, ticks), cost, tuple(map(outcome, targets)))


@lru_cache(maxsize=4096)
def _staff_damage(
    chance: float, high: int, protected: bool, twin: bool, ahrim: bool
) -> tuple[float, ...]:
    """One accuracy roll, with protection applied separately to correlated splats."""
    if not (twin or ahrim):
        return _damage(chance, 0, high, protected, False)

    def mitigate(value: int) -> int:
        return value * 3 // 5 if protected else value

    def damage(raw: int) -> int:
        hit = max(1, raw)
        return mitigate(hit) + (mitigate(hit * 2 // 5) if twin else 0)

    distribution = [0.0] * (1 + damage(high * 13 // 10 if ahrim else high))
    distribution[0] = 1 - chance
    mass = chance / (high + 1)
    for raw in range(high + 1):
        distribution[damage(raw)] += mass * (0.75 if ahrim else 1)
        if ahrim:
            distribution[damage(raw * 13 // 10)] += mass * 0.25
    return tuple(distribution)


def _magic(
    gear: Gear,
    level: int,
    p: PrayerEffects,
    targets: tuple[ResolvedTarget, ...],
    spell: str,
    freeze: str,
) -> tuple[Attack, ...]:
    weapon = gear.get("weapon")
    shield = gear.get("shield")
    b = bonuses(gear)
    manual = (level * p.magic_accuracy // 100 + 9) * (b.magic + 64)
    ice = manual * 11 // 10 if weapon and weapon.id in ICE_SCEPTRES else manual
    roll = manual
    # Harmonised's speedup applies only to autocasting. Twinflame is always six ticks.
    ticks = 6 if weapon and weapon.id == TWINFLAME else 5
    extra_damage = 0
    if spell == "powered":
        if (
            not weapon
            or not weapon.powered_attack_model
            or weapon.powered_attack_model in ("shadow", "bone")
        ):
            return ()
        base = base_hit(weapon.powered_attack_model, level)
        ticks = weapon.attack_speed
        roll += 2 * (b.magic + 64)
    elif spell == "iban_blast" and level >= 50 and weapon and weapon.id in IBAN_STAVES:
        base = 25
    elif spell == "magic_dart" and level >= 50 and weapon and weapon.id in MAGIC_DART_STAVES:
        base = dart_base(level, False, False)
    elif spell in ANCIENT_SPELLS and ANCIENT_SPELLS[spell][0] <= level:
        base = ANCIENT_SPELLS[spell][1]
        extra_damage = 3 * sum(i.id in (26241, 26243, 26245) for i in gear.values())
        if spell.startswith("ice_"):
            roll = ice
    elif spell in ELEMENTAL_SPELLS and ELEMENTAL_SPELLS[spell][0] <= level:
        tier = spell.split("_")[1]
        base = max(
            d
            for name, (req, d) in ELEMENTAL_SPELLS.items()
            if name.endswith("_" + tier) and req <= level
        )
        base += applied_spell_bonus(gear.get("neck"), spell)
        if weapon and weapon.id in SMOKE_STAVES:
            roll = roll * 11 // 10
            extra_damage = 10
    else:
        return ()
    high = int(base * (100 + b.magic_damage + p.magic_damage + extra_damage) // 100)
    if shield and (effect := shield.tome_effect) and spell.startswith(effect.element + "_"):
        high = high * {"fire": 150, "water": 120, "earth": 110}[effect.element] // 100
        if effect.element == "water":
            roll = roll * 120 // 100
    eligible = (
        freeze.startswith("ice_")
        and freeze in ANCIENT_SPELLS
        and ANCIENT_SPELLS[freeze][0] <= level
        and (spell in ANCIENT_SPELLS or spell == "powered")
    )

    twin = weapon is not None and weapon.id == TWINFLAME and twinflame_double(spell)
    ahrim = ahrim_set(item.id for item in gear.values())

    def outcome(target: ResolvedTarget) -> Outcome:
        chance = accuracy_probability(roll, target.rolls["magic"])
        frozen = accuracy_probability(ice, target.rolls["magic"]) if eligible else 0.0
        return Outcome(
            chance, frozen, _staff_damage(chance, high, target.protection == "magic", twin, ahrim)
        )

    return (
        Attack(
            spell,
            "accurate" if spell == "powered" else "manual",
            ticks,
            0,
            tuple(map(outcome, targets)),
        ),
    )


def evaluate(
    role: str,
    equipment: Gear,
    levels: Levels,
    prayers: PrayerEffects,
    targets: tuple[ResolvedTarget, ...],
    spell: str,
    freeze_spell: str,
    energy: int,
) -> tuple[Attack, ...]:
    if role == "magic":
        return _magic(equipment, levels["magic"], prayers, targets, spell, freeze_spell)
    weapon = equipment.get("weapon")
    ammo = equipment.get("ammunition")
    special = role == "spec"
    if not weapon or weapon.attack_pattern != "single":
        return ()
    if special and (weapon.id not in SPECIALS or SPECIALS[weapon.id][1] > energy):
        return ()
    ranged = role == "ranged" or (special and weapon.id in BOWS)
    if ranged and weapon.id in (732, HUNTER_SPEAR):
        # Holy water and hunter's spears do not use ordinary ranged damage.
        return ()
    if (
        ranged
        and weapon.ammo_for
        and (not ammo or ammo.ammo_type not in weapon.ammo_for or ammo.bolt_effect)
    ):
        return ()
    prepared = prepare_equipment(equipment)
    b = prepared.ranged_bonuses if ranged else prepared.bonuses
    styles = ("ranged",) if ranged else ("stab", "slash", "crush")
    return tuple(
        _weapon_action(weapon, ammo, levels, b, prayers, style, stance, targets, special)
        for style, stance in weapon.attack_profiles
        if style in styles
    )
