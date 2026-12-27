import type {
  CombatOption,
  CombatPerformance,
  PrayerDefinition,
  Role,
  VampyreBonus,
} from "../api/contracts";
import { prayerDisplayName, prayerEffectText } from "./prayerFormat";

function attackBonusText(accuracy: number, damage: number) {
  const percent = (value: number) => `+${Number(value.toFixed(2))}%`;
  if (accuracy > 0 && accuracy === damage)
    return `${percent(accuracy)} accuracy and damage`;
  return [
    accuracy > 0 && `${percent(accuracy)} accuracy`,
    damage > 0 && `${percent(damage)} damage`,
  ]
    .filter(Boolean)
    .join(" and ");
}

function PrayerSummary({
  ids,
  catalog,
}: {
  ids: readonly string[];
  catalog: readonly PrayerDefinition[];
}) {
  const effects = ids
    .map((id) => catalog.find((p) => p.id === id))
    .filter((p): p is PrayerDefinition => p !== undefined)
    .map(prayerEffectText)
    .filter(Boolean);
  return (
    <p aria-label="Active combat prayers">
      Prayers:{" "}
      {ids.length
        ? ids.map((id) => prayerDisplayName(id, catalog)).join(", ")
        : "None"}
      {effects.length > 0 && <small>{effects.join(" · ")}</small>}
    </p>
  );
}

function VampyreSummary({ effect }: { effect: VampyreBonus }) {
  const source = {
    ordinary: "Ordinary attack",
    silver: "Silver attack",
    ivandis_rod: "Rod of Ivandis",
    specialist: "Vampyrebane attack",
  }[effect.attack_source];
  const weaponBonus = attackBonusText(
    effect.weapon_accuracy_percent,
    effect.weapon_damage_percent,
  );
  const ringBonus = attackBonusText(
    effect.ring_accuracy_percent,
    effect.ring_damage_percent,
  );
  return (
    <p aria-label="Vampyre effect">
      Tier {effect.tier} vampyre · {source}
      {weaponBonus && ` · Weapon grants ${weaponBonus}`}
      {effect.ring_active &&
        ` · Efaritay’s aid ${ringBonus ? `grants ${ringBonus}` : "active"}`}
      {effect.damage_divisor === 2 &&
        " · Each hit deals half damage, rounded down"}
      {effect.hit_cap !== null &&
        ` · Each hit is capped at ${effect.hit_cap} damage`}
      {effect.ring_active &&
        ` · Average ${Number(effect.ring_charge_probability.toFixed(3))} charges per attack (200 per ring)`}
    </p>
  );
}

