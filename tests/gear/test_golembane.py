from dataclasses import replace
from types import SimpleNamespace

import pytest

from tests.gear.test_optimizer import NOW
from tests.gear.test_scoring_options import context
from tracker.accounts.snapshot import ObservedItemFact
from tracker.content.loader import load_content
from tracker.domain.types import Container, SkillState, Source
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import evaluate_loadout, evaluate_prepared_score
from tracker.gear.facts import equipment_fact
from tracker.gear.models import CombatTarget, EquipmentBonuses, EquipmentDefinition
from tracker.gear.optimizer import RoleConfig
from tracker.gear.scoring import prepare_equipment

LEVELS = dict.fromkeys(("attack", "strength", "defence"), 99)
MASK = EquipmentDefinition(id=11865, name="Slayer helmet", slot="head", slayer_bonus="all")


@pytest.mark.parametrize("item_id,percent", [(21742, 30), (25641, 15), (25643, 15), (1, 0)])
@pytest.mark.parametrize("golem", [False, True])
@pytest.mark.parametrize("on_task", [False, True])
def test_golembane_rolls_and_damage(item_id, percent, golem, on_task):
    weapon = EquipmentDefinition(
        id=item_id,
        name="Fixture",
        slot="weapon",
        attack_speed=4,
        attack_styles=("crush",),
        bonuses=EquipmentBonuses(crush=31, melee_strength=107),
    )
    role = SimpleNamespace(
        style="crush",
        stance="accurate",
        on_slayer_task=on_task,
        target=CombatTarget(
            defence_level=175,
            bonuses={"crush": 40},
            traits=("golem",) if golem else (),
        ),
    )
    loadout = {"head": MASK, "weapon": weapon}
    result = evaluate_loadout(loadout, role, LEVELS)
    multiplier = 100 + (percent if golem else 0)
    # A base max of 29 distinguishes rounding after Slayer from the reverse order.
    attack = (12_191 if on_task else 10_450) * multiplier // 100
    maximum = (33 if on_task else 29) * multiplier // 100
    accuracy = attack / (2 * (19_136 + 1))
    dps = accuracy * (maximum / 2 + 1 / (maximum + 1)) / (4 * 0.6)
    assert result.attack_roll == attack
    assert result.max_hit == maximum
    assert result.dps == pytest.approx(dps)
    prepared = evaluate_prepared_score(prepare_equipment(loadout), role, LEVELS)
    assert prepared.dps == pytest.approx(dps)
    report = result.golembane_bonus
    if golem and percent:
        assert report.model_dump() == {
            "item_id": item_id,
            "accuracy_percent": percent,
            "damage_percent": percent,
        }
    else:
        assert report is None


@pytest.mark.parametrize("item_id,tradeable", [(21742, True), (25641, False), (25643, False)])
def test_golembane_exact_catalog_form(item_id, tradeable):
    item = load_catalog(load_content()).items[item_id]
    assert item.requirements_complete
    assert item.tradeable is tradeable
    assert not item.unsupported_effects
    assert item.attack_profiles == (
        ("crush", "accurate"),
        ("crush", "aggressive"),
        ("crush", "defensive"),
    )


@pytest.mark.parametrize(
    "attack,strength,wear_statuses",
    [
        (39, 50, ("unsatisfied", "unsatisfied", "unsatisfied")),
        (40, 50, ("unsatisfied", "satisfied", "satisfied")),
        (50, 49, ("unsatisfied", "satisfied", "satisfied")),
        (50, 50, ("satisfied", "satisfied", "satisfied")),
    ],
)
def test_golembane_eligibility_and_exact_ownership(attack, strength, wear_statuses):
    content = load_content()
    catalog = load_catalog(content)
    snapshot, _, _, _ = context(RoleConfig(id="melee", style="crush"))
    snapshot = replace(
        snapshot,
        skills={
            "attack": SkillState(attack, None, Source.MANUAL, NOW),
            "strength": SkillState(strength, None, Source.MANUAL, NOW),
        },
        observed_items={
            (25643, Container.BANK): ObservedItemFact(25643, Container.BANK, 1, "test", NOW)
        },
    )
    hammer, mace, locked = [
        equipment_fact(snapshot, catalog.items[item_id], content, {}, NOW)
        for item_id in (21742, 25641, 25643)
    ]
    assert tuple(fact["wear"]["status"] for fact in (hammer, mace, locked)) == wear_statuses
    assert mace["planning_ownership"]["status"] != "owned"
    assert locked["planning_ownership"]["status"] == "owned"
    assert (hammer["acquisition"], mace["acquisition"], locked["acquisition"]) == (
        "tradeable",
        "untradeable",
        "untradeable",
    )
