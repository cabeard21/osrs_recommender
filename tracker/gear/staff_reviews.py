"""Exact physical identities for reviewed autocast equipment.

OSRS Wiki Special:PermanentLink revisions: Autocast 15379930, Magic Dart
15373581, Teacher wand 15184063, White magic staff 15234521, Void knight
mace 15314538, Iban's staff (o) 15430112, Bryophyta's staff 15354514,
Saradomin crozier 15324053, Saradomin staff 15257301, Skull sceptre 15369603.
Smoke battlestaff 15419350, Mystic smoke staff 15211016, Battlestaff 15218241,
Staff 15322387, Magic staff 15424667, 3rd Age wand 15328773, ornamented
Mystic steam staff 15216015 and Lava battlestaff 15188195.
Ancient sceptre 15338578, Blood/Smoke/Ice/Shadow 15292069/15403795/15292071/
15357837, Ahrim's staff 15429720, hood 15424653, Amulet of the Damned 15430194.
Blue Moon spear 15355018, Twinflame 15389683, Harmonised/Volatile/Eldritch
15437951/15384147/15373601, Kodai 15427647, Dead/Toxic/Light/Balance
15361545/15421763/15364807/15299804. See also the Wiki Battlestaff,
Combination rune, Mystic staff and individual elemental staff articles.
"""

import json
from types import MappingProxyType
from typing import Any, NamedTuple

from tracker.content.requirements import AllOf, QuestLeaf, Requirement, SkillLeaf

TWINFLAME = 30634
HARMONISED = 24423
# Twinflame shares the smoke passive, but provides a different pair of runes.
SMOKE_STAVES = frozenset({11998, 12000, TWINFLAME})
DEAD_STAVES = frozenset({11791, 12902, 12904, 22296, 24144})
ICE_SCEPTRES = frozenset({28262, 28474})
AHRIM_STAVES = frozenset({4710, 4862, 4863, 4864, 4865})
AHRIM_HOODS = frozenset({4708, 4856, 4857, 4858, 4859})
AHRIM_TOPS = frozenset({4712, 4868, 4869, 4870, 4871})
AHRIM_SKIRTS = frozenset({4714, 4874, 4875, 4876, 4877})
DAMNED_AMULETS = frozenset({12851, 12853})
SKULL_SCEPTRES = frozenset({9013, 21276})
VOID_MACES = frozenset({8841, 24181})
ANCIENT_SCEPTRES = frozenset({27624, 27626, 28260, 28262, 28264, 28266, 28473, 28474, 28475, 28476})
# These are potential pairings. Ahrim's Ancient autocast also requires the full
# wearable set and amulet, which can only be checked against a complete loadout.
ANCIENT_STAVES = (
    AHRIM_STAVES | ANCIENT_SCEPTRES | frozenset({6914, 21006, 24422, 24424, 24425, 28988})
)
ARCEUUS_STAVES = (
    AHRIM_STAVES | SKULL_SCEPTRES | frozenset({6914, 21006, 28988, 11791, 12902, 12904})
)


class _Form(NamedTuple):
    name: str
    levels: tuple[tuple[str, int], ...] = ()
    tradeable: bool = True
    quest: str | None = None
    slot: str = "weapon"


_BATTLE = (("attack", 30), ("magic", 30))
_MYSTIC = (("attack", 40), ("magic", 40))
_BLADED = (("attack", 75), ("magic", 75))
_NIGHTMARE = (("magic", 82), ("hitpoints", 50))
_VOID = (
    ("attack", 42),
    ("strength", 42),
    ("defence", 42),
    ("hitpoints", 42),
    ("ranged", 42),
    ("magic", 42),
    ("prayer", 22),
)
_IBAN = (("attack", 50), ("magic", 50))
_AHRIM_ARMOUR = (("magic", 70), ("defence", 70))
_AHRIM_WEAPON = (("magic", 70), ("attack", 70))
_BASE_SCEPTRE = (("magic", 70), ("strength", 60), ("attack", 50))
_QUARTZ = (("magic", 75), ("strength", 60), ("attack", 50))

