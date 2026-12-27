"""Reviewed crystal armour weights for Python and native combat."""

from types import MappingProxyType

from tracker.gear.crystal import BODIES, HELMS, LEGS

# One point adds 5% attack roll and 2.5% max hit before Slayer or Salve.
# https://oldschool.runescape.wiki/w/Crystal_equipment
POINTS = MappingProxyType(
    {**dict.fromkeys(HELMS, 1), **dict.fromkeys(LEGS, 2), **dict.fromkeys(BODIES, 3)}
)
