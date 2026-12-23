"""Staff attack selection and exact equipment dependencies for bounded search."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import TYPE_CHECKING

from tracker.content.schema import ItemSlot
from tracker.gear.models import CombatTarget, EquipmentDefinition
from tracker.gear.staff_reviews import DEAD_STAVES, HARMONISED, SMOKE_STAVES, TWINFLAME
from tracker.gear.staff_reviews import FORMS as STAFF_FORMS

# The generic untradeable toggle cannot supply an assembled, decorated or
# degraded copy for free. Charged Toxic has a separate market preparation.
EXACT_FORMS = frozenset(
    i
    for i, form in STAFF_FORMS.items()
    if not form.tradeable and i not in {2415, 2416, 2417, 8841, 9013, 21276, 12904}
)

if TYPE_CHECKING:
    from tracker.gear.optimizer import RoleConfig, _Search


def substituted_spell(
    weapon: EquipmentDefinition | None,
    spell: str,
    target: CombatTarget | None,
    levels: Mapping[str, int],
) -> bool:
    """Only enumerate actual casts. The matching spell has its own filtered option.

    PvM autocast assumes rune availability. A substituted spell outside the
    allowlist cannot be activated by selecting a different element instead.
    """
    if weapon is None or weapon.id != TWINFLAME or not target or not target.weakness_percent:
        return False
    from tracker.gear.combat import ELEMENTAL_SPELLS

    if spell not in ELEMENTAL_SPELLS or not target.weakness_element:
        return False
    element = "wind" if target.weakness_element == "air" else target.weakness_element
    actual = f"{element}_{spell.split('_')[1]}"
    return actual != spell and levels.get("magic", 0) >= ELEMENTAL_SPELLS[actual][0]


def ahrim_seed(search: _Search, roles: tuple[RoleConfig, ...]) -> dict[str, int]:
    """Seed one complete, lock-compatible set before scoring isolated slots."""
    if not any(role.style == "magic" for role in roles):
        return {}
    from tracker.gear.staff_combat import AHRIM_SLOTS

    locks = [{**search.request.locks, **role.locks} for role in roles]
    result: dict[str, int] = {}
    for slot, forms in AHRIM_SLOTS.items():
        available = [
            i for i in forms if i in search.eligible and all(row.get(slot, i) == i for row in locks)
        ]
        if not available:
            return {}
        result[slot] = min(available, key=search.budget_item_rank)
    return result


def staff_candidates(search: _Search, slot: ItemSlot, ordered: Sequence[int]) -> list[int]:
    if not any(role.style == "magic" for role in search.request.roles):
        return []
    from tracker.gear.running_costs import STAFF_RUNES
    from tracker.gear.staff_combat import AHRIM_SLOTS

    protected = AHRIM_SLOTS.get(slot, frozenset())
    if slot == "head" and 12904 in search.eligible:
        protected = protected | {12931}
    if slot == "weapon":
        protected = protected | SMOKE_STAVES | {HARMONISED, 12904, 21006}
        if search.request.wilderness or any(
            goal.kind == "gp_per_damage" for goal in search.request.objectives or ()
        ):
            protected = protected.union(STAFF_RUNES, DEAD_STAVES)
    return [i for i in ordered if i in protected]
