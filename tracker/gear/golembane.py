"""Reviewed ordinary-attack passives for the Granite hammer and Barronite mace.

Sources: Jagex's Summer Sweep Up Slayer & More and Below Ice Mountain updates,
and the OSRS Wiki Granite hammer and Barronite mace articles.
"""

import json
from types import MappingProxyType
from typing import Any

from tracker.content.requirements import AllOf, SkillLeaf

MODEL_VERSION = "golembane-v1"
FORMS = MappingProxyType(
    {21742: "Granite hammer", 25641: "Barronite mace", 25643: "Barronite mace"}
)
BONUSES = MappingProxyType({21742: (30, 30), 25641: (15, 15), 25643: (15, 15)})
TRADEABLE = frozenset({21742})


def requirement(item_id: int) -> AllOf | SkillLeaf:
    if item_id == 21742:
        return AllOf(
            children=(SkillLeaf(skill="attack", level=50), SkillLeaf(skill="strength", level=50))
        )
    return SkillLeaf(skill="attack", level=40)


def apply_review(row: dict[str, Any]) -> dict[str, Any]:
    name = FORMS.get(row["id"])
    if name is None:
        return row
    if (row["name"], row["slot"]) != (name, "weapon"):
        raise ValueError(f"Reviewed golembane physical form changed: {row['id']}")
    return {
        **row,
        "unsupported_effects": [
            effect
            for effect in row["unsupported_effects"]
            if effect != "Offensive effects have not been validated."
        ],
    }


REVISION = json.dumps(
    [
        MODEL_VERSION,
        dict(FORMS),
        dict(BONUSES),
        sorted(TRADEABLE),
        {item_id: requirement(item_id).model_dump() for item_id in FORMS},
    ],
    sort_keys=True,
).encode()
