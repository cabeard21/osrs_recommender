"""Ten-tile bow selection against the real catalog, including native scoring."""

from dataclasses import replace

import pytest

from tools.gear_search_quality_fixture import load_case
from tracker.accounts.snapshot import ObservedItemFact
from tracker.content.loader import load_content
from tracker.db.gear_prices import CachedPriceRecord
from tracker.domain.types import Container, SkillState, Source
from tracker.gear.catalog import EquipmentCatalog, load_catalog
from tracker.gear.models import EquipmentDefinition
from tracker.gear.native import capture
from tracker.gear.objective_store import close_result_archives
from tracker.gear.optimizer import CombatOptionFilters, OptimizationRequest, RoleConfig, optimize

COMP, LONG, SHORT, ARROW = 10284, 859, 861, 892


@pytest.fixture(scope="module")
def bows():
    case = load_case("melee_1m")
    content = load_content()
    catalog = load_catalog(content)
    subset = EquipmentCatalog(
        {i: catalog.items[i] for i in (COMP, LONG, SHORT, ARROW)}, revision=catalog.revision
    )
    return case, content, subset


def search_inputs(bows, roles, owned, quotes, budget):
    case, content, catalog = bows
    at = case.at
    snapshot = replace(
        case.snapshot,
        members=True,
        skills={k: SkillState(62, None, Source.MANUAL, at) for k in content.skills},
        observed_items={
            (i, Container.BANK): ObservedItemFact(i, Container.BANK, 1, "test", at) for i in owned
        },
    )
    prices = {
        i: CachedPriceRecord(i, gp, at, gp, at, at, "live", "test")
        for i, gp in {**quotes, ARROW: 150}.items()
    }
    request = OptimizationRequest(roles=roles, budget_gp=budget)
    return snapshot, request, catalog, content, prices, at


def distant_role(auto=False):
    return RoleConfig(
        id="far",
        style="ranged",
        stance="rapid",
        safe_spotting=True,
        minimum_attack_range=10,
        allowed_disciplines=("melee", "ranged") if auto else None,
        combat_options=CombatOptionFilters(
            attack_types=("slash", "standard"),
            stances=("aggressive", "rapid"),
            spells=(),
        ),
    )


@pytest.mark.parametrize(
    "owned, quotes, expected",
    [
        ((), {}, None),
        ((), {COMP: 1001}, None),
        ((), {COMP: 1000}, 1000),
        ((COMP,), {}, 0),
    ],
)
def test_magic_comp_purchase_budget(bows, owned, quotes, expected):
    args = search_inputs(bows, (distant_role(),), owned, quotes, 1000)
    selected = optimize(*args)["selected_solution"]
    if expected is None:
        assert selected is None
    else:
        assert selected is not None
        assert selected["purchase_cost_gp"] == expected
        far = selected["loadouts"]["far"]
        assert far["equipment"] == {"weapon": COMP, "ammunition": ARROW}
        assert far["running_cost"]["gp_per_attack"] == 150
        assert far["running_cost"]["gp_per_second"] == pytest.approx(62.5)


@pytest.mark.parametrize("mode", ["single", "auto", "multi"])
def test_ten_tile_bow_native_parity(bows, mode):
    roles = (distant_role(auto=mode == "auto"),)
    if mode == "multi":
        roles += (RoleConfig(id="near", style="ranged", stance="rapid", locks={"weapon": SHORT}),)
    args = search_inputs(bows, roles, (LONG, SHORT), {COMP: 1000}, 1000)
    flags = {
        "_execution_profile": "combined",
        "_fixed_reporting": True,
        "_factored_evaluation": True,
        "_compact_states": True,
        "_complete_frontiers": True,
        "_running_frontier": True,
    }
    reference = optimize(*args, **flags)["selected_solution"]
    with capture() as evidence:
        selected = optimize(*args, **flags, _native_search=True)["selected_solution"]
    assert reference and selected
    assert evidence.snapshot()["native_requests"] > 0
    assert evidence.snapshot()["fallback_requests"] == 0
    for role in roles:
        actual = selected["loadouts"][role.id]
        expected = reference["loadouts"][role.id]
        assert actual["equipment"] == expected["equipment"]
        assert actual["combat_option"] == expected["combat_option"]
        assert actual["performance"]["dps"] == pytest.approx(
            expected["performance"]["dps"], rel=1e-13
        )
    far = selected["loadouts"]["far"]
    assert far["equipment"] == {"weapon": COMP, "ammunition": ARROW}
    assert far["performance"]["attack_range_tiles"] == 10
    assert far["performance"]["attack_interval"] == pytest.approx(2.4)
    assert far["combat_option"]["attack_type"] == "standard"
    assert far["combat_option"]["stance"] == "rapid"
    if mode == "multi":
        near = selected["loadouts"]["near"]
        assert near["equipment"]["weapon"] == SHORT
        assert near["performance"]["attack_range_tiles"] == 7


@pytest.mark.parametrize("native", [False, True])
@pytest.mark.parametrize("vector", [False, True])
def test_cheap_short_attacks_do_not_crowd_out_bow_before_ammo(bows, native, vector):
    # More than a full beam of owned one-handed weapons paired with shields,
    # all tied at zero DPS before the search reaches the ammunition slot.
    case, content, subset = bows
    others = {
        i: EquipmentDefinition(id=i, name=f"Shield {i}", slot="shield", requirements_complete=True)
        for i in range(40000, 40020)
    }
    for i in range(800, 818):
        others[i] = EquipmentDefinition(
            id=i,
            name=f"Thrown {i}",
            slot="weapon",
            requirements_complete=True,
            attack_styles=("ranged",),
            attack_profiles=(("ranged", "rapid"),),
        )
    catalog = EquipmentCatalog({**subset.items, **others})
    role = distant_role().model_copy(
        update={
            "combat_options": CombatOptionFilters(
                attack_types=("light", "standard"), stances=("rapid",), spells=()
            )
        }
    )
    args = search_inputs((case, content, catalog), (role,), (*others, ARROW), {COMP: 1000}, 1000)
    if vector:
        request = OptimizationRequest(
            roles=(role,),
            budget_gp=1000,
            objectives=[{"kind": "gp_per_damage"}, {"kind": "prayer_bonus"}],
        )
        args = (args[0], request, *args[2:])
    result = optimize(*args, _native_search=native)
    try:
        selected = result["selected_solution"]
        assert selected is not None
        assert selected["loadouts"]["far"]["equipment"]["weapon"] == COMP
        if vector:
            assert result["objective_frontiers"][0]["points"]
    finally:
        close_result_archives(result)
