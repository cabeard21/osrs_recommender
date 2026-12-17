"""Tank-first joint search. Only complete, feasible assignments enter the archive."""

from __future__ import annotations

from array import array
from collections.abc import Callable, Iterable, Iterator, Mapping
from functools import lru_cache
from math import prod
from typing import Any, NamedTuple

from tracker.gear import native
from tracker.gear.compact_states import SLOT_NAMES
from tracker.gear.compact_transitions import TransitionProblem, prepare_transition, solve_transition

Gear = dict[str, int]
Assignment = dict[str, Gear]
Identity = tuple[tuple[str, int], ...]
Validator = Callable[[str, Gear], bool]


class State(NamedTuple):
    assignment: Assignment
    carried: frozenset[int]
    smallest: int
    changes: int
    price: int
    scores: tuple[float, ...]


def _key(gear: Gear) -> Identity:
    return tuple(sorted(gear.items()))


def _carry_forward(source: Gear, desired: Gear, items: Mapping[int, Any]) -> Gear:
    """An omitted slot stays equipped unless the opposite hand displaces it."""
    displaced = None
    if "weapon" in desired and items[desired["weapon"]].two_handed:
        displaced = "shield"
    elif "shield" in desired and "weapon" in source and items[source["weapon"]].two_handed:
        displaced = "weapon"
    return desired | {s: i for s, i in source.items() if s != displaced and s not in desired}


def _switch_options(
    role: str, tank: Gear, candidates: list[Gear], items: Mapping[int, Any], valid: Validator | None
) -> list[Gear]:
    """Complete partial attacks before ranking and reject impossible returns."""
    options = {}
    for candidate in candidates:
        gear = _carry_forward(tank, candidate, items)
        if gear != candidate and (valid is None or not valid(role, gear)):
            continue
        if _carry_forward(gear, tank, items) != tank:
            continue
        options[_key(gear)] = gear
    return list(options.values())


def _mix(seed: Gear, other: Gear) -> Iterator[Gear]:
    """Offer individual replacements and paths to progressively shared gear."""
    groups = [("weapon", "shield"), *((s,) for s in SLOT_NAMES if s not in ("weapon", "shield"))]
    different = [group for group in groups if any(seed.get(s) != other.get(s) for s in group)]
    for order in (different, different[::-1]):
        current = seed
        for group in order:

            def replace(source: Gear, slots: tuple[str, ...] = group) -> Gear:
                return {
                    **{k: v for k, v in source.items() if k not in slots},
                    **{k: other[k] for k in slots if k in other},
                }

            yield replace(seed)
            current = replace(current)
            yield current
    # A compatible shield may be shared without sharing the attacking weapon.
    for slot in ("weapon", "shield"):
        yield {
            **{k: v for k, v in seed.items() if k != slot},
            **({slot: other[slot]} if slot in other else {}),
        }


def _variants(
    role: str, pool: list[Gear], others: list[Gear], valid: Validator | None, seeds: int
) -> list[Gear]:
    known = {_key(gear): gear for gear in pool}
    if valid:
        for seed in pool[:seeds]:
            for other in others:
                for gear in _mix(seed, other):
                    key = _key(gear)
                    if key not in known and valid(role, gear):
                        known[key] = gear
    return list(known.values())


