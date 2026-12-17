import pytest

from tracker.gear.pvp_joint import (
    Frontier,
    PvpRequest,
    combo_probability,
    defence_weights,
    preference,
)


def example(**changes):
    return PvpRequest.model_validate(
        {
            "expected_snapshot_id": "test",
            "targets": [{"name": "Opponent"}],
            "roles": {"tank": {}, "melee": {"weight": 3}, "ranged": {}},
            "objectives": {"dps": 1, "accuracy": 0},
        }
        | changes
    )


def test_request():
    assert defence_weights(example()) == {"tank": 1, "melee": 0, "ranged": 0}
    assert defence_weights(example(tank_share=0.6)) == pytest.approx(
        {"tank": 0.6, "melee": 0.3, "ranged": 0.1}
    )
    for invalid in (
        {"objectives": {"ko": 1}},
        {"objectives": {"freeze": 1}},
        {"objectives": {"prayer": 0}},
        {"opener": "magic"},
        {"tank_share": 2},
        {"objectives": {"defence_roll:mean:abc": 1}},
    ):
        with pytest.raises(ValueError):
            example(**invalid)


def test_combo():
    assert combo_probability((0.5, 0, 0.5), (0.25, 0.75), 3) == 0.375
    assert combo_probability((0.5, 0, 0.5), (0.25, 0.75), 1) == 0.875
    assert combo_probability((1.0,), (1.0,), 1) == 0


def test_preference():
    assert (
        preference({"dps": 5, "accuracy": 1}, {"dps": 10, "accuracy": 1}, {"dps": 1, "accuracy": 1})
        == 75
    )


def test_frontier():
    archive = Frontier()
    for i, xy in enumerate([(1, 1), (2, 2), (1, 3), (3, 1), (2, 2)]):
        archive.offer(xy, (i,), i)
    assert set(archive.rows.values()) == {1, 2, 3}


def test_five_role_joint_matchups_and_frontiers():
    from tools.benchmark_pvp import fixture
    from tracker.gear.pvp_joint import optimize_pvp

    gear, snapshot, req = fixture()
    result = optimize_pvp(
        req.model_copy(update={"targets": req.targets[:3]}), snapshot, gear, {}, lambda: False
    )
    assert result["diagnostics"]["offered"] > 0
    for group in result["frontiers"]:
        points = group["points"]
        if group["limit"] is None:
            assert points
        for point in points:
            assert len(point["transitions"]) == 8
            assert all(
                action["operation"] == "equip"
                for edge in point["transitions"]
                for action in edge["actions"]
            )
            assert all("tank" in (t["from_role"], t["to_role"]) for t in point["transitions"])
            assert group["limit"] is None or point["maximum_actions"] <= group["limit"]
            values = point["objective_values"]
            sets = point["loadouts"]
            assert values["ko"] == pytest.approx(point["ko_curve"][59])
            assert values["ko"] == pytest.approx(
                sum(
                    m["weight"] * p
                    for m, p in zip(sets["spec"]["matchups"], point["ko_by_target"], strict=True)
                )
            )
            assert values["freeze"] == pytest.approx(
                sum(m["weight"] * m["freeze"] for m in sets["magic"]["matchups"])
            )
            assert point["score"] == pytest.approx(
                sum(
                    m["weight"] * m["dps"] / 3
                    for r in ("melee", "ranged", "magic")
                    for m in sets[r]["matchups"]
                )
            )
            assert values["defence_roll:minimum:ranged+magic"] == min(
                sets["tank"]["rolls"][s] for s in ("ranged", "magic")
            )
            assert point["aggregate_score"] == pytest.approx(
                sum(req.objectives[k] * v / result["references"][k] for k, v in values.items())
            )
            assert all(
                other is point or any(other["objective_values"][k] < v for k, v in values.items())
                for other in points
            )
            assert points[0]["aggregate_score"] >= point["aggregate_score"]


def test_bank_tag_forms_only_map_used_worn_variants():
    from dataclasses import replace

    from tools.benchmark_pvp import fixture
    from tracker.gear.pvp_joint import optimize_pvp

    gear, snapshot, _ = fixture()
    member = replace(snapshot, members=True)
    request = example(
        expected_snapshot_id=member.fingerprint,
        roles={"tank": {}, "melee": {}},
        assumed_item_ids=[89, 1333],
        locks={"feet": 89, "weapon": 1333},
    )
    result = optimize_pvp(request, member, gear, {}, lambda: False)
    point = result["frontiers"][-1]["points"][0]
    assert point["loadouts"]["tank"]["equipment"]["feet"] == 89
    assert result["inventory_form_ids"] == {89: 88}


def test_empty_spec_stops_before_expansion():
    from tracker.gear.pvp_search import search

    result = search(
        {"tank": [{}], "melee": [{}], "spec": []},
        {},
        example(),
        sum,
        lambda _: pytest.fail(),
        lambda *_: pytest.fail(),
        None,
    )
    assert result["expanded"] == 0
