"""Exact-form spellbooks, acquisition and wear boundaries from Wiki Autocast 15379930."""

import pytest

from tests.gear.test_catalog_coverage_phase2 import NOW, snapshot
from tracker.content.loader import load_content
from tracker.domain.types import QuestStatus
from tracker.gear.catalog import load_catalog
from tracker.gear.combat import ANCIENT_SPELLS, DEMONBANE_SPELLS, ELEMENTAL_SPELLS
from tracker.gear.facts import equipment_fact
from tracker.gear.support import project_catalog

STANDARD = set(ELEMENTAL_SPELLS)
ANCIENT = set(ANCIENT_SPELLS)
ARCEUUS = set(DEMONBANE_SPELLS)
HIGH_TIERS = {spell for spell in STANDARD if spell.endswith(("_wave", "_surge"))}


@pytest.fixture(scope="module")
def reviewed():
    content = load_content()
    return content, load_catalog(content)


@pytest.mark.parametrize(
    "ids,spells",
    [
        ((1379, 1381, 1383, 1385, 1387, 1389, 1391, 1393, 1395, 1397, 1399), STANDARD),
        ((1401, 1403, 1405, 1407, 3053, 3054, 6562, 6563, 11787, 11789), STANDARD),
        ((11998, 12000, 20730, 20733, 20736, 20739, 12795, 12796, 21198, 21200), STANDARD),
        ((6603, 30634, 24423, 6908, 6910, 6912, 12422, 22368, 22370), STANDARD),
        ((2415, 2416, 2417, 10440, 10442, 10444, 12199, 12263, 12275), STANDARD),
        ((24422, 24424, 24425, 27624, 27626), STANDARD | ANCIENT),
        ((28260, 28262, 28264, 28266, 28473, 28474, 28475, 28476), STANDARD | ANCIENT),
        ((6914, 21006, 28988, 4710, 4862, 4863, 4864, 4865), STANDARD | ANCIENT | ARCEUUS),
        ((1409, 12658, 33330, 33332), STANDARD | {"iban_blast"}),
        ((11791, 12902, 12904), STANDARD | ARCEUUS | {"magic_dart"}),
        ((22296, 24144), STANDARD | {"magic_dart"}),
        ((9013, 21276), ARCEUUS),
        ((8841, 24181), HIGH_TIERS),
        ((4170, 21255), HIGH_TIERS | ARCEUUS | {"magic_dart"}),
    ],
)
def test_exact_spell_sets(reviewed, ids, spells):
    _, catalog = reviewed
    for item_id in ids:
        weapon = catalog.items[item_id]
        assert weapon.requirements_complete and not weapon.unsupported_effects, item_id
        assert set(weapon.spell_compatibility) == spells, item_id
        assert len(weapon.spell_compatibility) == len(spells)
        assert "magic" in weapon.attack_styles


def test_exact_market_forms_and_wearable_armour(reviewed):
    _, catalog = reviewed
    for item_id in (11998, 12000, 4710, 4708, 4712, 4714, 12851, 24422, 12902, 22368, 21006):
        assert catalog.items[item_id].tradeable is True
    for item_id in (
        24423,
        24424,
        24425,
        27624,
        27626,
        28264,
        28475,
        12904,
        22370,
        12795,
        12796,
        21198,
        21200,
        12853,
        4856,
        4859,
        4862,
        4865,
        4868,
        4871,
        4874,
        4877,
        24181,
    ):
        item = catalog.items[item_id]
        assert item.tradeable is False, item_id
        assert item.requirements_complete and not item.unsupported_effects, item_id
    assert catalog.items[28988].two_handed


@pytest.mark.parametrize(
    "item_id,levels,quest",
    [
        (11998, {"attack": 30, "magic": 30}, None),
        (12000, {"attack": 40, "magic": 40}, None),
        (6912, {"magic": 55}, None),
        (24423, {"magic": 82, "hitpoints": 50}, None),
        (6603, {"attack": 10}, "wanted"),
        (33330, {"attack": 50, "magic": 50}, "underground_pass"),
        (27626, {"attack": 50, "magic": 70, "strength": 60}, "secrets_of_the_north"),
        (4865, {"attack": 70, "magic": 70}, None),
        (4877, {"defence": 70, "magic": 70}, None),
    ],
)
def test_exact_wear_boundaries(reviewed, item_id, levels, quest):
    content, catalog = reviewed
    item = catalog.items[item_id]
    quests = {quest: QuestStatus.COMPLETE} if quest else {}

    def wear(levels, quests):
        player = snapshot(levels=levels, quests=quests)
        return equipment_fact(player, item, content, {}, NOW)["wear"]["status"]

    assert wear(levels, quests) == "satisfied"
    for key, level in levels.items():
        assert wear({**levels, key: level - 1}, quests) == "unsatisfied"
        assert wear({k: v for k, v in levels.items() if k != key}, quests) == "unknown"
    if quest:
        assert wear(levels, {quest: QuestStatus.NOT_STARTED}) == "unsatisfied"


def test_broken_and_minigame_forms_stay_blocked_under_both_policies(reviewed):
    _, catalog = reviewed
    for projected in (catalog, project_catalog(catalog, "community_best_effort")):
        for item_id in (
            1410,
            33333,
            20473,
            4860,
            4866,
            4872,
            4878,
            28238,
            28240,
            28242,
            28244,
            22647,
        ):
            assert projected.items[item_id].unsupported_effects, item_id
        assert not projected.items[11998].unsupported_effects
        assert 11998 not in projected.community_assumptions


def test_only_tradeable_forms_enter_market_scope(reviewed):
    from tracker.sync.pipeline import _price_scope

    content, _ = reviewed
    scope = _price_scope(content)
    assert {11998, 12000, 30634, 21006, 24422, 4710, 12851} <= scope
    assert scope.isdisjoint({12795, 12796, 21198, 21200, 24423, 24424, 24425, 27624, 27626})


def test_review_is_exact_and_preserves_independent_blockers():
    from tracker.gear.staff_reviews import apply_review

    row = {
        "id": 11998,
        "name": "Smoke battlestaff",
        "slot": "weapon",
        "two_handed": False,
        "unsupported_effects": ["Offensive effects have not been validated.", "Test restriction"],
    }
    assert apply_review(row)["unsupported_effects"] == ["Test restriction"]
    assert len(row["unsupported_effects"]) == 2
    for mismatch in ({"name": "Other"}, {"slot": "head"}, {"two_handed": True}):
        with pytest.raises(ValueError, match="physical form changed"):
            apply_review({**row, **mismatch})