FORMS = MappingProxyType(
    {
        1379: _Form("Staff"),
        1383: _Form("Staff of water"),
        1385: _Form("Staff of earth"),
        1389: _Form("Magic staff"),
        6603: _Form("White magic staff", (("attack", 10),), quest="wanted"),
        1391: _Form("Battlestaff", _BATTLE),
        1393: _Form("Fire battlestaff", _BATTLE),
        1395: _Form("Water battlestaff", _BATTLE),
        1397: _Form("Air battlestaff", _BATTLE),
        1399: _Form("Earth battlestaff", _BATTLE),
        3053: _Form("Lava battlestaff", _BATTLE),
        3054: _Form("Mystic lava staff", _MYSTIC),
        6562: _Form("Mud battlestaff", _BATTLE),
        6563: _Form("Mystic mud staff", _MYSTIC),
        11787: _Form("Steam battlestaff", _BATTLE),
        11789: _Form("Mystic steam staff", _MYSTIC),
        11998: _Form("Smoke battlestaff", _BATTLE),
        12000: _Form("Mystic smoke staff", _MYSTIC),
        20730: _Form("Mist battlestaff", _BATTLE),
        20733: _Form("Mystic mist staff", _MYSTIC),
        20736: _Form("Dust battlestaff", _BATTLE),
        20739: _Form("Mystic dust staff", _MYSTIC),
        12795: _Form("Steam battlestaff (or)", _BATTLE, False),
        12796: _Form("Mystic steam staff (or)", _MYSTIC, False),
        21198: _Form("Lava battlestaff (or)", _BATTLE, False),
        21200: _Form("Mystic lava staff (or)", _MYSTIC, False),
        22368: _Form("Bryophyta's staff", _BATTLE),
        22370: _Form("Bryophyta's staff", _BATTLE, False),
        33330: _Form("Iban's staff (o)", _IBAN, False, "underground_pass"),
        33332: _Form("Iban's staff (u) (o)", _IBAN, False, "underground_pass"),
        2415: _Form("Saradomin staff", (("magic", 60),), False),
        2416: _Form("Guthix staff", (("magic", 60),), False),
        2417: _Form("Zamorak staff", (("magic", 60),), False),
        10440: _Form("Saradomin crozier", (("prayer", 60),)),
        10442: _Form("Guthix crozier", (("prayer", 60),)),
        10444: _Form("Zamorak crozier", (("prayer", 60),)),
        12199: _Form("Ancient crozier", (("prayer", 60),)),
        12263: _Form("Armadyl crozier", (("prayer", 60),)),
        12275: _Form("Bandos crozier", (("prayer", 60),)),
        9013: _Form("Skull sceptre", tradeable=False),
        21276: _Form("Skull sceptre (i)", tradeable=False),
        **dict.fromkeys(VOID_MACES, _Form("Void knight mace", _VOID, False)),
        TWINFLAME: _Form("Twinflame staff", (("magic", 60),)),
        6908: _Form("Beginner wand", (("magic", 45),)),
        6910: _Form("Apprentice wand", (("magic", 50),)),
        6912: _Form("Teacher wand", (("magic", 55),)),
        6914: _Form("Master wand", (("magic", 60),)),
        12422: _Form("3rd Age wand", (("magic", 65),)),
        21006: _Form("Kodai wand", (("magic", 80),)),
        28988: _Form("Blue moon spear", (("attack", 70), ("magic", 75))),
        24422: _Form("Nightmare staff", (("magic", 72), ("hitpoints", 50))),
        HARMONISED: _Form("Harmonised Nightmare staff", _NIGHTMARE, False),
        24424: _Form("Volatile Nightmare staff", _NIGHTMARE, False),
        24425: _Form("Eldritch Nightmare staff", _NIGHTMARE, False),
        11791: _Form("Staff of the Dead", _BLADED),
        22296: _Form("Staff of Light", _BLADED),
        24144: _Form("Staff of Balance", _BLADED),
        12902: _Form("Toxic staff of the dead", _BLADED),
        12904: _Form("Toxic staff of the dead", _BLADED, False),
        **dict.fromkeys(
            (27624, 27626), _Form("Ancient sceptre", _BASE_SCEPTRE, False, "secrets_of_the_north")
        ),
        **dict.fromkeys((28260, 28473), _Form("Blood ancient sceptre", _QUARTZ, False)),
        **dict.fromkeys(ICE_SCEPTRES, _Form("Ice ancient sceptre", _QUARTZ, False)),
        **dict.fromkeys((28264, 28475), _Form("Smoke ancient sceptre", _QUARTZ, False)),
        **dict.fromkeys((28266, 28476), _Form("Shadow ancient sceptre", _QUARTZ, False)),
        **{i: _Form("Ahrim's staff", _AHRIM_WEAPON, i == 4710) for i in AHRIM_STAVES},
        **{i: _Form("Ahrim's hood", _AHRIM_ARMOUR, i == 4708, slot="head") for i in AHRIM_HOODS},
        **{i: _Form("Ahrim's robetop", _AHRIM_ARMOUR, i == 4712, slot="body") for i in AHRIM_TOPS},
        **{
            i: _Form("Ahrim's robeskirt", _AHRIM_ARMOUR, i == 4714, slot="legs")
            for i in AHRIM_SKIRTS
        },
        **{
            i: _Form("Amulet of the Damned", tradeable=i == 12851, slot="neck")
            for i in DAMNED_AMULETS
        },
    }
)
STANDARD_STAVES = frozenset(i for i, form in FORMS.items() if form.slot == "weapon") - (
    SKULL_SCEPTRES | VOID_MACES
)
# The physical export lacks profiles for bladed staves. Only enable the reviewed
# autocast stances on these weapons, without inventing melee attacks.
_CASTING_PROFILES = (("magic", "accurate"), ("magic", "defensive"))
REVISION = json.dumps(
    ["staff-reviews-v1", dict(FORMS), _CASTING_PROFILES, sorted(VOID_MACES)],
    sort_keys=True,
).encode()


def requirement(item_id: int) -> Requirement | None:
    form = FORMS[item_id]
    leaves: tuple[Requirement, ...] = tuple(
        SkillLeaf(skill=skill, level=level) for skill, level in form.levels
    )
    if form.quest:
        leaves = (*leaves, QuestLeaf(quest_id=form.quest))
    if not leaves:
        return None
    return leaves[0] if len(leaves) == 1 else AllOf(children=leaves)


def apply_review(row: dict[str, Any]) -> dict[str, Any]:
    item_id = row["id"]
    form = FORMS.get(item_id)
    if form is None:
        return row
    if (row["name"], row["slot"]) != (form.name, form.slot) or row.get("two_handed", False) != (
        item_id == 28988
    ):
        raise ValueError(f"Reviewed autocast equipment physical form changed: {item_id}")
    casting = (
        {"attack_styles": ("magic",), "attack_profiles": _CASTING_PROFILES}
        if item_id in DEAD_STAVES or item_id == 28988
        else {}
    )
    return {
        **row,
        **casting,
        "unsupported_effects": [
            e
            for e in row["unsupported_effects"]
            if e != "Offensive effects have not been validated."
        ],
    }
