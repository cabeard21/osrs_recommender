"""Independent range examples and scope checks for the pinned attack catalog."""

from tracker.gear.attack_reach import REVIEWED_RANGED_IDS
from tracker.gear.powered import STAFFS
from tracker.gear.reach_data import POWERED_RANGES, RANGED_RANGES


def test_reviewed_attack_range_coverage():
    assert RANGED_RANGES.keys() == REVIEWED_RANGED_IDS
    assert POWERED_RANGES.keys() == {staff.model for staff in STAFFS}
    for normal, longrange in (*RANGED_RANGES.values(), *POWERED_RANGES.values()):
        if normal is None:
            assert longrange is None
        else:
            assert 2 <= normal <= longrange <= 10


def test_distinct_weapon_ranges():
    assert RANGED_RANGES[806] == (3, 5)
    assert RANGED_RANGES[864] == (4, 6)
    assert RANGED_RANGES[9185] == (7, 9)
    assert RANGED_RANGES[11785] == (8, 10)
    assert RANGED_RANGES[859] == (10, 10)
    assert RANGED_RANGES[22550] == (9, 10)
    assert POWERED_RANGES["seas"] == (7, 9)
    assert POWERED_RANGES["ayak"] == (6, 8)
    assert POWERED_RANGES["shadow"] == (8, 10)
