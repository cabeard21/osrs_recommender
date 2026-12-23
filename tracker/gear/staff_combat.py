"""Conditional autocast effects and exact landed-hit distributions.

OSRS Wiki Twinflame staff, Harmonised Nightmare staff, Amulet of the damned.
See also weirdgloop/osrs-dps-calc, Equipment.calculateAttackSpeed and
PlayerVsNPCCalc for transform order and the shared smoke staff bonus.
"""

from collections.abc import Iterable, Mapping
from functools import lru_cache
from types import MappingProxyType
from typing import NamedTuple

from tracker.content.schema import ItemSlot
from tracker.gear.staff_reviews import (
    AHRIM_HOODS,
    AHRIM_SKIRTS,
    AHRIM_STAVES,
    AHRIM_TOPS,
    DAMNED_AMULETS,
    HARMONISED,
    SMOKE_STAVES,
    TWINFLAME,
)
from tracker.gear.vampyre_combat import VampyreRule

__all__ = [
    "AHRIM_SLOTS",
    "AHRIM_STAVES",
    "HARMONISED",
    "SMOKE_STAVES",
    "TWINFLAME",
    "ahrim_set",
    "cast_ticks",
    "hits",
    "twinflame_double",
]

AHRIM_SLOTS: Mapping[ItemSlot, frozenset[int]] = MappingProxyType(
    {
        "weapon": AHRIM_STAVES,
        "head": AHRIM_HOODS,
        "body": AHRIM_TOPS,
        "legs": AHRIM_SKIRTS,
        "neck": DAMNED_AMULETS,
    }
)


def ahrim_set(item_ids: Iterable[int]) -> bool:
    equipped = frozenset(item_ids)
    return all(not forms.isdisjoint(equipped) for forms in AHRIM_SLOTS.values())


def cast_ticks(item_id: int | None) -> int:
    """Autocast only. Melee and powered attacks retain their own weapon timing."""
    return 6 if item_id == TWINFLAME else 4 if item_id == HARMONISED else 5


def twinflame_double(spell: str) -> bool:
    return spell.startswith(("wind_", "water_", "earth_", "fire_")) and spell.endswith(
        ("_bolt", "_blast", "_wave")
    )


class StaffHits(NamedTuple):
    mean: float
    maxima: tuple[int, ...]
    positive_chance: float


@lru_cache(maxsize=2048)
def hits(
    maximum: int,
    minimum: int,
    ahrim: bool,
    vampyre: VampyreRule | None,
    mark: int = 0,
    vulnerability: int = 100,
) -> StaffHits:
    """Ahrim modifies the rolled hit. Twinflame derives a second hit from it.

    The original and follow-up share one accuracy check. Apply the NPC limit
    separately to each hit. The two effects require distinct weapons.
    """
    total = positive = first = second = 0
    weights = ((3, 10), (1, 13)) if ahrim else ((1, 10),)
    for roll in range(minimum, maximum + 1):
        marked = roll + (roll * mark // 100) * vulnerability // 100
        for weight, multiplier in weights:
            rolled = marked * multiplier // 10
            first = max(1, vampyre.scale(rolled) if vampyre else rolled)
            second = 0 if ahrim else first * 2 // 5
            if vampyre:
                first, second = vampyre.limit(first), vampyre.limit(second)
            total += weight * (first + second)
            if first:
                positive += weight
    count = (maximum - minimum + 1) * (4 if ahrim else 1)
    return StaffHits(total / count, (first,) if ahrim else (first, second), positive / count)
