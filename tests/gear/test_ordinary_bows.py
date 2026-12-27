"""Ordinary longbows and composite bows, independent expected Wiki tier limits."""

from dataclasses import replace

import pytest

from tests.gear.test_catalog_coverage_phase2 import NOW, quote, snapshot
from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import evaluate_loadout
from tracker.gear.evaluation import evaluate_configurations
from tracker.gear.facts import equipment_fact
from tracker.gear.optimizer import OptimizationRequest, RoleConfig
from tracker.gear.ranged_resources import ranged_damage_type
from tracker.gear.support import project_catalog
from tracker.sync.pipeline import _price_scope

# ID, Ranged, members, accuracy, normal ticks, top ordinary arrow
BOWS = (
    (839, 1, False, 8, 6, 884),
    (845, 5, False, 14, 6, 886),
    (847, 20, False, 20, 6, 888),
    (851, 30, False, 29, 6, 890),
    (855, 40, True, 47, 6, 892),
    (859, 50, True, 69, 6, 21326),
    (10280, 20, False, 22, 5, 888),
    (10282, 40, True, 49, 5, 892),
    (10284, 50, True, 71, 5, 21326),
)
ARROWS = (882, 884, 886, 888, 890, 892, 21326)
ROLE = RoleConfig(
    id="bow", style="ranged", stance="rapid", safe_spotting=True, minimum_attack_range=10
)


@pytest.fixture(scope="module")
def reviewed():
    content = load_content()
    return content, load_catalog(content)


@pytest.mark.parametrize("item_id,level,members,accuracy,ticks,top", BOWS)
def test_wear_and_attack_boundaries(reviewed, item_id, level, members, accuracy, ticks, top):
    content, catalog = reviewed
    bow = catalog.items[item_id]
    assert bow.requirements_complete and bow.tradeable and not bow.unsupported_effects
    assert bow.two_handed and bow.bonuses.ranged == accuracy and bow.attack_speed == ticks
    assert ranged_damage_type(bow) == "standard"
    arrows = set(ARROWS[: ARROWS.index(top) + 1])
    if top == 21326:
        arrows |= {4160, 33601}
    assert set(bow.ammo_for) == {f"arrow:{i}" for i in arrows}

    def wear(ranged, subscription):
        player = replace(snapshot(levels={"ranged": ranged}), members=subscription)
        return equipment_fact(player, bow, content, {}, NOW)["wear"]["status"]

    assert wear(level, members) == "satisfied"
    if level > 1:
        assert wear(level - 1, True) == "unsatisfied"
    if members:
        assert wear(level, False) == "unsatisfied"

    levels = {"ranged": 62, "defence": 66}
    for stance in ("accurate", "rapid", "longrange"):
        role = ROLE.model_copy(update={"stance": stance})
        hit = evaluate_loadout([bow, catalog.items[top]], role, levels)
        assert hit.supported and hit.attack_range_tiles == 10
        assert hit.attack_interval == pytest.approx((ticks - int(stance == "rapid")) * 0.6)
    assert not evaluate_loadout([bow], ROLE, levels).supported
    for invalid in (9145, ARROWS[ARROWS.index(top) + 1] if top != 21326 else 11212):
        assert not evaluate_loadout([bow, catalog.items[invalid]], ROLE, levels).supported
    assert not evaluate_loadout(
        [bow, catalog.items[top], catalog.items[1540]], ROLE, levels
    ).supported


def test_price_discovery_and_verified_support(reviewed):
    content, catalog = reviewed
    ids = {row[0] for row in BOWS}
    assert ids <= _price_scope(content)
    for policy in ("verified_only", "community_best_effort"):
        projected = project_catalog(catalog, policy)
        assert ids.isdisjoint(projected.community_assumptions)
        for item_id in ids:
            assert projected.items[item_id] == catalog.items[item_id]
            assert not projected.items[item_id].unsupported_effects
        assert projected.items[4827].unsupported_effects


@pytest.mark.parametrize(
    "ranged,owned,priced,budget,valid",
    [
        (49, True, False, 0, False),
        (50, True, False, 0, True),
        (50, False, False, 1000, False),
        (50, False, True, 99, False),
        (50, False, True, 100, True),
    ],
)
def test_fixed_trial_price_and_unboosted_wear(reviewed, ranged, owned, priced, budget, valid):
    content, catalog = reviewed
    player = replace(
        snapshot(
            levels={"ranged": ranged, "defence": 66, "hitpoints": 71},
            owned=(10284, 892) if owned else (892,),
        ),
        members=True,
    )
    request = OptimizationRequest(
        roles=(ROLE,),
        mode="usable",
        budget_gp=budget,
        potions={"mode": "fixed", "selected_ids": ["divine_ranging"]},
    )
    equipment = {"weapon": 10284, "ammunition": 892}
    prices = {10284: quote(10284)} if priced else {}
    result = evaluate_configurations(
        player, request, equipment, equipment, catalog, content, prices, NOW
    )["baseline"]
    assert (result["status"] == "valid") == valid, result["reasons"]
    if ranged == 49:
        assert "requirements are unsatisfied" in str(result["reasons"])


def test_review_checks_identity_and_preserves_unrelated_blockers():
    import json
    from pathlib import Path

    from tracker.gear.ordinary_bows import apply_review

    rows = json.loads(Path("content/equipment/catalog.json").read_bytes())
    original = next(row for row in rows if row["id"] == 10284)
    marked = {**original, "unsupported_effects": [*original["unsupported_effects"], "other"]}
    assert tuple(apply_review(marked)["unsupported_effects"]) == ("other",)
    assert len(marked["unsupported_effects"]) == 2
    for change in (
        {"name": "Magic shortbow"},
        {"two_handed": False},
        {"slot": "shield"},
        {"attack_speed": 4},
        {"bonuses": {**original["bonuses"], "ranged": 69}},
        {"attack_profiles": [["ranged", "rapid"]]},
    ):
        with pytest.raises(ValueError):
            apply_review({**original, **change})
