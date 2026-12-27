"""Reviewed ordinary attacks only, excluding quest variants and special attacks.

Sources: https://oldschool.runescape.wiki/w/Bows and individual item pages,
https://oldschool.runescape.wiki/w/Composite_bow. The later leafy review adds
Broad and Seeking broad arrows to bows compatible with amethyst arrows.
"""

from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from tracker.content.requirements import AllOf, MembersLeaf, Requirement, SkillLeaf


@dataclass(frozen=True)
class Bow:
    name: str
    level: int
    accuracy: int
    ticks: int
    top_arrow: int
    members: bool = False

    def requirement(self) -> Requirement:
        skill = SkillLeaf(skill="ranged", level=self.level)
        return AllOf(children=(MembersLeaf(members=True), skill)) if self.members else skill


ARROWS = (882, 884, 886, 888, 890, 892, 21326)
FORMS = MappingProxyType(
    {
        839: Bow("Longbow", 1, 8, 6, 884),
        845: Bow("Oak longbow", 5, 14, 6, 886),
        847: Bow("Willow longbow", 20, 20, 6, 888),
        851: Bow("Maple longbow", 30, 29, 6, 890),
        855: Bow("Yew longbow", 40, 47, 6, 892, members=True),
        859: Bow("Magic longbow", 50, 69, 6, 21326, members=True),
        10280: Bow("Willow comp bow", 20, 22, 5, 888),
        10282: Bow("Yew comp bow", 40, 49, 5, 892, members=True),
        10284: Bow("Magic comp bow", 50, 71, 5, 21326, members=True),
    }
)
REVISION = repr(("ordinary-bows-v1", tuple(FORMS.items()), ARROWS)).encode()


def apply_review(row: dict[str, Any]) -> dict[str, Any]:
    bow = FORMS.get(row["id"])
    if bow is None:
        return row
    if (
        row["name"] != bow.name
        or row["slot"] != "weapon"
        or not row["two_handed"]
        or row["bonuses"]["ranged"] != bow.accuracy
        or row["attack_speed"] != bow.ticks
        or row["attack_profiles"] != [["ranged", s] for s in ("accurate", "rapid", "longrange")]
    ):
        raise ValueError(f"Reviewed bow physical form changed: {row['id']}")
    arrows = ARROWS[: ARROWS.index(bow.top_arrow) + 1]
    return {
        **row,
        "ammo_for": tuple(f"arrow:{i}" for i in arrows),
        "unsupported_effects": [
            e
            for e in row["unsupported_effects"]
            if e != "Offensive effects have not been validated."
        ],
    }
