import { useId } from "react";
import type { CombatTarget } from "../api/contracts";
import {
  MIN_TARGET_DEFENCE_BONUS,
  targetFieldErrors,
} from "../state/setupValidation";
import { FieldError, fieldProps } from "./FieldError";
import { TargetSusceptibilityFields } from "./TargetSusceptibilityFields";

type Inputs = Record<string, string>;
interface Props {
  target: CombatTarget;
  inputs?: Inputs;
  targets: CombatTarget[];
  roleName?: string;
  showPresets?: boolean;
  onChange: (patch: {
    combatTarget: CombatTarget;
    targetInputs?: Inputs;
  }) => void;
}

function editNumber(
  target: CombatTarget,
  key: string,
  raw: string,
): CombatTarget {
  if (
    !raw.trim() &&
    (key === "ranged_light" ||
      key === "ranged_standard" ||
      key === "ranged_heavy" ||
      key === "damage_cap")
  ) {
    const { [key]: _removed, ...rest } = target;
    return rest;
  }
  const number = Number(raw);
  if (!raw.trim() || !Number.isFinite(number)) return target;
  return key.startsWith("bonuses.")
    ? { ...target, bonuses: { ...target.bonuses, [key.slice(8)]: number } }
    : { ...target, [key]: number };
}

export function CustomTargetFields({
  target,
  inputs = {},
  targets,
  roleName,
  showPresets = true,
  onChange,
}: Props) {
  const prefix = useId();
  const multi = roleName !== undefined;
  const errors = targetFieldErrors(target, inputs, roleName ?? "Encounter");
  const update = (patch: Partial<CombatTarget>, nextInputs?: Inputs) =>
    onChange({
      combatTarget: { ...target, ...patch },
      ...(nextInputs && { targetInputs: nextInputs }),
    });
  const numeric = (
    key: string,
    label: string,
    fallback: number | string,
    min = 0,
    max = 10000,
  ) => {
    const id = prefix + "-" + key;
    return (
      <div key={key}>
        <label>
          {label}
          <input
            type="number"
            min={min}
            max={max}
            disabled={key === "weakness_percent" && !target.weakness_element}
            data-run-on-enter={key === "defence_level" || undefined}
            value={inputs[key] ?? fallback}
            {...fieldProps(id, errors[key])}
            onChange={(event) => {
              const raw = event.target.value;
              onChange({
                combatTarget: editNumber(target, key, raw),
                targetInputs: { ...inputs, [key]: raw },
              });
            }}
          />
        </label>
        <FieldError id={id} message={errors[key]} />
      </div>
    );
  };
  return (
    <>
      {showPresets && (
        <label>
          {multi ? "Role target selection" : "Target selection"}
          <select
            value={
              targets.some((candidate) => candidate.name === target.name)
                ? target.name
                : "custom"
            }
            onChange={(event) =>
              onChange({
                targetInputs: {},
                combatTarget: structuredClone(
                  targets.find(
                    (candidate) => candidate.name === event.target.value,
                  ) ?? {
                    name: "Custom ordinary-attack target",
                    defence_level: 1,
                    magic_level: 1,
                    bonuses: {},
                  },
                ),
              })
            }
          >
            <option value="custom">Custom ordinary-attack target</option>
            {targets.map((candidate) => (
              <option value={candidate.name} key={candidate.name}>
                {candidate.name} · ordinary attacks
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {multi ? "Role target name" : "Custom target"}
        <input
          value={target.name}
          {...fieldProps(prefix + "-name", errors.name)}
          onChange={(event) => update({ name: event.target.value })}
        />
      </label>
      <FieldError id={prefix + "-name"} message={errors.name} />
      {numeric(
        "defence_level",
        multi ? "Role target defence" : "Target defence",
        target.defence_level,
      )}
      {numeric("magic_level", "Target Magic level", target.magic_level)}
      {numeric(
        "size",
        multi ? "Role target size" : "Target size",
        target.size ?? 1,
        0,
        64,
      )}
      <p>Size is the side length in tiles. A size of 5 means a 5 × 5 target.</p>
      <details>
        <summary>Target defence details</summary>
        {["stab", "slash", "crush", "ranged", "magic"].map((key) =>
          numeric(
            "bonuses." + key,
            key + " defence bonus",
            target.bonuses[key] ?? 0,
            MIN_TARGET_DEFENCE_BONUS,
          ),
        )}
        <p>
          Leave a ranged type blank to use general ranged defence. Zero
          overrides it.
        </p>
        {(["ranged_light", "ranged_standard", "ranged_heavy"] as const).map(
          (key) =>
            numeric(
              key,
              key.replaceAll("_", " "),
              target[key] ?? "",
              MIN_TARGET_DEFENCE_BONUS,
            ),
        )}
        {numeric("flat_armour", "Flat armour", target.flat_armour ?? 0, -10000)}
        <p>
          Flat armour reduces each accurate melee or ranged hitsplat. Negative
          values increase damage. Magic ignores flat armour.
        </p>
        {numeric(
          "damage_cap",
          "damage cap",
          target.damage_cap ?? "",
          1,
          Number.MAX_SAFE_INTEGER,
        )}
        <p>
          Leave blank for no cap. Attacks that could exceed the cap may be
          unsupported.
        </p>
        <label>
          Elemental weakness
          <select
            value={target.weakness_element ?? ""}
            onChange={(event) => {
              const element = event.target
                .value as CombatTarget["weakness_element"];
              if (element) update({ weakness_element: element });
              else {
                const { weakness_percent: _removed, ...remaining } = inputs;
                update(
                  { weakness_element: null, weakness_percent: 0 },
                  remaining,
                );
              }
            }}
          >
            <option value="">None</option>
            {["air", "water", "earth", "fire"].map((element) => (
              <option key={element}>{element}</option>
            ))}
          </select>
        </label>
        {numeric(
          "weakness_percent",
          "Weakness percent",
          target.weakness_percent ?? 0,
          0,
          1000,
        )}
      </details>
      <TargetSusceptibilityFields
        target={target}
        inputs={inputs}
        onChange={update}
        validationName={roleName}
      />
      <p>
        Custom targets use your ordinary attack assumptions. The target name
        does not add encounter mechanics or check NPC access requirements.
      </p>
    </>
  );
}
