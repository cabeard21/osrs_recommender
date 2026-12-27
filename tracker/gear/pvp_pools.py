"""Equipment access and bounded, multi-objective candidate beams for PvP."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator, Mapping
from datetime import UTC, datetime
from functools import lru_cache
from typing import Any

from tracker.accounts.snapshot import AccountSnapshot
from tracker.content.requirements import AllOf, QuestLeaf, SkillLeaf
from tracker.gear.combat import ANCIENT_SPELLS, ELEMENTAL_SPELLS, IBAN_STAVES
from tracker.gear.combat_options import enumerate_combat_options
from tracker.gear.crystal import FORMS as CRYSTAL_FORMS
from tracker.gear.evaluation import item_problems, purchase_cost
from tracker.gear.facts import equipment_fact
from tracker.gear.models import EquipmentDefinition
from tracker.gear.potions import boosted_levels
from tracker.gear.revenant_acquisition import copies_available, joint_sources
from tracker.gear.slayer import MAGIC_DART_STAVES
from tracker.gear.staff_combat import AHRIM_SLOTS, ahrim_set
from tracker.gear.staff_reviews import ICE_SCEPTRES, SMOKE_STAVES

# Exact physical forms only. https://oldschool.runescape.wiki/w/Dragon_dagger
# /Granite_maul, /Granite_maul_(ornate_handle), /Armadyl_godsword and /Voidwaker.
_DAGGERS = (1215, 1231, 5680, 5698)
_MAULS = (4153, 12848, 24225, 24227)
_DEFENCES = tuple("defence_" + s for s in ("stab", "slash", "crush", "magic", "ranged"))


Row = dict[str, int]
Items = Mapping[int, EquipmentDefinition]
Locks = dict[str, int | None]
Slots = dict[str, list[EquipmentDefinition]]
Cost = Callable[[set[int]], int]
Rank = Callable[[dict[str, Row]], tuple[float, ...] | None]
Valid = Callable[[str, Row], bool]
Cancelled = Callable[[], bool] | None


def reviewed_items(items: Items) -> dict[int, EquipmentDefinition]:
    def review(i: int) -> EquipmentDefinition:
        requirement: AllOf | SkillLeaf
        if i in _DAGGERS:
            requirement = AllOf(
                children=(SkillLeaf(skill="attack", level=60), QuestLeaf(quest_id="lost_city"))
            )
        elif i in _MAULS:
            requirement = AllOf(
                children=tuple(SkillLeaf(skill=s, level=50) for s in ("attack", "strength"))
            )
        else:
            requirement = SkillLeaf(skill="attack", level=75)
        return items[i].model_copy(
            update={
                "requires": requirement,
                **(
                    {
                        "attack_profiles": (
                            ("stab", "accurate"),
                            ("stab", "aggressive"),
                            ("slash", "aggressive"),
                            ("stab", "defensive"),
                        )
                    }
                    if i in _DAGGERS
                    else {}
                ),
                "requirements_complete": True,
                "tradeable": i in (*_DAGGERS, 4153, 11802, 27690),
                "unsupported_effects": (),
            }
        )

    # https://oldschool.runescape.wiki/w/Toxic_blowpipe (charged, Rune darts)
    def magic_or_pipe(i: int) -> EquipmentDefinition:
        item = items[i]
        changes = {"unsupported_effects": (), "requirements_complete": True}
        if i == 12926:
            changes["bonuses"] = item.bonuses.model_copy(update={"ranged_strength": 46})
        return item.model_copy(update=changes)

    return {
        # PvP uses its own damage model without crystal armour multipliers.
        **{i: item for i, item in items.items() if i not in CRYSTAL_FORMS},
        **{
            i: magic_or_pipe(i)
            for i in (26241, 26243, 26245, 12926)
            if i in items and items[i].requires is not None
        },
        **{i: review(i) for i in (*_DAGGERS, *_MAULS, 11802, 20368, 27690) if i in items},
    }


def _check_magic(request: Any, snapshot: AccountSnapshot) -> None:
    if "magic" not in request.roles:
        return
    spells = {request.spell} - {"powered"}
    if "freeze" in request.objectives:
        if spells and request.spell not in ANCIENT_SPELLS:
            raise ValueError("A regular spell and freeze must share the Ancient spellbook.")
        spells.add(request.freeze_spell)
    options = enumerate_combat_options(
        None,
        snapshot,
        discipline="magic",
        levels=boosted_levels(
            {s: v.level for s, v in snapshot.skills.items()}, getattr(request, "potions", ())
        ),
        include_weapon_restricted=True,
    )
    for spell in sorted(spells):
        match = next((o for o in options if o.spell == spell), None)
        if not match or not match.available:
            raise ValueError(match.reason if match else f"Unsupported PvP spell: {spell}")


def _weapon(role: str, w: EquipmentDefinition | None, request: Any) -> bool:
    from tracker.gear.pvp_combat import SPECIALS

    if role == "tank":
        return True
    if role == "magic":
        if request.spell == "powered":
            return w is not None and w.powered_attack_model in {
                "warped",
                "seas",
                "swamp",
                "sanguinesti",
                "ayak",
                "thammaron",
                "accursed",
            }
        if request.spell == "iban_blast":
            return w is not None and w.id in IBAN_STAVES
        if request.spell == "magic_dart":
            return w is not None and w.id in MAGIC_DART_STAVES
        return True
    if not w:
        return False
    if role == "spec":
        return w.id in SPECIALS and SPECIALS[w.id][1] <= request.energy
    types = {"ranged"} if role == "ranged" else {"stab", "slash", "crush"}
    return w.attack_pattern == "single" and any(style in types for style, _ in w.attack_profiles)


def _uses_ammo(role: str, w: EquipmentDefinition) -> bool:
    return role in ("ranged", "spec") and bool(w.ammo_for)


def _validity(request: Any, eligible: Items, locks: dict[str, Locks]) -> Valid:
    def valid(role: str, row: Row) -> bool:
        if any(row.get(s) != i for s, i in locks[role].items()):
            return False
        if any(i not in eligible or eligible[i].slot != s for s, i in row.items()):
            return False
        w = eligible.get(row.get("weapon", 0))
        if (w and w.two_handed and row.get("shield")) or not _weapon(role, w, request):
            return False
        if w and _uses_ammo(role, w):
            ammo = eligible.get(row.get("ammunition", 0))
            return bool(ammo and ammo.ammo_type in w.ammo_for)
        return True

    return valid


def _choices(
    role: str, rows: list[EquipmentDefinition], prices: dict[int, int], limit: int
) -> list[EquipmentDefinition]:
    if len(rows) <= limit:
        return rows
    attrs = {
        "tank": _DEFENCES,
        "melee": ("melee_strength", "slash", "stab", "crush"),
        "ranged": ("ranged_strength", "ranged"),
        "magic": ("magic_damage", "magic"),
        "spec": ("melee_strength", "ranged_strength", "slash", "crush", "ranged", "stab"),
    }[role] + ("prayer",)
    orders = [
        sorted(rows, key=lambda i: (-getattr(i.bonuses, a), prices[i.id], i.id)) for a in attrs
    ]
    orders.append(
        sorted(
            rows, key=lambda i: (-sum(getattr(i.bonuses, a) for a in _DEFENCES), prices[i.id], i.id)
        )
    )
    orders.append(sorted(rows, key=lambda i: (prices[i.id], i.id)))
    unique = dict.fromkeys(i.id for group in zip(*orders, strict=True) for i in group)
    chosen = set(list(unique)[:limit])
    return [i for i in rows if i.id in chosen]


def _retain(
    scored: list[tuple[tuple[float, ...], int, Row]], limit: int, magic_spell: str = ""
) -> list[Row]:
    if len(scored) <= limit:
        return [row for _, _, row in scored]
    orders = [
        sorted(range(len(scored)), key=lambda j: (-scored[j][0][k], scored[j][1]))
        for k in range(len(scored[0][0]))
    ]
    orders.append(sorted(range(len(scored)), key=lambda j: (scored[j][1], -scored[j][0][0])))
    selected = dict.fromkeys(group[0] for group in orders)
    if magic_spell:
        # Preserve one representative of each conditional attack through slot expansion.
        protected = SMOKE_STAVES if magic_spell in ELEMENTAL_SPELLS else ICE_SCEPTRES
        seen = set()
        for j in orders[0]:
            row = scored[j][2]
            item_id = row.get("weapon")
            if item_id in seen:
                continue
            if item_id in protected or (
                item_id in AHRIM_SLOTS["weapon"] and ahrim_set(row.values())
            ):
                selected[j] = None
                seen.add(item_id)
    # Preserve weapon alternatives even where their different distributions have equal means.
    weapons = set()
    for j in orders[0]:
        weapon = scored[j][2].get("weapon")
        if weapon not in weapons:
            selected[j] = None
            weapons.add(weapon)
        if len(weapons) >= max(3, limit // 3):
            break
    for group in zip(*orders, strict=True):
        if len(selected) >= limit:
            break
        selected.update(dict.fromkeys(group))
    return [scored[j][2] for j in list(selected)[:limit]]


def _ahrim_seed(slots: Slots, locks: Locks, prices: dict[int, int]) -> Row | None:
    pieces: Row = {}
    for slot, forms in AHRIM_SLOTS.items():
        options = [
            i.id for i in slots.get(slot, ()) if i.id in forms and locks.get(slot, i.id) == i.id
        ]
        if not options:
            return None
        pieces[slot] = min(options, key=lambda i: (prices[i], i))
    return pieces


def _seeds(
    role: str, slots: Slots, locks: Locks, request: Any, prices: dict[int, int]
) -> Iterator[Row]:
    fixed = {s: i for s, i in locks.items() if i is not None}
    if role == "magic" and (pieces := _ahrim_seed(slots, locks, prices)):
        yield {**fixed, **pieces}
    for w in [None, *slots.get("weapon", ())]:
        if not _weapon(role, w, request):
            continue
        row = {**fixed, "weapon": w.id} if w else fixed
        if w and _uses_ammo(role, w) and "ammunition" not in locks:
            for ammo in slots.get("ammunition", ()):
                if ammo.ammo_type in w.ammo_for:
                    yield {**row, "ammunition": ammo.id}
        else:
            yield row


def _beam(
    role: str,
    request: Any,
    slots: Slots,
    locks: Locks,
    valid: Valid,
    cost: Cost,
    prices: dict[int, int],
    rank: Rank,
    cancelled: Cancelled,
) -> list[Row]:
    width = 48 if request.optimization_mode == "thorough" else 20

    def prune(rows: Iterable[Row]) -> list[Row]:
        scored = []
        for n, row in enumerate(rows):
            if n % 64 == 0 and cancelled and cancelled():
                raise ValueError("optimization_cancelled")
            if not valid(role, row):
                continue
            price = cost(set(row.values()))
            if price > request.budget_gp:
                continue
            values = rank({role: row})
            if values:
                scored.append((values, price, row))
        return _retain(scored, width, request.spell if role == "magic" else "")

    beam = prune(_seeds(role, slots, locks, request, prices))
    for s in (
        "shield",
        "body",
        "legs",
        "head",
        "neck",
        "cape",
        "hands",
        "feet",
        "ring",
        "ammunition",
    ):
        if not beam or s in locks or s not in slots:
            continue
        choices = _choices(role, slots[s], prices, width)
        expanded = ({**row, s: i.id} for row in beam if s not in row for i in choices)
        beam = prune([*beam, *expanded])
    return beam


def build_pools(
    request: Any,
    snapshot: AccountSnapshot,
    gear: Any,
    prices: Any,
    rank: Rank,
    cancelled: Cancelled = None,
) -> tuple[dict[str, list[Row]], Cost, list[str], Valid]:
    _check_magic(request, snapshot)
    items = reviewed_items(gear.equipment_catalog().items)
    now = datetime.now(UTC)
    facts = {}
    eligible = {}
    slots: Slots = {}
    for i, item in sorted(items.items()):
        if cancelled and cancelled():
            raise ValueError("optimization_cancelled")
        if item.unsupported_effects or not item.requirements_complete or item.bolt_effect:
            continue
        fact = equipment_fact(
            snapshot,
            item,
            gear.content,
            prices or {},
            now,
            excluded_item_ids=request.excluded_item_ids,
        )
        facts[i] = fact
        if item_problems(i, fact, request):
            continue
        eligible[i] = item
        slots.setdefault(item.slot, []).append(item)

    @lru_cache(maxsize=16384)
    def cached_cost(ids: frozenset[int]) -> int:
        if not copies_available(joint_sources(set(ids), facts, request), facts, request):
            return int(request.budget_gp) + 1
        return purchase_cost(set(ids), facts, request)

    def cost(ids: set[int]) -> int:
        return cached_cost(frozenset(ids))

    locks: dict[str, Locks] = {}
    for role in ("tank", "melee", "ranged", "magic", "spec"):
        if role not in request.roles:
            continue
        config = request.roles[role]
        if any(s in request.locks and request.locks[s] != i for s, i in config.locks.items()):
            raise ValueError(f"{role}: conflicting global and role locks")
        locks[role] = {**request.locks, **config.locks}
        for s, key in locks[role].items():
            if key is not None and (key not in eligible or eligible[key].slot != s):
                reason = item_problems(key, facts[key], request) if key in facts else ()
                raise ValueError(f"{role}: unavailable {s} lock {key}. " + " ".join(reason))
    valid = _validity(request, eligible, locks)
    costs = {i: cost({i}) for i in eligible}
    slots = {
        s: [item for item in options if costs[item.id] <= request.budget_gp]
        for s, options in slots.items()
    }
    pools = {
        role: _beam(role, request, slots, locks[role], valid, cost, costs, rank, cancelled)
        for role in locks
    }
    warnings = [
        *(
            f"No eligible {role} equipment under the current locks, budget and combat settings."
            for role, pool in pools.items()
            if not pool
        ),
        "Reserve supplies manually. Ammo, runes, charges, poison and set effects other than "
        "Ahrim's damage proc are omitted. "
        "Enchanted bolt procs are excluded. A charged blowpipe assumes rune darts.",
    ]
    return pools, cost, warnings, valid
