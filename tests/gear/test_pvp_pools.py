from datetime import UTC, datetime
from types import SimpleNamespace as NS

import pytest

from tracker.accounts.snapshot import AccountSnapshot
from tracker.content.loader import load_content
from tracker.domain.types import QuestStatus, SkillState, Source
from tracker.gear.catalog import load_catalog
from tracker.gear.pvp_pools import build_pools, reviewed_items


@pytest.fixture(scope="module")
def gear():
    content = load_content()
    catalog = load_catalog(content)
    return NS(content=content, equipment_catalog=lambda: catalog)


def run(gear, ids, roles, quests=None, **options):
    snapshot = AccountSnapshot(
        1,
        "pvp-test",
        skills={
            s: SkillState(99, None, Source.MANUAL, datetime.now(UTC))
            for s in ("attack", "strength", "defence", "ranged", "magic")
        },
        quests=quests or {},
    )
    request = NS(
        roles={r: NS(locks=v) for r, v in roles.items()},
        assumed_item_ids=ids,
        excluded_item_ids=(),
        mode="usable",
        include_untradeables=False,
        locks={},
        budget_gp=0,
        optimization_mode="fast",
        energy=50,
        objectives={},
        **options,
    )
    return build_pools(
        request, snapshot, gear, {}, lambda a: (sum(map(len, a.values())),), lambda: False
    )


def test_variant_and_shared_checks(gear):
    original = gear.equipment_catalog().items
    assert reviewed_items(original)[1215].requirements_complete
    assert not original[1215].requirements_complete
    pools, cost, _, valid = run(gear, (4153, 24225, 11802, 1215, 11775), {"tank": {}, "spec": {}})
    assert {row["weapon"] for row in pools["spec"]} == {24225, 11802}
    assert cost({24225, 11802}) == 0
    assert not valid("spec", {"weapon": 4153})
    assert not valid("spec", {"weapon": 11802, "shield": 11775})
    assert not valid("spec", {"weapon": 1215})
    assert run(gear, (1215,), {"spec": {}}, {"lost_city": QuestStatus.COMPLETE})[0]["spec"]


def test_ammo_and_empty_lock(gear):
    pools, _, _, valid = run(gear, (861, 892), {"ranged": {"weapon": 861, "cape": None}})
    assert {"weapon": 861, "ammunition": 892} in pools["ranged"]
    assert not valid("ranged", {"weapon": 861})
    assert not valid("ranged", {"weapon": 861, "ammunition": 892, "cape": 892})


def test_manual_ice(gear):
    with pytest.raises(ValueError, match="Desert Treasure"):
        run(gear, (11802,), {"magic": {}}, spell="ice_barrage")
    pools, *_ = run(
        gear,
        (11802,),
        {"magic": {"weapon": 11802}},
        {"desert_treasure_i": QuestStatus.COMPLETE},
        spell="ice_barrage",
    )
    assert pools["magic"]


def test_pool_order_independent_of_request(gear):
    pools, *_ = run(gear, (1333,), {"spec": {}, "melee": {}, "tank": {}, "ranged": {}})
    assert list(pools) == ["tank", "melee", "ranged", "spec"]
