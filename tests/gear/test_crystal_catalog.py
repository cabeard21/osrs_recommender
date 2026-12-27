"""Physical crystal equipment review, independent of account and search policy."""

from types import SimpleNamespace

import pytest

from tracker.content.loader import load_content
from tracker.gear.attack_reach import safe_spotting_problem
from tracker.gear.catalog import load_catalog
from tracker.gear.support import project_catalog


@pytest.fixture(scope="module")
def catalog():
    return load_catalog(load_content())


@pytest.mark.parametrize("policy", ["verified_only", "community_best_effort"])
def test_exact_crystal_forms(catalog, policy):
    items = project_catalog(catalog, policy).items
    bows = {23983, 24123, 25865, 25867, *range(25884, 25897, 2), 33021}
    armour = {23971, 23975, 23979, *range(27697, 27778, 4), 33023, 33027, 33031}
    for i in sorted(bows | armour):
        item = items[i]
        assert item.tradeable is False
        assert item.requirements_complete and not item.unsupported_effects
        gates = item.requires.to_yaml()["all_of"]
        assert {"members": True} in gates
        if i in armour:
            assert {"skill": {"defence": 70}} in gates
            assert {"skill": {"agility": 50}} in gates
            assert item.bonuses.ranged > 0
            continue
        basic = i in (23983, 24123)
        assert {"skill": {"ranged": 70 if basic else 80}} in gates
        assert {"skill": {"agility": 50 if basic else 70}} in gates
        assert ({"quest": "roving_elves"} in gates) == basic
        assert item.two_handed and item.attack_speed == 5 and not item.ammo_for
        assert item.bonuses.ranged_strength == (78 if basic else 106)
        assert (
            safe_spotting_problem(item, SimpleNamespace(style="ranged", safe_spotting=True)) is None
        )
    for i in (23985, 25862, *(i + 2 for i in armour)):
        assert "inactive" in items[i].name.lower()
        assert items[i].unsupported_effects and not items[i].attack_profiles
    for i in (23901, 23903, 23890, 25495, 4212, 11749):
        assert items[i].unsupported_effects
