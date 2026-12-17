"""PvP star-search checks against the independent transition oracle."""

from itertools import product
from types import SimpleNamespace

import pytest

from tracker.gear.native import execution
from tracker.gear.pvp_search import search
from tracker.gear.transitions import plan_transition

ITEMS = {i: SimpleNamespace(two_handed=i == 3) for i in range(1, 10)}
POOLS = {
    "tank": [{"weapon": 1, "shield": 2}, {"weapon": 3}],
    "melee": [{"weapon": 1}, {"weapon": 3}],
    "ranged": [{"weapon": 4}, {"weapon": 4, "shield": 2}],
    "magic": [{"weapon": 5}, {"weapon": 1, "shield": 2}],
    "spec": [{"weapon": 3}, {"weapon": 6}],
}


def run(native=False, capacity=4, budget=20, pools=POOLS, valid=None):
    request = SimpleNamespace(
        optimization_mode="fast", budget_gp=budget, max_swaps=1, reserved_supply_slots=28 - capacity
    )
    found = {}

    def offer(assignment, transitions, price):
        ids = {i for gear in assignment.values() for i in gear.values()}
        assert price == sum(ids)
        assert len(transitions) == 2 * (len(pools) - 1)
        for t in transitions:
            a, b = t["from_role"], t["to_role"]
            assert "tank" in {a, b}
            oracle = plan_transition(
                assignment[a], assignment[b], ITEMS, carried=ids, capacity=capacity
            )
            assert t == dict(oracle, from_role=a, to_role=b)
            assert all(action["operation"] == "equip" for action in t["actions"])
        found[repr(assignment)] = max(t["action_count"] for t in transitions)

    with execution(native, required=native):
        diag = search(pools, ITEMS, request, sum, lambda a: (len(a),), offer, None, valid)
    return found, diag


def test_five_sets():
    found, _ = run()
    expected = set()
    for rows in product(*POOLS.values()):
        ids = set().union(*(row.values() for row in rows))
        if sum(ids) > 20 or len(ids) - min(map(len, rows)) > 4:
            continue
        edges = [
            plan_transition(a, b, ITEMS, carried=ids, capacity=4)
            for role in rows[1:]
            for a, b in ((rows[0], role), (role, rows[0]))
        ]
        if all(edge and all(a["operation"] == "equip" for a in edge["actions"]) for edge in edges):
            expected.add(repr(dict(zip(POOLS, rows, strict=True))))
    assert set(found) == expected
    assert set(found.values()) == {1, 2}
    assert not run(capacity=0)[0]


def test_native():
    pytest.importorskip("tracker.gear.native._stages")
    assert run(True)[0] == run()[0]


@pytest.mark.parametrize("empty_role", ["melee", "tank"])
@pytest.mark.parametrize("slot", ["head", "ring", "shield", "ammunition"])
def test_forced_empty_requires_manual_removal_in_one_direction(empty_role, slot):
    pools = {
        r: [{"weapon": weapon, **({} if r == empty_role else {slot: 2})}]
        for r, weapon in (("tank", 1), ("melee", 4))
    }
    assert not run(pools=pools, valid=lambda r, gear: gear == pools[r][0])[0]


@pytest.mark.parametrize("native", [False, True])
def test_keep_tank_helm_and_ring_while_two_hander_displaces_shield(native):
    if native:
        pytest.importorskip("tracker.gear.native._stages")
    tank = {"weapon": 1, "shield": 2, "head": 4, "ring": 5}
    pools = {"tank": [tank], "melee": [{"weapon": 3}]}

    def valid(role, gear):
        if role == "tank":
            return gear == tank
        return gear.get("weapon") == 3 and "shield" not in gear

    found, _ = run(native=native, pools=pools, valid=valid)
    assert list(found.values()) == [2]


def test_shared_variations():
    pools = {"tank": [{"weapon": 1, "shield": 2}], "melee": [{"weapon": 4, "shield": 7}]}
    found, _ = run(pools=pools, valid=lambda r, e: e.get("weapon") == (1 if r == "tank" else 4))
    assert 1 in found.values()
    assert 0 not in found.values()


def test_cancelled():
    with pytest.raises(ValueError, match="optimization_cancelled"):
        search(
            POOLS,
            ITEMS,
            SimpleNamespace(
                optimization_mode="fast", budget_gp=12, reserved_supply_slots=12, max_swaps=1
            ),
            sum,
            lambda a: (1,),
            print,
            lambda: True,
        )


def test_beam_native_equivalence():
    pytest.importorskip("tracker.gear.native._stages")
    options = [{"weapon": i} for i in range(1, 10)]
    pools = dict.fromkeys(POOLS, options)
    found, diag = run(capacity=4, budget=50, pools=pools)
    assert diag["beam_trimmed"] and len(found) >= 64
    native, stats = run(True, capacity=4, budget=50, pools=pools)
    assert native == found and stats["native"]


def test_native_guards():
    from array import array

    module = pytest.importorskip("tracker.gear.native._stages")
    choices = memoryview(array("q", range(1, 12))).cast("B").cast("q", (1, 11))
    assert module.pvp_extensions(array("q", range(1, 12)), choices, 11, 0) == [0]
    assert not module.pvp_extensions(array("q", range(20, 31)), choices, 11, 10)
    with pytest.raises(ValueError, match="dimensions"):
        module.pvp_extensions(array("q", range(45)), choices, 11, 28)


def test_aggregate_fills_beam_after_raw_extremes():
    from tracker.gear.pvp_search import State, _retain

    rows = [State({}, frozenset(), 0, 0, 0, (n, 20 - n)) for n in range(20)]
    assert {row.scores[0] for row in _retain(rows, 5, 1)} == {0, 16, 17, 18, 19}
