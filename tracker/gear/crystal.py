"""Reviewed main-game crystal ranged equipment and cosmetic variants.

https://oldschool.runescape.wiki/w/Crystal_bow
https://oldschool.runescape.wiki/w/Bow_of_Faerdhinen
https://oldschool.runescape.wiki/w/Crystal_equipment
IDs cross-checked against RuneLite gameval ItemID. Crafting is separate from wear.
"""

from typing import Any

from tracker.content.requirements import AllOf, MembersLeaf, QuestLeaf, SkillLeaf

BASIC = frozenset({23983, 24123})
CORRUPTED = frozenset({25867, 25884, 25886, 25888, 25890, 25892, 25894, 25896, 33021})
BOWS = BASIC | CORRUPTED | {25865}
HELMS = frozenset({23971, 27705, 27717, 27729, 27741, 27753, 27765, 27777, 33031})
BODIES = frozenset({23975, 27697, 27709, 27721, 27733, 27745, 27757, 27769, 33023})
LEGS = frozenset({23979, 27701, 27713, 27725, 27737, 27749, 27761, 27773, 33027})
ARMOUR = HELMS | BODIES | LEGS
FORMS = BOWS | ARMOUR
INACTIVE = frozenset({23985, 25862, *(i + 2 for i in ARMOUR)})
REVISION = repr(
    (
        "crystal-ranged-v1",
        *(sorted(s) for s in (BASIC, CORRUPTED, BOWS, HELMS, BODIES, LEGS, INACTIVE)),
    )
).encode()


def requirement(item_id: int) -> AllOf:
    basic = item_id in BASIC
    return AllOf(
        children=(
            MembersLeaf(members=True),
            SkillLeaf(
                skill="defence" if item_id in ARMOUR else "ranged",
                level=80 if item_id in BOWS - BASIC else 70,
            ),
            SkillLeaf(skill="agility", level=70 if item_id in BOWS - BASIC else 50),
            *((QuestLeaf(quest_id="roving_elves"),) if basic else ()),
        )
    )


def supplemental_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The pinned dump omits the new (2,500 charges) and depleted bow IDs."""
    active = next((r for r in rows if r["id"] == 23983), None)
    if active is None:
        return []
    captured = {r["id"] for r in rows}
    supplemental = [
        {**active, "id": 24123},
        {**active, "id": 23985, "bonuses": {"ranged": 0}},
    ]
    return [row for row in supplemental if row["id"] not in captured]


def _expected(i: int) -> tuple[str, str, int]:
    if i in BASIC:
        return "Crystal bow", "weapon", 100
    if i in BOWS:
        return "Bow of Faerdhinen", "weapon", 128
    if i in HELMS:
        return "Crystal helm", "head", 9
    if i in BODIES:
        return "Crystal body", "body", 31
    return "Crystal legs", "legs", 18


def apply_review(row: dict[str, Any]) -> dict[str, Any]:
    i = row["id"]
    inactive = i in INACTIVE
    if not inactive and i not in FORMS:
        return row
    active = (25865 if i == 25862 else i - 2) if inactive else i
    name, slot, ranged = _expected(active)
    if (
        row["name"].split(" (")[0] != name
        or row["slot"] != slot
        or row["bonuses"]["ranged"] != (0 if inactive else ranged)
    ):
        raise ValueError(f"Reviewed crystal physical form changed: {i}")
    effects = [
        e for e in row["unsupported_effects"] if e != "Offensive effects have not been validated."
    ]
    if inactive:
        return {
            **row,
            "name": row["name"] + " (inactive)",
            "attack_styles": (),
            "attack_profiles": (),
            "unsupported_effects": [*effects, "Inactive crystal equipment requires charging."],
        }
    if i in BOWS and (
        not row["two_handed"]
        or row["ammo_for"]
        or row["attack_speed"] != 5
        or row["bonuses"]["ranged_strength"] != (78 if i in BASIC else 106)
    ):
        raise ValueError(f"Reviewed crystal bow stats changed: {i}")
    # Keep ready forms ahead of historical and cosmetic variants in the picker.
    suffix = {24123: " (active, new)", 25865: " (active)"}.get(i, "")
    return {**row, "name": row["name"] + suffix, "unsupported_effects": effects}
