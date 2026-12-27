"""Pinned ordinary attack ranges, (normal, longrange) in tiles.

Sources: https://oldschool.runescape.wiki/w/Attack_range, /w/Crossbows,
 /w/Shortbow_(weapon), /w/Powered_staff and individual item Combat styles
tables (especially Tonalztics_of_Ralos, Bone_staff, Eye_of_Ayak,
Tumeken%27s_shadow, Drygore_blowpipe, 3rd_age_bow and Craw%27s_bow).
These are reach facts only. Existing item and attack eligibility still apply.
"""

from types import MappingProxyType

Reach = tuple[int | None, int | None]

# Group exact physical IDs by normal reach. No inferred ranges for new forms.
_NORMAL: dict[int, tuple[int, ...]] = {
    3: (  # Darts, including poisoned variants.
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
    ),
    4: (
        732,  # Holy water
        *range(800, 806),
        20849,
        22634,
        27912,  # Thrownaxes
        *range(863, 877),
        *range(5654, 5668),
        22804,
        22806,
        22808,
        22810,  # Knives
    ),
    5: (
        767,
        4827,
        29305,
        22636,
        27916,  # Phoenix, comp ogre, spear, javelins
        12924,
        12926,
        28687,
        28688,
        31575,
        31577,
        31579,
        31581,
        31583,
        31585,  # Blowpipes
    ),
    6: (
        7170,
        8880,
        11708,
        28773,
        33716,  # Mud pie, Dorgeshuun, goblin, Sage, stake
        27610,
        27612,
        30434,
        30436,  # Venator
        28919,
        29000,
        30373,
        30374,  # Uncharged Ralos, atlatl, drygore
    ),
    7: (
        837,
        9174,
        9176,
        9177,
        9179,
        9181,
        9183,
        9185,
        21902,
        26486,
        28053,
        21012,
        25916,
        25918,  # Dragon hunter crossbows
        841,
        843,
        849,
        853,
        857,
        861,
        9705,
        12788,
        22333,
        28794,  # Shortbows
        6522,
        28922,  # Toktz-xil-ul, charged Ralos
    ),
    8: (4734, *range(4934, 4939), 10156, 11785, 26374, 28869, 6724),  # Extended, Seercull
    9: (12424, 19478, 19481, 26712, 22547, 22550, 27652, 27655),  # 3rd Age, ballistae, wildy
    10: (
        839,
        845,
        847,
        851,
        855,
        859,
        2883,
        4236,
        10280,
        10282,
        10284,  # Long, ogre, comp
        11235,
        *range(12765, 12769),
        27853,
        29611,  # Dark bows
        4212,
        *range(4214, 4224),
        *range(11748, 11759),
        23983,
        24123,  # Crystal bows
        25862,
        25865,
        25867,
        *range(25884, 25897, 2),
        33021,  # Faerdhinen
        20997,
        29591,
        33800,  # Twisted, scorching, silvthrill
    ),
}

# Only the existing two-tile lower bound is reviewed for these forms.
_UNVERIFIED = (23357, 23855, 23856, 23857, 23901, 23902, 23903, 33245, 33251, 33790)
RANGED_RANGES: MappingProxyType[int, Reach] = MappingProxyType(
    {
        **{item: (base, min(10, base + 2)) for base, ids in _NORMAL.items() for item in ids},
        **dict.fromkeys(_UNVERIFIED, (None, None)),
    }
)

POWERED_RANGES = MappingProxyType(
    {
        "warped": (7, 9),
        "bone": (8, 10),
        "seas": (7, 9),
        "swamp": (7, 9),
        "sanguinesti": (7, 9),
        "ayak": (6, 8),
        "shadow": (8, 10),
        "thammaron": (7, 9),
        "accursed": (7, 9),
    }
)