def _retain(rows: list[State], width: int, max_swaps: int) -> list[State]:
    """Round-robin rank and raw objective extremes for each directional action cap."""
    if len(rows) <= width:
        return rows
    selected = {}
    for dimension in range(len(rows[0].scores)):
        ordered = sorted(
            rows, key=lambda s: (-s.scores[dimension], s.changes, s.price, len(s.carried))
        )
        for cap in [*range(max_swaps + 1), 11]:
            first = next((s for s in ordered if s.changes <= cap), None)
            if first is not None:
                selected[id(first)] = first
    ordered = sorted(rows, key=lambda s: (-s.scores[0], s.changes, s.price, len(s.carried)))
    # Leave room for assignments with spare budget or more shared gear.
    cheapest = sorted(rows, key=lambda s: (s.price, len(s.carried), s.changes, -s.scores[0]))
    lightest = sorted(
        rows, key=lambda s: (len(s.carried) - s.smallest, s.changes, s.price, -s.scores[0])
    )
    for row in cheapest[: width // 8] + lightest[: width // 8]:
        selected[id(row)] = row
    for row in ordered:
        if len(selected) >= width:
            break
        selected[id(row)] = row
    return list(selected.values())


def _extensions(
    enabled: bool, carried: frozenset[int], options: list[Gear], smallest: int, capacity: int
) -> Iterable[int]:
    if not enabled:
        return range(len(options))
    from tracker.gear.native._stages import pvp_extensions

    packed = array("q", (gear.get(slot, 0) for gear in options for slot in SLOT_NAMES))
    view = memoryview(packed).cast("B").cast("q", (len(options), len(SLOT_NAMES)))
    matches: list[int] = pvp_extensions(array("q", carried), view, smallest, capacity)
    return matches


def _changes(tank: Gear, gear: Gear, items: Mapping[int, Any]) -> int:
    # If a shield alone replaces a two-hander (or vice versa), both transitions
    # displace the second slot automatically. All other pairs need the full
    # differing-slot count in at least one direction. Final checks use BFS.
    changed = sum(tank.get(s) != gear.get(s) for s in SLOT_NAMES)
    for a, b in ((tank, gear), (gear, tank)):
        if "weapon" in a and items[a["weapon"]].two_handed and "shield" in b and "weapon" not in b:
            return changed - 1
    return changed


def _transition_planner(
    items: Mapping[int, Any], capacity: int, enabled: bool, cancelled: Callable[[], bool] | None
) -> Callable[[Assignment, int], list[dict[str, Any]] | None]:
    solver = solve_transition
    if enabled:
        from tracker.gear.native._stages import solve_transition as native_solve

        def solver(problem: TransitionProblem, items: Mapping[int, Any]) -> dict[str, Any] | None:
            result: dict[str, Any] | None = native_solve(problem, items, cancelled=cancelled)
            return result

    @lru_cache(maxsize=8192)
    def pair(a: Identity, b: Identity, count: int) -> dict[str, Any] | None:
        source, destination = dict(a), dict(b)
        ids = set(source.values()) | set(destination.values())
        # Unrelated items are always in inventory. Only their count matters.
        carried = ids.union(range(-1, -1 - (count - len(ids)), -1))
        return solver(
            prepare_transition(source, destination, carried=carried, capacity=capacity), items
        )

    def plan(assignment: Assignment, count: int) -> list[dict[str, Any]] | None:
        tank = _key(assignment["tank"])
        result = []
        for role, gear in assignment.items():
            if role == "tank":
                continue
            attack = _key(gear)
            for a, b, src, dst in ((tank, attack, "tank", role), (attack, tank, role, "tank")):
                edge = pair(a, b, count)
                # Final gate for both initial search and coordinated refinement.
                if edge is None or any(a["operation"] != "equip" for a in edge["actions"]):
                    return None
                result.append(dict(edge, from_role=src, to_role=dst))
        return result

    return plan


def search(
    pools: dict[str, list[Gear]],
    items: Mapping[int, Any],
    request: Any,
    cost: Callable[[set[int]], int | None],
    rank: Callable[[Assignment], tuple[float, ...]],
    offer: Callable[[Assignment, list[dict[str, Any]], int], None],
    cancelled: Callable[[], bool] | None,
    valid: Validator | None = None,
) -> dict[str, Any]:
    if "tank" not in pools or not 2 <= len(pools) <= 5:
        raise ValueError("PvP requires a tank and one to four attack roles")

    def check() -> None:
        if cancelled and cancelled():
            raise ValueError("optimization_cancelled")

    check()
    if not all(pools.values()):
        return {"expanded": 0, "offered": 0, "beam_trimmed": False, "native": False}
    capacity = 28 - request.reserved_supply_slots
    thorough = request.optimization_mode == "thorough"
    width = 256 if thorough else 64
    enabled = native.active()
    if enabled:
        try:
            from tracker.gear.native._stages import pvp_extensions

            if not callable(pvp_extensions):
                raise ImportError
        except ImportError as exc:
            if native.required():
                raise native.NativeSearchUnavailable("PvP native stages unavailable") from exc
            enabled = False
    plan = _transition_planner(items, capacity, enabled, cancelled)
    roles = [role for role in pools if role != "tank"]
    if "ko" in getattr(request, "objectives", {}):
        opener = (
            request.opener
            if request.opener != "weighted"
            else max((r for r in roles if r != "spec"), key=lambda r: request.roles[r].weight)
        )
        roles = [opener, "spec", *(r for r in roles if r not in (opener, "spec"))]
    seeds = 4 if thorough else 2
    tanks = _variants("tank", pools["tank"], [g for r in roles for g in pools[r][:1]], valid, seeds)
    if valid:
        # A ranged switch may require the tank to keep ammunition equipped.
        # Preserve all existing tank slots when introducing these shared items.
        shared = {_key(t): t for t in tanks}
        for t in pools["tank"]:
            for role in roles:
                for attack in pools[role][:seeds]:
                    completed = _carry_forward(attack, t, items)
                    if completed != t and valid("tank", completed):
                        shared[_key(completed)] = completed
        tanks = list(shared.values())

    @lru_cache(maxsize=512)
    def variants(role: str, tank: Identity) -> list[Gear]:
        check()
        candidates = _variants(role, pools[role], [dict(tank)], valid, seeds)
        return _switch_options(role, dict(tank), candidates, items, valid)

    tanks = [t for t in tanks if all(variants(r, _key(t)) for r in roles)]

    rows = [State({}, frozenset(), 11, 0, 0, ())]
    expanded = offered = 0
    trimmed = False
    # Small products are enumerated exactly, including low-swap alternatives.
    combinations = 0
    for t in tanks:
        combinations += prod(len(variants(role, _key(t))) for role in roles)
        if combinations > 10000:
            break
    small = combinations <= 10000
    for role in ["tank", *roles]:
        next_rows = []
        for state in rows:
            check()
            tank = state.assignment.get("tank")
            options = tanks if tank is None else variants(role, _key(tank))
            if not options:
                continue
            indices = _extensions(enabled, state.carried, options, state.smallest, capacity)
            for index in indices:
                expanded += 1
                if expanded % 128 == 0:
                    check()
                gear = options[index]
                carried = state.carried.union(gear.values())
                smallest = min(state.smallest, len(gear))
                if len(carried) - smallest > capacity:
                    continue
                price = cost(set(carried))
                if price is None or price > request.budget_gp:
                    continue
                assignment = {**state.assignment, role: gear}
                if role == roles[-1]:
                    edges = plan(assignment, len(carried))
                    if edges is not None:
                        offer(assignment, edges, price)
                        offered += 1
                else:
                    scores = rank(assignment)
                    if scores:
                        changes = _changes(tank, gear, items) if tank is not None else 0
                        next_rows.append(
                            State(
                                assignment,
                                carried,
                                smallest,
                                max(state.changes, changes),
                                price,
                                scores,
                            )
                        )
        rows = next_rows if small else _retain(next_rows, width, request.max_swaps)
        trimmed |= len(rows) < len(next_rows)
    native.record("pvp_joint_search", roles=len(pools), enabled=enabled)
    return {"expanded": expanded, "offered": offered, "beam_trimmed": trimmed, "native": enabled}