export function CombatOptionSummary({
  option,
  role,
  weapon,
  performance,
  prayerIds,
  prayerCatalog = [],
  itemName,
}: {
  option?: CombatOption;
  role: Pick<
    Role,
    | "style"
    | "attackType"
    | "stance"
    | "spell"
    | "combatOptions"
    | "safeSpotting"
    | "minimumAttackRange"
  >;
  weapon: string;
  performance?: CombatPerformance;
  prayerIds?: string[];
  prayerCatalog?: readonly PrayerDefinition[];
  itemName?: (id: number) => string;
}) {
  if (!option && role.combatOptions) {
    return (
      <p className="notice">
        Selected combat option unavailable in this result.
      </p>
    );
  }
  const attack =
    option?.attack_type ??
    (role.style === "melee" ? role.attackType : role.style);
  const stance = option?.stance ?? role.stance;
  const spell =
    (option?.powered_attack ? "Built-in spell" : null) ??
    option?.spell ??
    (role.style === "magic" ? role.spell : null);
  const weakness = performance?.elemental_weakness;
  const hopper = performance?.aquanite_hopper;
  const salve = performance?.salve_bonus;
  const staff = performance?.staff_effect;
  const crystal = performance?.crystal_armour_bonus;
  const range = performance?.attack_range_tiles;
  return (
    <>
      <p aria-label="Selected combat configuration">
        {weapon} · {attack} · {stance}
        {spell ? ` · ${spell.replaceAll("_", " ")}` : ""}
      </p>
      {(range != null || role.safeSpotting) && (
        <p aria-label="Attack range">
          Attack range{" "}
          {range == null
            ? "unknown"
            : `${range} ${range === 1 ? "tile" : "tiles"}`}
          {role.safeSpotting &&
            ` · Minimum required ${role.minimumAttackRange ?? 2} tiles`}
        </p>
      )}
      {prayerIds && <PrayerSummary ids={prayerIds} catalog={prayerCatalog} />}
      {staff && (
        <p aria-label="Staff effect">
          Cast every {staff.cast_ticks} ticks
          {(staff.accuracy_percent > 0 || staff.damage_percent > 0) &&
            ` · ${attackBonusText(staff.accuracy_percent, staff.damage_percent)}`}
          {staff.secondary_hit_percent > 0 &&
            ` · Second hit deals ${staff.secondary_hit_percent}% of the first hit, rounded down, one tick later`}
          {staff.proc_chance > 0 &&
            ` · Ahrim’s set and Amulet of the damned grant a ${staff.proc_chance * 100}% chance of ${staff.proc_damage_percent}% extra damage`}
        </p>
      )}
      {performance?.wilderness_weapon_passive != null && (
        <p aria-label="Wilderness weapon passive">
          {performance.wilderness_weapon_passive
            ? "Wilderness passive active · +50% attack roll and +50% damage"
            : "Wilderness passive inactive"}
        </p>
      )}
      {performance?.status_damage && (
        <div aria-label="Status damage estimate">
          <p>
            Direct DPS:{" "}
            {(performance.direct_dps ?? performance.dps ?? 0).toFixed(3)};{" "}
            {performance.status_damage.kind === "unknown"
              ? "Status damage unknown"
              : `${performance.status_damage.kind} DPS: ${performance.status_damage.dps.toFixed(3)}`}{" "}
            over {performance.status_damage.duration_seconds}s
          </p>
          <p>
            Expected status damage:{" "}
            {performance.status_damage.expected_damage.toFixed(2)}. Total
            modeled DPS: {(performance.dps ?? 0).toFixed(3)}.
          </p>
          {performance.status_damage.limitations.map((message) => (
            <p className="notice" key={message}>
              {message}
            </p>
          ))}
        </div>
      )}
      {crystal && (
        <p aria-label="Crystal armour effect">
          Crystal armour grants{" "}
          {attackBonusText(crystal.accuracy_percent, crystal.damage_percent)}
        </p>
      )}
      {performance?.elite_void_ranged_bonus && (
        <p aria-label="Elite Void ranged effect">
          Elite Void set · +
          {performance.elite_void_ranged_bonus.accuracy_percent}% Ranged
          accuracy and +{performance.elite_void_ranged_bonus.strength_percent}%
          Ranged strength
        </p>
      )}
      {performance?.vampyre_bonus && (
        <VampyreSummary effect={performance.vampyre_bonus} />
      )}
      {performance?.dragonbane_bonus && (
        <p aria-label="Dragonbane effect">
          Dragonbane: +{performance.dragonbane_bonus.accuracy_percent}% accuracy{" "}
          and +{performance.dragonbane_bonus.damage_percent}% maximum hit
          {performance.dragonbane_bonus.slayer_damage_additive &&
            " · Damage adds to the Slayer task bonus: combined +40% maximum hit"}
        </p>
      )}
      {performance?.golembane_bonus && (
        <p aria-label="Golembane effect">
          Golembane +{performance.golembane_bonus.accuracy_percent}% attack roll
          and +{performance.golembane_bonus.damage_percent}% maximum hit
        </p>
      )}
      {performance?.demonbane_bonus && (
        <p aria-label="Demonbane effect">
          Demonbane: +
          {Math.floor(
            (performance.demonbane_bonus.accuracy_percent *
              performance.demonbane_bonus.vulnerability_percent) /
              100,
          )}
          % accuracy and +
          {performance.demonbane_bonus.mark_of_darkness
            ? performance.demonbane_bonus.damage_percent
            : Math.floor(
                (performance.demonbane_bonus.damage_percent *
                  performance.demonbane_bonus.vulnerability_percent) /
                  100,
              )}
          %{" "}
          {performance.demonbane_bonus.mark_of_darkness
            ? "damage per rolled hit"
            : "maximum hit"}
          {performance.demonbane_bonus.vulnerability_percent !== 100 &&
            ` · ${performance.demonbane_bonus.vulnerability_percent}% target effectiveness applies to the bonuses`}
          {performance.demonbane_bonus.mark_of_darkness &&
            " · Mark of Darkness maintained; rune upkeep included"}
        </p>
      )}
      {performance?.leafy_bonus && (
        <p aria-label="Leafy weapon effect">
          Leaf-bladed battleaxe: +17.5% damage against this leafy target
        </p>
      )}
      {performance?.size_damage_bonus && (
        <p aria-label="Target size weapon effect">
          Target size bonus: +{performance.size_damage_bonus.max_hit_bonus} max
          hit against size {performance.size_damage_bonus.target_size}; applied
          after other damage bonuses.
        </p>
      )}
      {performance?.seeking_arrow_bonus && (
        <p aria-label="Seeking arrow effect">
          Seeking broad arrows: accurate-hit minimum 3 before flat armour;
          misses remain 0
        </p>
      )}
      {salve && (
        <p aria-label="Salve amulet effect">
          {itemName?.(salve.item_id) ?? `Salve amulet (#${salve.item_id})`} ·{" "}
          {attackBonusText(salve.accuracy_percent, salve.damage_percent)}{" "}
          against undead
          {salve.suppresses_slayer &&
            (salve.accuracy_percent === 0
              ? " · Takes precedence over the Slayer bonus for damage"
              : " · Takes precedence over the Slayer bonus")}
        </p>
      )}
      {performance?.slayer_effects?.map((effect) => (
        <p
          aria-label="Slayer task effect"
          key={`${effect.item_id}-${effect.kind}`}
        >
          Slayer task ·{" "}
          {itemName?.(effect.item_id) ?? `item #${effect.item_id}`}:{" "}
          {effect.kind === "magic_dart"
            ? `Magic Dart base max hit ${effect.base_max_hit}`
            : attackBonusText(
                ((effect.accuracy_numerator - effect.denominator) * 100) /
                  effect.denominator,
                ((effect.damage_numerator - effect.denominator) * 100) /
                  effect.denominator,
              )}
        </p>
      ))}
      {performance?.hitsplats && performance.hitsplats.length > 1 && (
        <p aria-label="Hitsplat details">
          {performance.hitsplats
            .map(
              (hit, index) =>
                `Hit ${index + 1}: max ${hit.max_hit}, ${(hit.accuracy * 100).toFixed(1)}% accuracy`,
            )
            .join("; ")}
        </p>
      )}
      {performance?.bolt_effect && (
        <>
          <p aria-label="Enchanted bolt effect">
            {hopper ? "Primary shot: " : ""}
            {performance.bolt_effect.family} bolt effect ·{" "}
            {(performance.bolt_effect.proc_chance * 100).toFixed(1)}% proc
            chance
            {` · ${(performance.bolt_effect.activation_probability * 100).toFixed(1)}% activation per shot`}
            {performance.bolt_effect.target_hitpoints != null
              ? ` · DPS at ${performance.bolt_effect.target_hitpoints} HP`
              : ""}
            {` · total max ${performance.bolt_effect.total_max_hit}`}
            {` · expected damage ${performance.bolt_effect.expected_damage_per_attack.toFixed(2)} per shot (${performance.bolt_effect.expected_damage_delta >= 0 ? "+" : ""}${performance.bolt_effect.expected_damage_delta.toFixed(2)} from effect)`}
            {` · ${performance.bolt_effect.diary_boosted ? "Kandarin Hard boost applied" : "Base proc rate"}`}
          </p>
          <p>
            Ordinary hit: max {performance.max_hit} ·{" "}
            {((performance.accuracy ?? 0) * 100).toFixed(1)}% accuracy
          </p>
        </>
      )}
      {hopper && (
        <>
          <p aria-label="Aquanite hopper effect">
            {hopper.approximate ? "Approximate " : ""}Aquanite hopper effect
            {` · ${(hopper.proc_chance * 100).toFixed(1)}% extra-shot chance`}
            {` · On activation: secondary max ${hopper.secondary_max_hit}, ${(hopper.secondary_accuracy * 100).toFixed(1)}% accuracy`}
            {` · +${hopper.expected_damage_delta.toFixed(2)} expected damage per attack`}
            {performance?.attack_interval != null &&
            performance.attack_interval > 0
              ? ` · +${(hopper.expected_damage_delta / performance.attack_interval).toFixed(3)} estimated DPS`
              : ""}
            {` · ${hopper.expected_ammunition_per_attack.toFixed(2)} expected bolts per attack`}
          </p>
          {hopper.assumptions.map((assumption) => (
            <p key={assumption}>{assumption}</p>
          ))}
        </>
      )}
      {weakness && (
        <p aria-label="Elemental weakness effect">
          {weakness.element
            ? `${weakness.element[0].toUpperCase()}${weakness.element.slice(1)} weakness ${weakness.percent}%`
            : "No elemental weakness"}
          {weakness.applied
            ? ` applied · +${weakness.max_hit_bonus} max hit · +${weakness.attack_roll_bonus} attack roll`
            : ` · ${weakness.reason ?? "Weakness not applied."}`}
        </p>
      )}
      {performance?.tome_bonus && (
        <p aria-label="Elemental tome effect">
          {performance.tome_bonus.element[0].toUpperCase() +
            performance.tome_bonus.element.slice(1)}{" "}
          tome: +{performance.tome_bonus.damage_percent}% damage
          {performance.tome_bonus.accuracy_percent > 0 &&
            `; +${performance.tome_bonus.accuracy_percent}% attack roll`}
          {performance.tome_bonus.fire_pages &&
            `; ${performance.tome_bonus.fire_pages} pages; successful minimum hit ${performance.tome_bonus.minimum_hit}`}
        </p>
      )}
      {performance?.elemental_amulet_bonus && (
        <p aria-label="Elemental amulet effect">
          Elemental amulet effect: +
          {performance.elemental_amulet_bonus.base_max_hit_bonus} base max hit
          before damage and weakness bonuses
        </p>
      )}
      {performance && performance.limitations.length > 0 && (
        <details>
          <summary>Combat model limitations</summary>
          {performance.limitations.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </details>
      )}
    </>
  );
}
