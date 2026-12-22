import { useId } from "react";
import type { CombatTarget } from "../api/contracts";
import { targetFieldErrors } from "../state/setupValidation";
import { FieldError, fieldProps } from "./FieldError";

const traitsByLabel = {
  Undead: "undead",
  Demon: "demon",
  Dragon: "dragon",
  Fiery: "fiery",
  Golem: "golem",
  Leafy: "leafy",
  Rat: "rat",
};
const tierNotes = {
  vampyre1: "All ordinary attack styles can deal damage.",
  vampyre2: "Use silver weaponry or equip Efaritay's aid.",
  vampyre3:
    "Magic cannot deal damage. Use a qualifying vampyre weapon or thrown blisterwood stakes.",
};
const tierKeys = Object.keys(tierNotes) as (keyof typeof tierNotes)[];
const effectiveness = "demonbane_vulnerability_percent";
type Inputs = Record<string, string>;

export function TargetSusceptibilityFields({
  target,
  inputs = {},
  validationName,
  onChange,
}: {
  target: CombatTarget;
  inputs?: Inputs;
  validationName?: string;
  onChange: (patch: Partial<CombatTarget>, nextInputs?: Inputs) => void;
}) {
  const id = useId();
  const traits = target.traits ?? [];
  const tier = tierKeys.find((key) => traits.includes(key));
  const errors = targetFieldErrors(target, inputs, validationName);
  const error = errors[effectiveness];
  const tierId = useId();
  function toggle(trait: string, checked: boolean) {
    const next = checked
      ? [...traits, trait].sort()
      : traits.filter((value) => value !== trait);
    if (trait === "demon" && !checked) {
      const { [effectiveness]: _removed, ...remaining } = inputs;
      onChange({ traits: next, [effectiveness]: 100 }, remaining);
    } else onChange({ traits: next });
  }

  function setTier(value: string) {
    const other = traits.filter(
      (trait) => !tierKeys.some((key) => key === trait),
    );
    onChange({ traits: value ? [...other, value].sort() : other });
  }

  return (
    <>
      <fieldset>
        <legend>Monster traits</legend>
        {Object.entries(traitsByLabel).map(([label, trait]) => (
          <label key={trait}>
            <input
              type="checkbox"
              checked={traits.includes(trait)}
              onChange={(event) => toggle(trait, event.target.checked)}
            />
            {label} target
          </label>
        ))}
        {traits.includes("demon") && (
          <>
            <label>
              Demonbane effectiveness (%)
              <input
                type="number"
                min={0}
                max={1000}
                value={inputs[effectiveness] ?? target[effectiveness] ?? 100}
                {...fieldProps(id, error)}
                onChange={(event) => {
                  const raw = event.target.value;
                  onChange(raw.trim() ? { [effectiveness]: Number(raw) } : {}, {
                    ...inputs,
                    [effectiveness]: raw,
                  });
                }}
              />
            </label>
            <FieldError id={id} message={error} />
            <p>100% applies the normal demonbane bonus.</p>
          </>
        )}
        {traits.includes("leafy") && (
          <p>
            Use leaf-bladed melee weapons, compatible broad ammunition or Magic
            Dart.
          </p>
        )}
        <label>
          Vampyre tier
          <select
            {...fieldProps(tierId, errors.traits)}
            value={errors.traits ? "conflict" : (tier ?? "")}
            onChange={(event) => setTier(event.target.value)}
          >
            {errors.traits && (
              <option disabled value="conflict">
                Choose a tier
              </option>
            )}
            <option value="">None</option>
            {tierKeys.map((key, index) => (
              <option key={key} value={key}>
                Tier {index + 1}
              </option>
            ))}
          </select>
        </label>
        <FieldError id={tierId} message={errors.traits} />
        {!errors.traits && tier && <p>{tierNotes[tier]}</p>}
      </fieldset>
      {(["poison", "venom"] as const).map((kind) => {
        const key = `${kind}_susceptibility` as const;
        return (
          <label key={kind}>
            {kind === "poison"
              ? "Poison susceptibility"
              : "Venom susceptibility"}
            <select
              value={target[key] ?? "unknown"}
              onChange={(event) => onChange({ [key]: event.target.value })}
            >
              <option value="unknown">Unknown</option>
              <option value="susceptible">Susceptible</option>
              <option value="immune">Immune</option>
            </select>
          </label>
        );
      })}
      <p>
        Unknown susceptibility uses direct attack DPS and reports unmodeled
        status damage.
      </p>
    </>
  );
}
