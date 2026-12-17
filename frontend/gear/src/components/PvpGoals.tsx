import { useState } from "react";
import { X } from "lucide-react";
import { pvpLabel } from "./pvpLabels";
import { range, share } from "./PvpSetupValidation";
import {
  Amount,
  Choice,
  GroupIssue,
  styles,
  title,
  type Locks,
  type Target,
} from "./PvpFields";
export type Role = {
  locks: Locks;
  weight: number;
  prayers: string[];
  defence_weight?: number;
};
export const roles = ["tank", "melee", "ranged", "magic", "spec"];
const specialDefaults = { energy: 100, ko_hp: 60 };
export const emptyRole = (): Role => ({ locks: {}, weight: 1, prayers: [] });
export function initialDraft(presets: Target[], magic = 99) {
  const ice =
    magic >= 94
      ? "ice_barrage"
      : magic >= 82
        ? "ice_blitz"
        : magic >= 70
          ? "ice_burst"
          : "ice_rush";
  return {
    targets: presets.slice(0, 7),
    roles: Object.fromEntries(roles.map((r) => [r, emptyRole()])),
    locks: {} as Locks,
    mode: "usable",
    budget_gp: 0,
    include_untradeables: false,
    excluded_item_ids: [] as number[],
    assumed_item_ids: [] as number[],
    optimization_mode: "fast",
    max_swaps: 4,
    reserved_supply_slots: 18,
    spell: magic >= 58 ? ice : "wind_strike",
    freeze_spell: ice,
    ...specialDefaults,
    opener: "weighted",
    tank_share: 1,
    potions: [] as string[],
    objectives: {
      dps: 30,
      "defence_roll:minimum:ranged+magic": 30,
      ...(magic >= 58 ? { freeze: 20 } : {}),
      ko: 20,
    } as Record<string, number>,
  };
}
export type Draft = ReturnType<typeof initialDraft>;
export function goals(roles: Draft["roles"]) {
  return [
    "dps",
    "accuracy",
    "prayer",
    ...["melee", "ranged", "magic"]
      .filter((r) => roles[r])
      .flatMap((r) => [r + "_dps", r + "_accuracy"]),
    ...(roles.magic ? ["freeze"] : []),
    ...(roles.spec ? ["spec_damage", "spec_max", "ko"] : []),
  ];
}
export function toggleRole(d: Draft, r: string, enabled: boolean): Draft {
  const roles = enabled
    ? { ...d.roles, [r]: emptyRole() }
    : Object.fromEntries(Object.entries(d.roles).filter(([id]) => id !== r));
  return {
    ...d,
    roles,
    // Hidden inputs still travel with the request. Keep completed edits across toggles.
    energy:
      !roles.spec && range(d.energy, 0, 100)
        ? specialDefaults.energy
        : d.energy,
    ko_hp:
      !roles.spec && range(d.ko_hp, 1, 99) ? specialDefaults.ko_hp : d.ko_hp,
    opener: roles[d.opener] ? d.opener : "weighted",
    objectives: Object.fromEntries(
      Object.entries(d.objectives).filter(
        ([key]) =>
          key.startsWith("defence_roll:") || goals(roles).includes(key),
      ),
    ),
  };
}
export function Objectives({
  draft,
  update,
}: {
  draft: Draft;
  update: (v: Partial<Draft>) => void;
}) {
  const [group, choose] = useState<string[]>(["ranged", "magic"]);
  const [aggregation, aggregate] = useState("minimum");
  const { objectives } = draft;
  const total = Object.values(objectives).reduce((sum, n) => sum + n, 0);
  const set = (id: string, value: number) =>
    update({ objectives: { ...objectives, [id]: value } });
  const id =
    "defence_roll:" +
    aggregation +
    ":" +
    styles.filter((s) => group.includes(s)).join("+");
  const available = goals(draft.roles).filter((k) => !(k in objectives));
  return (
    <section className="setup-card" aria-labelledby="pvp-goals">
      <h3 id="pvp-goals">Optimize for</h3>
      <p>
        Weights set your preference share. Use zero to explore a tradeoff
        without affecting the score.
      </p>
      <GroupIssue path="objectives" />
      {Object.entries(objectives).map(([key, value]) => (
        <div className="pvp-objective" key={key}>
          <Amount
            label={pvpLabel(key)}
            path={"objectives." + key}
            value={value}
            step="any"
            set={(v) => set(key, v)}
          />
          <span className="numeric blue">{share(value, total)}</span>
          <button
            type="button"
            aria-label={"Remove " + pvpLabel(key)}
            title={"Remove " + pvpLabel(key)}
            onClick={() =>
              update({
                objectives: Object.fromEntries(
                  Object.entries(objectives).filter(([k]) => k !== key),
                ),
              })
            }
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
      <label>
        Add objective
        <select
          value=""
          disabled={!available.length}
          onChange={(e) => set(e.target.value, 0)}
        >
          <option value="" disabled>
            Choose a metric
          </option>
          {available.map((key) => (
            <option key={key} value={key}>
              {pvpLabel(key)}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Build a defence group</summary>
        <div className="pvp-controls">
          {styles.map((s) => (
            <label className="check" key={s}>
              <input
                type="checkbox"
                checked={group.includes(s)}
                onChange={(e) =>
                  choose(
                    e.target.checked
                      ? [...group, s]
                      : group.filter((t) => t !== s),
                  )
                }
              />
              {title(s)}
            </label>
          ))}
          <Choice
            label="Combine"
            options={["minimum", "mean"]}
            value={aggregation}
            set={aggregate}
          />
          <button
            type="button"
            disabled={!group.length || id in objectives}
            onClick={() => set(id, 0)}
          >
            Add group
          </button>
        </div>
      </details>
    </section>
  );
}
