"""Golembane forms survive contextual candidate pruning."""

from dataclasses import replace

import pytest

from tests.gear.test_optimizer import NOW, weapon
from tests.gear.test_scoring_options import context
from tracker.accounts.snapshot import ObservedItemFact
from tracker.content.loader import Content
from tracker.domain.types import Container
from tracker.gear import optimizer
from tracker.gear.discipline_assignments import branch_requests
from tracker.gear.models import CombatTarget
from tracker.gear.optimizer import CombatOptionFilters, RoleConfig


@pytest.mark.parametrize(
    ("disciplines", "attack_types", "retained"),
    [
        (None, ("crush",), True),
        (None, ("slash",), False),
        (("melee",), ("crush",), True),
        (("ranged",), ("crush",), False),
    ],
)
def test_reviewed_weapons_survive_a_tight_slot_cap_for_crush_on_golem(
    monkeypatch, disciplines, attack_types, retained
):
    role = RoleConfig(
        id="golem",
        style="slash",
        target=CombatTarget(traits=("golem",)),
        allowed_disciplines=disciplines,
        combat_options=CombatOptionFilters(
            attack_types=attack_types,
            stances=("accurate",),
            spells=(),
        ),
    )
    snapshot, _, _, request = context(role)
    reviewed = {21742, 25641, 25643}
    items = {
        **{item_id: weapon(item_id, "crush", 20) for item_id in reviewed},
        100: weapon(100, "crush", 200),
        101: weapon(101, "slash", 200),
    }
    snapshot = replace(
        snapshot,
        observed_items={
            (i, Container.BANK): ObservedItemFact(i, Container.BANK, 1, "test", NOW) for i in items
        },
    )
    request = request.model_copy(update={"roles": (role, RoleConfig(id="ordinary", style="slash"))})
    facts = {
        item_id: optimizer.equipment_fact(snapshot, item, Content(), {}, NOW)
        for item_id, item in items.items()
    }
    monkeypatch.setattr(optimizer, "CANDIDATES_PER_SLOT", 2)
    _, concrete_request = next(branch_requests(request))
    pool = set(
        optimizer._Search(snapshot, concrete_request, items, facts, None).candidate_pools()[
            "weapon"
        ]
    )
    assert pool.intersection(reviewed) == (reviewed if retained else set())
