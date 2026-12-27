"""Native scorer must apply crystal modifiers before Slayer and Salve."""

import pytest

from tests.gear.test_native_scoring import context
from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import evaluate_loadout


@pytest.fixture(scope="module")
def items():
    return load_catalog(load_content()).items


@pytest.mark.parametrize("bow", [23983, 25865, 25867])
@pytest.mark.parametrize("stance", ["accurate", "rapid", "longrange"])
def test_native_crystal_combinations(items, bow, stance):
    native = pytest.importorskip("tracker.gear.native._scoring")

    search = context("ranged", stance)
    search.levels = {**search.levels, "ranged": 99}
    original = search.request.roles[0]
    target = original.target.model_copy(
        update={"traits": ("undead",), "ranged_light": 80, "ranged_standard": 20}
    )
    role = original.model_copy(update={"on_slayer_task": True, "target": target})
    search.request.roles = (role,)
    ids = (bow, 23971, 23979, 23975, 11865, 12018, 892)
    search.items = search.eligible = {i: items[i] for i in ids}
    scorer = native.ScoringContext(search)
    sets = [
        [i for bit, i in enumerate((23971, 23979, 23975)) if mask & (1 << bit)] for mask in range(8)
    ]
    for pieces in [*sets, [23979, 23975, 11865], [23979, 23975, 11865, 12018, 892]]:
        gear = [items[i] for i in [bow, *pieces]]
        result = scorer.score({i.slot: i.id for i in gear}, 0)
        report = evaluate_loadout(gear, role, search.levels)
        assert report.supported and result["supported"]
        assert (result["dps"], result["accuracy"]) == (report.dps, report.accuracy)
