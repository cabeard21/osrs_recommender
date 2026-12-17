from pathlib import Path

import pytest
from pydantic import ValidationError

from tracker.content.loader import load_content
from tracker.gear.catalog import load_catalog
from tracker.gear.pvp_targets import (
    PlayerTarget,
    PlayerTargetDistribution,
    presets,
    resolve_targets,
)


def test_player_rolls_and_mixture():
    neutral = PlayerTarget(name="Neutral", weight=3)
    magic = PlayerTarget(
        name="Mage",
        bonuses={"magic": 47},
        defence=75,
        magic=80,
        defence_boost=5,
        magic_boost=10,
        prayers=("augury",),
        stance="defensive",
        protection="magic",
    )
    dist = PlayerTargetDistribution(targets=(neutral, magic, PlayerTarget(name="Off", weight=0)))
    first, second = resolve_targets(dist, {})
    assert first.weight == 0.75
    assert first.rolls["magic"] == (69 + 29 + 8) * 64
    assert first.rolls["ranged"] == (99 + 8) * 64
    assert second.weight == 0.25
    assert second.protection == "magic"
    assert second.rolls["magic"] == (78 + 30 + 11) * 111
    assert second.rolls["slash"] == 111 * 64
    assert resolve_targets(PlayerTargetDistribution(targets=(neutral,)), {})[0].weight == 1


@pytest.mark.parametrize(
    "values",
    [
        {"defence": 0},
        {"magic": 100},
        {"magic": 15, "magic_boost": -15},
        {"weight": float("nan")},
        {"weight": -1},
        {"prayers": ["augury", "piety"]},
        {"equipment": {"head": 1}, "bonuses": {}},
        {"bonuses": {"attack": 10}},
        {"protection": "fire"},
        {"name": " "},
    ],
)
def test_invalid_target(values):
    with pytest.raises(ValidationError):
        PlayerTarget(**{"name": "Bob", **values})


def test_distribution_requires_active_target():
    with pytest.raises(ValidationError):
        PlayerTargetDistribution(targets=(PlayerTarget(name="A", weight=0),))


def test_real_gear_and_round_trip():
    items = load_catalog(load_content(Path("content"))).items
    targets = presets()
    assert len(targets) == 8
    dist = PlayerTargetDistribution(targets=targets)
    assert PlayerTargetDistribution.model_validate_json(dist.model_dump_json()) == dist
    rows = resolve_targets(dist, items)
    assert sum(row.weight for row in rows) == pytest.approx(1)
    for target, row in zip(targets, rows, strict=True):
        assert row.rolls["magic"] == 106 * (
            64 + sum(items[key].bonuses.defence_magic for key in target.equipment.values())
        )
    for equipment in [{"hands": 1163}, {"weapon": 11802, "shield": 1201}, {"head": 999999}]:
        with pytest.raises(ValueError):
            resolve_targets(
                PlayerTargetDistribution(targets=(PlayerTarget(name="X", equipment=equipment),)),
                items,
            )
