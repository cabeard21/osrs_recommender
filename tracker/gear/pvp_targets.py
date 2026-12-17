"""Static PvP defender snapshots. Equipment supplies base bonuses only."""

from collections.abc import Mapping
from dataclasses import dataclass
from math import fsum
from types import MappingProxyType
from typing import Annotated, Literal

from pydantic import Field, field_serializer, model_validator

from tracker.content.schema import ItemSlot
from tracker.gear.defensive_rolls import STYLES, raw_player_defence_rolls
from tracker.gear.models import EquipmentBonuses, EquipmentDefinition, GearModel
from tracker.gear.prayers import effects, legal

Style = Literal["stab", "slash", "crush", "magic", "ranged"]
Protection = Literal["none", "melee", "ranged", "magic"]
Level = Annotated[int, Field(strict=True, ge=1, le=99)]
Boost = Annotated[int, Field(strict=True, ge=-98, le=99)]
Bonus = Annotated[int, Field(strict=True, ge=-1000, le=1000)]
Item = Annotated[int, Field(strict=True, gt=0)]


class PlayerTarget(GearModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    weight: float = Field(default=1, strict=True, ge=0, le=1_000_000, allow_inf_nan=False)
    defence: Level = 99
    magic: Level = 99
    hitpoints: int = Field(default=99, strict=True, ge=1, le=255)
    defence_boost: Boost = 0
    magic_boost: Boost = 0
    stance: Literal["accurate", "controlled", "defensive", "aggressive", "rapid", "longrange"] = (
        "accurate"
    )
    prayers: tuple[str, ...] = Field(default=(), max_length=3)
    protection: Protection = "none"
    equipment: Mapping[ItemSlot, Item] = Field(default_factory=dict)
    bonuses: Mapping[Style, Bonus] | None = None

    @model_validator(mode="after")
    def validate_target(self) -> "PlayerTarget":
        if self.equipment and self.bonuses is not None:
            raise ValueError("Choose either equipment or manual defence bonuses")
        if self.defence + self.defence_boost < 1 or self.magic + self.magic_boost < 1:
            raise ValueError("Effective levels must be positive")
        if not legal(self.prayers):
            raise ValueError("Unknown or conflicting stat prayers")
        object.__setattr__(self, "equipment", MappingProxyType(dict(self.equipment)))
        if self.bonuses is not None:
            object.__setattr__(self, "bonuses", MappingProxyType(dict(self.bonuses)))
        return self

    @field_serializer("equipment", "bonuses")
    def serialize_mapping(self, value: Mapping[str, int] | None) -> dict[str, int] | None:
        return None if value is None else dict(value)


class PlayerTargetDistribution(GearModel):
    targets: tuple[PlayerTarget, ...] = Field(min_length=1, max_length=64)

    @model_validator(mode="after")
    def validate_weights(self) -> "PlayerTargetDistribution":
        if not any(target.weight for target in self.targets):
            raise ValueError("At least one opponent needs positive weight")
        return self


@dataclass(frozen=True)
class ResolvedTarget:
    name: str
    weight: float
    rolls: Mapping[str, int]
    protection: Protection
    hitpoints: int


def _bonuses(target: PlayerTarget, items: Mapping[int, EquipmentDefinition]) -> EquipmentBonuses:
    if target.bonuses is not None:
        return EquipmentBonuses.model_validate(
            {"defence_" + k: v for k, v in target.bonuses.items()}
        )
    for slot, item_id in target.equipment.items():
        item = items.get(item_id)
        if item is None or item.slot != slot:
            raise ValueError(f"{target.name}: invalid {slot} item {item_id}")
        if item.two_handed and "shield" in target.equipment:
            raise ValueError(f"{target.name}: two-handed weapon conflicts with shield")
    return EquipmentBonuses.model_validate(
        {
            "defence_" + style: sum(
                getattr(items[i].bonuses, "defence_" + style) for i in target.equipment.values()
            )
            for style in STYLES
        }
    )


def resolve_targets(
    distribution: PlayerTargetDistribution, items: Mapping[int, EquipmentDefinition]
) -> tuple[ResolvedTarget, ...]:
    total = fsum(t.weight for t in distribution.targets)
    result = []
    for t in distribution.targets:
        bonuses = _bonuses(t, items)
        if not t.weight:
            continue
        rolls = raw_player_defence_rolls(
            {"defence": t.defence + t.defence_boost, "magic": t.magic + t.magic_boost},
            bonuses,
            t.stance,
            effects(t.prayers),
        )
        result.append(
            ResolvedTarget(
                t.name,
                t.weight / total,
                MappingProxyType({k: v for k, v in rolls.items() if v is not None}),
                t.protection,
                t.hitpoints,
            )
        )
    return tuple(result)


def presets() -> list[PlayerTarget]:
    """Editable examples, not observations of the PvP population."""
    return [
        PlayerTarget(
            name="Budget hybrid",
            weight=20,
            equipment={
                "head": 1163,
                "body": 2503,
                "legs": 2497,
                "neck": 1712,
                "hands": 7458,
                "feet": 3105,
                "weapon": 4151,
                "shield": 1201,
            },
        ),
        PlayerTarget(
            name="Ranged hybrid",
            weight=20,
            equipment={
                "head": 10374,
                "body": 10370,
                "legs": 10372,
                "neck": 6585,
                "hands": 7462,
                "feet": 19936,
                "weapon": 9185,
                "shield": 12831,
            },
        ),
        PlayerTarget(
            name="Barrage mage",
            weight=20,
            equipment={
                "head": 4708,
                "body": 4712,
                "legs": 4714,
                "neck": 12002,
                "hands": 7462,
                "feet": 13235,
                "weapon": 4675,
                "shield": 6889,
            },
        ),
        PlayerTarget(
            name="Melee bruiser",
            weight=15,
            equipment={
                "head": 24271,
                "body": 11832,
                "legs": 11834,
                "neck": 19553,
                "hands": 22981,
                "feet": 13239,
                "weapon": 4151,
                "shield": 12954,
            },
        ),
        PlayerTarget(
            name="Physical tank",
            weight=10,
            equipment={
                "head": 4745,
                "body": 4749,
                "legs": 4751,
                "neck": 6585,
                "hands": 7462,
                "feet": 11840,
                "weapon": 4151,
                "shield": 11283,
            },
        ),
        PlayerTarget(
            name="Magic tank",
            weight=10,
            equipment={
                "head": 4732,
                "body": 4736,
                "legs": 4738,
                "neck": 6585,
                "hands": 7462,
                "feet": 19936,
                "weapon": 9185,
                "shield": 12821,
            },
        ),
        PlayerTarget(
            name="Max hybrid",
            weight=5,
            equipment={
                "head": 24271,
                "body": 27238,
                "legs": 27241,
                "neck": 6585,
                "hands": 7462,
                "feet": 13239,
                "weapon": 4151,
                "shield": 12825,
            },
        ),
        PlayerTarget(
            name="Objective carrier",
            weight=1,
            equipment={
                "head": 4745,
                "body": 27238,
                "legs": 4751,
                "neck": 6585,
                "hands": 7462,
                "feet": 11840,
                "shield": 12821,
            },
        ),
    ]
