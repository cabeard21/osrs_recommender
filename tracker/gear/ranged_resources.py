"""Reviewed physical expendable ranged resources, separate from combat support.

Ava recovery: https://oldschool.runescape.wiki/w/Ava%27s_device
Hunter spear: https://oldschool.runescape.wiki/w/Hunter%27s_spear
Exact forms only: stackability also describes reusable ranged equipment.
"""

from tracker.gear.crystal import BOWS as CRYSTAL_BOWS
from tracker.gear.crystal import CORRUPTED
from tracker.gear.models import EquipmentDefinition
from tracker.gear.revenant import CHARGED_BOWS
from tracker.gear.vampyres import BLISTERWOOD_STAKE

HUNTER_SPEAR = 29305

# Internal arrows determine defence and bypass Ava's devices. Only finite
# weapons need a charge observation, and only revenant forms consume ether.
INTERNAL_BOWS = CHARGED_BOWS | CRYSTAL_BOWS
FINITE_BOWS = INTERNAL_BOWS - CORRUPTED

DART_IDS = frozenset(
    {
        *range(806, 818),
        3093,
        3094,
        *range(5628, 5642),
        11230,
        11231,
        11233,
        11234,
        25849,
        25851,
        25855,
        25857,
    }
)


THROWN_IDS = frozenset(
    {
        732,
        *range(806, 812),
        *range(863, 870),
        *range(800, 806),
        *range(825, 831),
        6522,
        3093,
        25849,
        20849,
        HUNTER_SPEAR,
        BLISTERWOOD_STAKE,
        22636,
        22634,
        11230,
        11233,
        22804,
        22806,
        22808,
        22810,
        22812,
        22814,
        22816,
    }
)


# Preserve historical dart budget exemptions, including poisoned variants.
CONSUMABLE_WEAPON_IDS = DART_IDS | THROWN_IDS


def ranged_damage_type(weapon: EquipmentDefinition | None) -> str:
    """Defence category also accounts for internally supplied standard arrows."""
    if weapon is not None and weapon.id in INTERNAL_BOWS:
        return "standard"
    if weapon is None or not weapon.ammo_for:
        return "light"
    return "heavy" if weapon.ammo_for[0].startswith("bolt:") else "standard"
