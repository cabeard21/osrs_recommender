"""Tank-centred PvP search. Preference and dominance have separate meanings."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from itertools import product
from typing import Annotated, Any, Literal

from pydantic import Field, model_validator

from tracker.accounts.snapshot import AccountSnapshot
from tracker.content.schema import ItemSlot
from tracker.gear.defensive_rolls import STYLES, raw_player_defence_rolls
from tracker.gear.models import EquipmentDefinition, GearModel
from tracker.gear.potions import PotionPolicy, boosted_levels
from tracker.gear.prayers import PrayerPolicy, effects, setups
from tracker.gear.progress import NULL_REPORTER, StageReporter
from tracker.gear.pvp_combat import Attack, Outcome, bonuses, evaluate
from tracker.gear.pvp_targets import PlayerTargetDistribution, ResolvedTarget, resolve_targets

Metrics = dict[str, float]
Assignment = dict[str, dict[str, int]]
Row = dict[str, Any]
Vector = tuple[float, ...]

MODEL_VERSION = "pvp-tribrid-v2"
REGULAR: tuple[Literal["melee", "ranged", "magic"], ...] = ("melee", "ranged", "magic")
Weight = Annotated[float, Field(ge=0, le=1000000, allow_inf_nan=False, strict=True)]
Item = Annotated[int, Field(gt=0, strict=True)]
RoleName = Literal["tank", "melee", "ranged", "magic", "spec"]


class PvpRole(GearModel):
    locks: dict[ItemSlot, Item | None] = Field(default_factory=dict)
    weight: Weight = 1
    defence_weight: Weight | None = None
    prayers: tuple[str, ...] = ()


def defence_group(key: str) -> tuple[str, list[str]]:
    prefix, method, styles = key.split(":")
    names = styles.split("+")
    if (
        prefix != "defence_roll"
        or method not in ("minimum", "mean")
        or not set(names) <= set(STYLES)
        or len(set(names)) != len(names)
    ):
        raise ValueError("Invalid defence roll group")
    return method, names


class PvpRequest(PlayerTargetDistribution):
    expected_snapshot_id: str = Field(min_length=1, max_length=128)
    roles: dict[RoleName, PvpRole]
    locks: dict[ItemSlot, Item | None] = Field(default_factory=dict)
    mode: Literal["owned", "usable", "future"] = "usable"
    budget_gp: int = Field(default=0, ge=0, strict=True)
    include_untradeables: bool = False
    assumed_item_ids: tuple[Item, ...] = Field(default=(), max_length=500)
    excluded_item_ids: tuple[Item, ...] = Field(default=(), max_length=500)
    optimization_mode: Literal["fast", "thorough"] = "fast"
    max_swaps: int = Field(default=4, ge=0, le=12, strict=True)
    reserved_supply_slots: int = Field(default=18, ge=0, le=28, strict=True)
    spell: str = Field(default="ice_barrage", max_length=40)
    freeze_spell: Literal["ice_barrage", "ice_blitz", "ice_burst", "ice_rush"] = "ice_barrage"
    energy: int = Field(default=100, ge=0, le=100, strict=True)
    ko_hp: int = Field(default=60, ge=1, le=99, strict=True)
    opener: Literal["weighted", "melee", "ranged", "magic"] = "weighted"
    tank_share: float = Field(default=1, ge=0, le=1, strict=True)
    objectives: dict[str, Weight] = Field(max_length=64)
    potions: tuple[str, ...] = ()

    @model_validator(mode="after")
    def check(self) -> PvpRequest:
        if "tank" not in self.roles or not any(
            self.roles[r].weight for r in REGULAR if r in self.roles
        ):
            raise ValueError("Enable tank and at least one weighted regular attack")
        if self.opener != "weighted" and self.opener not in self.roles:
            raise ValueError("Enable the selected opener")
        if not any(self.objectives.values()):
            raise ValueError("Choose a positive objective weight")
        allowed = {"dps", "accuracy", "prayer"}
        if "spec" in self.roles:
            allowed.update(("spec_max", "spec_damage", "ko"))
        if "magic" in self.roles:
            allowed.add("freeze")
        for r, role in self.roles.items():
            if r in REGULAR:
                allowed.update((r + "_dps", r + "_accuracy"))
            PrayerPolicy(mode="fixed", selected_ids=role.prayers)
            for slot, item in role.locks.items():
                if self.locks.get(slot, item) != item:
                    raise ValueError("Conflicting role and global locks")
            if set((self.locks | role.locks).values()).intersection(self.excluded_item_ids):
                raise ValueError("A locked item is excluded")
        for key in self.objectives.keys() - allowed:
            if not key.startswith("defence_roll:"):
                raise ValueError(f"Unavailable objective {key} for selected roles")
            defence_group(key)
        PotionPolicy(mode="fixed", selected_ids=self.potions)
        defence_weights(self)
        return self


def regular_weights(req: PvpRequest) -> Metrics:
    raw = {r: req.roles[r].weight for r in REGULAR if r in req.roles}
    return {r: w / sum(raw.values()) for r, w in raw.items()}


def defence_weights(req: PvpRequest) -> Metrics:
    raw = {
        r: role.defence_weight
        if role.defence_weight is not None
        else role.weight
        if r in REGULAR
        else 0
        for r, role in req.roles.items()
        if r != "tank"
    }
    if req.tank_share < 1 and not sum(raw.values()):
        raise ValueError("Set a positive attack defence weight")
    return {
        "tank": req.tank_share,
        **{r: w / (sum(raw.values()) or 1) * (1 - req.tank_share) for r, w in raw.items()},
    }


def preference(values: Metrics, refs: Metrics, weights: Metrics) -> float:
    total = sum(w for k, w in weights.items() if refs[k] > 0)
    return (
        100
        * sum(w * (values[k] / refs[k]) for k, w in weights.items() if refs[k] > 0)
        / (total or 1)
    )


def combo_probability(first: Vector, second: Vector, hp: int) -> float:
    return sum(p * sum(second[max(0, hp - i) :]) for i, p in enumerate(first))


class Frontier:
    def __init__(self) -> None:
        self.rows: dict[Vector, Any] = {}
        self.ties: dict[Vector, tuple[Any, ...]] = {}

    def offer(self, vector: Vector, tie: tuple[Any, ...], row: Any) -> None:
        if vector in self.rows:
            if self.ties[vector] <= tie:
                return
        else:
            remove = []
            for other in self.rows:
                if all(x >= y for x, y in zip(other, vector, strict=True)):
                    return
                if all(x >= y for x, y in zip(vector, other, strict=True)):
                    remove.append(other)
            for key in remove:
                del self.rows[key], self.ties[key]
        self.rows[vector] = row
        self.ties[vector] = tie


@dataclass(frozen=True, eq=False, slots=True)
class Choice:
    equipment: dict[str, int]
    attack: Attack | None
    stance: str
    rolls: dict[str, int]
    prayer: int
    metrics: Metrics
    matchups: list[Row]


def matchup(t: ResolvedTarget, o: Outcome, ticks: int) -> Row:
    damage = sum(i * p for i, p in enumerate(o.damage))
    return {
        "name": t.name,
        "weight": t.weight,
        "accuracy": o.accuracy,
        "freeze": o.freeze,
        "damage": damage,
        "dps": damage / (0.6 * ticks) if ticks else 0,
        "max_hit": len(o.damage) - 1,
    }


def better_option(other: Choice, candidate: Choice, earlier: bool) -> bool:
    assert other.attack and candidate.attack
    if other.attack.ticks > candidate.attack.ticks:
        return False
    better = other.attack.ticks < candidate.attack.ticks
    for a, b in zip(other.attack.outcomes, candidate.attack.outcomes, strict=True):
        if a.accuracy < b.accuracy:
            return False
        # Check actual survival probabilities including per-hit rounding.
        if a.damage != b.damage:
            if len(a.damage) < len(b.damage):
                return False
            left, right = sum(a.damage[len(b.damage) :]), 0.0
            for x, y in zip(
                reversed(a.damage[1 : len(b.damage)]), reversed(b.damage[1:]), strict=True
            ):
                left += x
                right += y
                if left < right:
                    return False
            better |= any(x != y for x, y in zip(a.damage[1:], b.damage[1:], strict=False)) or len(
                a.damage
            ) > len(b.damage)
        better |= a.accuracy > b.accuracy
    return earlier or better


class Evaluator:
    def __init__(
        self, req: PvpRequest, snapshot: AccountSnapshot, items: Mapping[int, EquipmentDefinition]
    ) -> None:
        self.req = req
        self.items = items
        self.reg = regular_weights(req)
        self.dw = defence_weights(req)
        self.openers = self.reg if req.opener == "weighted" else {req.opener: 1}
        self.targets = resolve_targets(req, items)
        self.groups = {k: defence_group(k) for k in req.objectives if k.startswith("defence_roll:")}
        base = {k: v.level for k, v in snapshot.skills.items()}
        needed = (
            {"defence", "magic"}
            | ({"attack", "strength"} if "melee" in req.roles or "spec" in req.roles else set())
            | ({"ranged"} if "ranged" in req.roles or "spec" in req.roles else set())
        )
        if not all(base.get(k) for k in needed):
            raise ValueError("Synchronize combat skills before PvP optimization")
        self.levels = boosted_levels(base, req.potions)
        self.prayers: dict[str, Any] = {
            r: effects(
                setups(PrayerPolicy(mode="fixed", selected_ids=role.prayers), snapshot, base)[0]
            )
            for r, role in req.roles.items()
        }
        self.options = lru_cache(4096)(self._options)
        self.combo = lru_cache(16384)(self._combo)
        # Stable provisional units until feasible joint references exist.
        self.refs = {
            k: 25000.0
            if k in self.groups
            else 30.0
            if k == "prayer"
            else 5.0
            if k.endswith("dps")
            else 60.0
            if k == "spec_max"
            else 30.0
            if k == "spec_damage"
            else 0.2
            if k == "ko"
            else 1.0
            for k in req.objectives
        }
        self.archives = {limit: Frontier() for limit in (*range(req.max_swaps + 1), None)}

    def _options(self, r: str, key: tuple[tuple[str, int], ...]) -> tuple[Choice, ...]:
        equipment = dict(key)
        gear = {s: self.items[i] for s, i in key}
        b = bonuses(gear)
        actions = (
            evaluate(
                r,
                gear,
                self.levels,
                self.prayers[r],
                self.targets,
                self.req.spell,
                self.req.freeze_spell if "freeze" in self.req.objectives else "",
                self.req.energy,
            )
            if r != "tank"
            else (None,)
        )
        choices = []
        for a in actions:
            stance = (
                a.stance
                if a
                else (
                    "defensive"
                    if any(
                        s == "defensive"
                        for _, s in getattr(gear.get("weapon"), "attack_profiles", ())
                    )
                    else "accurate"
                )
            )
            rolls = {
                s: int(v or 0)
                for s, v in raw_player_defence_rolls(
                    self.levels, b, stance, self.prayers[r]
                ).items()
            }
            rows = (
                [
                    matchup(t, o, a.ticks if r != "spec" else 0)
                    for t, o in zip(self.targets, a.outcomes, strict=True)
                ]
                if a
                else []
            )
            metrics = {
                k: sum(row["weight"] * row[k] for row in rows)
                for k in ("dps", "accuracy", "freeze", "damage", "max_hit")
            }
            choices.append(Choice(equipment, a, stance, rolls, b.prayer, metrics, rows))
        # With zero defensive share, discard only per-opponent stochastic
        # dominance for this identical set. This also preserves combo chances.
        if not self.dw[r] and len(choices) > 1:
            return tuple(
                c
                for i, c in enumerate(choices)
                if not any(
                    j != i and better_option(other, c, j < i) for j, other in enumerate(choices)
                )
            )
        return tuple(choices)

    def _combo(self, a: Choice, b: Choice, hp: int) -> Vector:
        assert a.attack and b.attack
        return tuple(
            combo_probability(x.damage, y.damage, hp)
            for x, y in zip(a.attack.outcomes, b.attack.outcomes, strict=True)
        )

    def chances(self, choices: dict[str, Choice], hp: int) -> list[float]:
        result = [0.0] * len(self.targets)
        if "spec" in choices:
            for r, w in self.openers.items():
                if r in choices and w:
                    probabilities = self.combo(choices[r], choices["spec"], hp)
                    result = [x + w * y for x, y in zip(result, probabilities, strict=True)]
        return result

    def ko(self, choices: dict[str, Choice], hp: int) -> float:
        return sum(
            t.weight * p for t, p in zip(self.targets, self.chances(choices, hp), strict=True)
        )

    def metrics(self, choices: dict[str, Choice]) -> Metrics:
        values = dict.fromkeys(self.req.objectives, 0.0)
        values["dps"] = values["accuracy"] = 0.0
        for r, c in choices.items():
            if r in REGULAR:
                for k in ("dps", "accuracy"):
                    values[r + "_" + k] = c.metrics[k]
                    values[k] += self.reg[r] * c.metrics[k]
            if r == "magic":
                values["freeze"] = c.metrics["freeze"]
            if r == "spec":
                values["spec_damage"] = c.metrics["damage"]
                values["spec_max"] = c.metrics["max_hit"]
            if "prayer" in values:
                values["prayer"] += self.dw[r] * c.prayer
            for k, (method, styles) in self.groups.items():
                nums = [c.rolls[s] for s in styles]
                values[k] += self.dw[r] * (
                    min(nums) if method == "minimum" else sum(nums) / len(nums)
                )
        if "ko" in values:
            values["ko"] = self.ko(choices, self.req.ko_hp)
        return values

    def variants(self, assignment: Assignment) -> Iterator[tuple[dict[str, Choice], Metrics]]:
        pools = [self.options(r, tuple(sorted(eq.items()))) for r, eq in assignment.items()]
        for options in product(*pools):
            choices = dict(zip(assignment, options, strict=True))
            yield choices, self.metrics(choices)

    def rank(self, assignment: Assignment) -> Vector:
        best: Vector = ()
        for choices, values in self.variants(assignment):
            vector = tuple(values[k] for k in self.req.objectives)
            score = preference(values, self.refs, self.req.objectives)
            burst: Vector = ()
            if "ko" in self.req.objectives:
                burst = tuple(
                    sum(c.metrics[k] for c in choices.values()) for k in ("max_hit", "damage")
                )
            row = (score, *vector, values["dps"], values.get("spec_damage", 0), *burst)
            best = tuple(map(max, best, row)) if best else row
        return best

    def offer(self, assignment: Assignment, transitions: list[Row], price: int) -> None:
        actions = [t["action_count"] for t in transitions]
        maximum = max(actions)
        peak = max(t["max_gear_inventory_slots"] for t in transitions)
        for choices, values in self.variants(assignment):
            identity = [
                (r, sorted(c.equipment.items()), c.attack.name if c.attack else "", c.stance)
                for r, c in sorted(choices.items())
            ]
            key = sha256(json.dumps(identity).encode()).hexdigest()[:24]
            tie = (maximum, sum(actions), price, key)
            metrics = {k: values[k] for k in self.req.objectives}
            row = {
                "id": key,
                "score": values["dps"],
                "objective_values": metrics,
                "choices": choices,
                "transitions": transitions,
                "purchase_cost_gp": price,
                "maximum_actions": maximum,
                "max_gear_inventory_slots": peak,
            }
            for cap, archive in self.archives.items():
                if cap is None or maximum <= cap:
                    archive.offer(tuple(metrics.values()), tie, row)

    def report(self, row: Row, refs: Metrics) -> Row:
        choices = row["choices"]
        return {
            **{k: v for k, v in row.items() if k != "choices"},
            "aggregate_score": preference(row["objective_values"], refs, self.req.objectives),
            "loadouts": {
                r: {
                    "equipment": c.equipment,
                    "attack": c.attack.name if c.attack else "Tank",
                    "stance": c.stance,
                    "rolls": c.rolls,
                    "energy": c.attack.energy if c.attack else 0,
                    "matchups": c.matchups,
                }
                for r in ("tank", *REGULAR, "spec")
                if (c := choices.get(r)) is not None
            },
            "ko_curve": [self.ko(choices, h) for h in range(1, 100)] if "spec" in choices else [],
            "ko_by_target": self.chances(choices, self.req.ko_hp),
        }

    def publish(self, cancelled: Callable[[], bool]) -> tuple[list[Row], Metrics]:
        refs = {
            k: max(
                (row["objective_values"][k] for row in self.archives[None].rows.values()), default=0
            )
            for k in self.req.objectives
        }
        cache = {}
        frontiers = []
        for limit, archive in self.archives.items():
            points = []
            for vector, row in archive.rows.items():
                if cancelled():
                    raise ValueError("optimization_cancelled")
                if row["id"] not in cache:
                    cache[row["id"]] = self.report(row, refs)
                points.append((cache[row["id"]], archive.ties[vector]))
            points.sort(key=lambda x: (-x[0]["aggregate_score"], x[1]))
            frontiers.append({"limit": limit, "points": [p for p, _ in points]})
        return frontiers, refs


def optimize_pvp(
    body: PvpRequest,
    snapshot: AccountSnapshot,
    gear: Any,
    prices: Any,
    cancelled: Callable[[], bool],
    reporter: StageReporter = NULL_REPORTER,
) -> Row:
    from tracker.gear.pvp_pools import build_pools, reviewed_items
    from tracker.gear.pvp_search import search

    reporter.stage("preparation")
    catalog = gear.equipment_catalog()
    items = reviewed_items(catalog.items)
    engine = Evaluator(body, snapshot, items)
    reporter.stage("candidate_ranking")
    pools, cost, warnings, valid = build_pools(body, snapshot, gear, prices, engine.rank, cancelled)
    reporter.stage("gear_search")
    diagnostics = search(pools, items, body, cost, engine.rank, engine.offer, cancelled, valid)
    reporter.stage("refinement")
    if diagnostics["beam_trimmed"]:
        diagnostics["refined"] = refine(
            engine, pools, cost, valid, cancelled, diagnostics["native"]
        )
    diagnostics["pool_sizes"] = {role: len(pool) for role, pool in pools.items()}
    reporter.stage("frontiers")
    frontiers, refs = engine.publish(cancelled)
    reporter.finish()
    scenario = body.model_dump(mode="json")
    fingerprint = sha256(
        json.dumps([MODEL_VERSION, catalog.revision, scenario], sort_keys=True).encode()
    ).hexdigest()
    used = {
        i
        for f in frontiers
        for p in f["points"]
        for row in p["loadouts"].values()
        for i in row["equipment"].values()
    }
    return {
        "frontiers": frontiers,
        "references": refs,
        "warnings": [
            *warnings,
            *[f"No positive value found for {k}" for k, v in refs.items() if v <= 0],
        ],
        "diagnostics": diagnostics,
        "scenario": scenario,
        "model_version": MODEL_VERSION,
        "fingerprint": fingerprint,
        "names": {i: items[i].name for i in used},
        "inventory_form_ids": {
            i: items[i].inventory_form_id for i in used if items[i].inventory_form_id is not None
        },
    }


def refine(
    engine: Evaluator,
    pools: dict[str, list[dict[str, int]]],
    cost: Callable[[set[int]], int],
    valid: Callable[[str, dict[str, int]], bool],
    cancelled: Callable[[], bool],
    native: bool,
) -> int:
    """Revisit the best feasible solutions using complete-run reference scales."""
    from tracker.gear.pvp_search import _mix, _transition_planner

    rows = list(engine.archives[None].rows.values())
    if not rows:
        return 0
    weights = engine.req.objectives
    refs = {k: max(row["objective_values"][k] for row in rows) for k in weights}
    seeds = {}
    for archive in engine.archives.values():
        if archive.rows:
            winner = max(
                archive.rows.values(),
                key=lambda row: preference(row["objective_values"], refs, weights),
            )
            seeds[winner["id"]] = winner
    for k in weights:
        winner = max(rows, key=lambda row: row["objective_values"][k])
        seeds[winner["id"]] = winner
    plan = _transition_planner(
        engine.items, 28 - engine.req.reserved_supply_slots, native, cancelled
    )
    seen = set()
    count = 0
    for seed in seeds.values():
        sets = {r: c.equipment for r, c in seed["choices"].items()}
        for r, pool in pools.items():
            for other in pool[: 4 if engine.req.optimization_mode == "thorough" else 2]:
                for replacement in _mix(sets[r], other):
                    if cancelled():
                        raise ValueError("optimization_cancelled")
                    if not valid(r, replacement):
                        continue
                    changes = {
                        s
                        for s in sets[r].keys() | replacement.keys()
                        if sets[r].get(s) != replacement.get(s)
                    }
                    # Keep sharing where a replaced slot had been common.
                    joint = {
                        name: {
                            s: i
                            for s, i in {
                                **eq,
                                **{
                                    s: replacement.get(s)
                                    for s in changes
                                    if eq.get(s) == sets[r].get(s)
                                },
                            }.items()
                            if i is not None
                        }
                        for name, eq in sets.items()
                    }
                    for assignment in ({**sets, r: replacement}, joint):
                        key = tuple(
                            (name, tuple(sorted(eq.items()))) for name, eq in assignment.items()
                        )
                        if key in seen or not all(
                            valid(name, eq) for name, eq in assignment.items()
                        ):
                            continue
                        seen.add(key)
                        ids = {i for eq in assignment.values() for i in eq.values()}
                        price = cost(ids)
                        if price > engine.req.budget_gp:
                            continue
                        edges = plan(assignment, len(ids))
                        if edges is not None:
                            engine.offer(assignment, edges, price)
                            count += 1
    return count
