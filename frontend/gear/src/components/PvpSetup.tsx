import { useState } from "react";
import { Copy, X } from "lucide-react";
import { useGear } from "../state/GearProvider";
import { parseGp } from "../state/scenario";
import { GpBudgetInputs } from "./GpBudgetInputs";
import { EQUIPMENT_ACCESS_LABELS } from "./resultFormat";
import {
  Amount,
  Checks,
  Choice,
  GearEditor,
  GroupIssue,
  OpponentEditor,
  SetupErrors,
  title,
  type Target,
} from "./PvpFields";
import {
  Objectives,
  roles,
  toggleRole,
  type Draft,
  type Role,
} from "./PvpGoals";
import {
  budgetError,
  defenceWeight,
  ice,
  regularRoles,
  share,
  tankContribution,
} from "./PvpSetupValidation";
import { pvpLabel } from "./pvpLabels";
import "../styles/pvp-setup.css";

export { validatePvp } from "./PvpSetupValidation";
type Editor = { draft: Draft; update: (changes: Partial<Draft>) => void };
type Props = Editor & { presets: Target[]; errors: Record<string, string> };

function Spells({ draft, update }: Editor) {
  const { state } = useGear();
  const spells = (state.context?.live?.capabilities.spells ?? []) as {
    id: string;
  }[];
  const supported = spells
    .map((s) => s.id)
    .filter((id) => !id.includes("demonbane"));
  return (
    <>
      <Choice
        label="Regular spell"
        path="spell"
        options={[...new Set([...ice, ...supported, draft.spell, "powered"])]}
        value={draft.spell}
        set={(spell) => update({ spell })}
      />
      {"freeze" in draft.objectives && (
        <Choice
          label="Freeze spell"
          path="freeze_spell"
          options={ice}
          value={draft.freeze_spell}
          set={(freeze_spell) => update({ freeze_spell })}
        />
      )}
      {draft.spell === "powered" && (
        <small>Check that your activity allows powered attacks.</small>
      )}
    </>
  );
}

function Special({ draft, update }: Editor) {
  return (
    <>
      <Amount
        label="Spec energy (%)"
        path="energy"
        max={100}
        value={draft.energy}
        set={(energy) => update({ energy })}
      />
      <Amount
        label="KO threshold (HP)"
        path="ko_hp"
        min={1}
        max={99}
        value={draft.ko_hp}
        set={(ko_hp) => update({ ko_hp })}
      />
      <Choice
        label="KO opener"
        path="opener"
        options={["weighted", ...regularRoles.filter((id) => draft.roles[id])]}
        value={draft.opener}
        set={(opener) => update({ opener })}
      />
      <small>KO combines the opener with one special attack.</small>
    </>
  );
}

function RoleEditor({ draft, update, id }: Editor & { id: string }) {
  const role = draft.roles[id];
  const path = "roles." + id;
  const regular = regularRoles.includes(id);
  const set = (p: Partial<Role>) =>
    update({ roles: { ...draft.roles, [id]: { ...role, ...p } } });
  return (
    <>
      <GroupIssue path={path} />
      <div className="pvp-controls">
        {regular && (
          <Amount
            label="Output weight"
            step="any"
            path={path + ".weight"}
            value={role.weight}
            set={(weight) => set({ weight })}
          />
        )}
        {draft.tank_share < 1 && id !== "tank" && (
          <Amount
            label="Defence weight"
            step="any"
            path={path + ".defence_weight"}
            value={defenceWeight(id, role)}
            set={(defence_weight) => set({ defence_weight })}
          />
        )}
        {id === "tank" && (
          <Amount
            label="Tank defence contribution (%)"
            path="tank_share"
            value={100 * draft.tank_share}
            max={100}
            step="any"
            set={(v) => update(tankContribution(draft.roles, v))}
          />
        )}
        {id === "magic" && <Spells draft={draft} update={update} />}
        {id === "spec" && <Special draft={draft} update={update} />}
      </div>
      <GearEditor
        path={path + ".locks"}
        locks={role.locks}
        set={(locks) => set({ locks })}
      />
      <Checks
        path={path + ".prayers"}
        value={role.prayers}
        set={(prayers) => set({ prayers })}
      />
    </>
  );
}

function Combat({ draft, update }: Editor) {
  const output = regularRoles.reduce(
    (sum, id) => sum + (draft.roles[id]?.weight ?? 0),
    0,
  );
  const defence = Object.entries(draft.roles).reduce(
    (sum, [id, r]) => (id === "tank" ? sum : sum + defenceWeight(id, r)),
    0,
  );
  const summary = (id: string, role: Role) => {
    if (id === "tank") return share(draft.tank_share, 1) + " defence";
    const attack =
      id === "spec"
        ? (Number.isFinite(draft.energy) ? draft.energy + "%" : "—") + " energy"
        : share(role.weight, output) + " output";
    if (draft.tank_share === 1) return attack;
    return (
      attack +
      " · " +
      share((1 - draft.tank_share) * defenceWeight(id, role), defence) +
      " defence"
    );
  };
  return (
    <section
      className="setup-card setup-combat-multi"
      aria-labelledby="pvp-combat"
    >
      <h3 id="pvp-combat">Combat configurations</h3>
      <GroupIssue path="roles" />
      <div className="pvp-roles">
        {roles.map((id) => {
          const role = draft.roles[id];
          const name = pvpLabel(id);
          return (
            <fieldset key={id} aria-label={name} className="pvp-role">
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!role}
                  disabled={id === "tank"}
                  aria-label={name}
                  onChange={(e) =>
                    update(toggleRole(draft, id, e.target.checked))
                  }
                />
                <strong>{name}</strong>
                {id === "tank" && <small>Required</small>}
              </label>
              {role && (
                <details>
                  <summary>
                    <span className="sr-only">{name} settings · </span>
                    <span className="blue numeric">{summary(id, role)}</span>
                    <small>
                      {Object.keys(role.locks).length}{" "}
                      {Object.keys(role.locks).length === 1 ? "lock" : "locks"}{" "}
                      · {role.prayers.map(title).join(", ") || "No prayers"}
                    </small>
                  </summary>
                  <RoleEditor id={id} draft={draft} update={update} />
                </details>
              )}
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}

function Opponents({ draft, update, presets }: Omit<Props, "errors">) {
  const { targets } = draft;
  const total = targets.reduce((sum, t) => sum + t.weight, 0);
  const full = targets.length >= 64;
  return (
    <section className="setup-card" aria-labelledby="pvp-opponents">
      <h3 id="pvp-opponents">Opponents</h3>
      <p>
        All attacks use this mix. Duplicate an opponent to compare different
        protection prayers.
      </p>
      <GroupIssue path="targets" />
      {targets.map((t, i) => {
        const replace = (v: Target) =>
          update({ targets: targets.map((row, j) => (j === i ? v : row)) });
        const path = "targets." + i;
        return (
          <fieldset
            className="pvp-opponent"
            key={i}
            aria-label={`Opponent ${i + 1} · ${t.name}`}
          >
            <div className="pvp-opponent-row">
              <strong>
                {t.name}{" "}
                <span className="numeric blue">{share(t.weight, total)}</span>
              </strong>
              <Amount
                label="Weight"
                path={path + ".weight"}
                step="any"
                value={t.weight}
                set={(weight) => replace({ ...t, weight })}
              />
              <button
                type="button"
                disabled={full}
                aria-label={"Duplicate " + t.name}
                title="Duplicate opponent"
                onClick={() =>
                  update({
                    targets: [
                      ...targets,
                      { ...t, name: t.name.slice(0, 75) + " copy" },
                    ],
                  })
                }
              >
                <Copy size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={targets.length === 1}
                aria-label={"Remove " + t.name}
                title="Remove opponent"
                onClick={() =>
                  update({ targets: targets.filter((_, j) => j !== i) })
                }
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <details>
              <summary>
                {t.defence} Defence · {t.magic} Magic · Protection{" "}
                {t.protection}
              </summary>
              <OpponentEditor target={t} path={path} onChange={replace} />
            </details>
          </fieldset>
        );
      })}
      <label>
        Add opponent
        <select
          value=""
          disabled={full}
          onChange={(e) =>
            update({ targets: [...targets, presets[Number(e.target.value)]] })
          }
        >
          <option value="" disabled>
            Choose an editable preset
          </option>
          {presets.map((t, i) => (
            <option key={i} value={i}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

function Access({ draft, update, errors }: Omit<Props, "presets">) {
  const [budget, editBudget] = useState(String(draft.budget_gp));
  const byId = (ids: number[]) => Object.fromEntries(ids.map((id) => [id, id]));
  return (
    <section className="setup-card" aria-labelledby="pvp-access">
      <h3 id="pvp-access">Equipment access</h3>
      <Choice
        label="Access"
        path="mode"
        options={Object.keys(EQUIPMENT_ACCESS_LABELS)}
        labels={EQUIPMENT_ACCESS_LABELS}
        value={draft.mode}
        set={(mode) => update({ mode })}
      />
      <GpBudgetInputs
        name="pvp-budget"
        label="Budget (GP)"
        sliderLabel="PvP budget slider"
        value={budget}
        presets
        error={errors.budget_gp ?? budgetError(draft.budget_gp)}
        onChange={(text) => {
          const parsed = parseGp(text);
          editBudget(text);
          update({ budget_gp: /^\d+$/.test(parsed) ? Number(parsed) : NaN });
        }}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={draft.include_untradeables}
          onChange={(e) => update({ include_untradeables: e.target.checked })}
        />
        Include untradeables
      </label>
      {draft.mode === "usable" && draft.budget_gp === 0 && (
        <small>
          With a zero budget, no additional gear purchases are allowed.
        </small>
      )}
      <p>
        Global locks apply to every set. Force a slot empty to enforce an
        activity restriction.
      </p>
      <GearEditor
        kind="Global locks"
        locks={draft.locks}
        set={(locks) => update({ locks })}
      />
      <GearEditor
        kind="Exclude"
        path="excluded_item_ids"
        locks={byId(draft.excluded_item_ids)}
        set={(l) => update({ excluded_item_ids: Object.keys(l).map(Number) })}
      />
      <GearEditor
        kind="Assume owned"
        path="assumed_item_ids"
        locks={byId(draft.assumed_item_ids)}
        set={(l) => update({ assumed_item_ids: Object.keys(l).map(Number) })}
      />
    </section>
  );
}

function Switches({ draft, update }: Editor) {
  const space = 28 - draft.reserved_supply_slots;
  return (
    <section className="setup-card" aria-labelledby="pvp-switches">
      <h3 id="pvp-switches">Switches &amp; supplies</h3>
      <p>
        Tank → attack → Tank. Each direction counts equip clicks only.
        Replacements and automatic removals are allowed. Manual unequips are
        excluded.
      </p>
      <div className="pvp-controls">
        <Amount
          label="Actions each way"
          path="max_swaps"
          max={12}
          value={draft.max_swaps}
          set={(max_swaps) => update({ max_swaps })}
        />
        <Amount
          label="Reserved slots"
          path="reserved_supply_slots"
          max={28}
          value={draft.reserved_supply_slots}
          set={(reserved_supply_slots) => update({ reserved_supply_slots })}
        />
        <Choice
          label="Search"
          path="optimization_mode"
          options={["fast", "thorough"]}
          value={draft.optimization_mode}
          set={(optimization_mode) => update({ optimization_mode })}
        />
      </div>
      {Number.isInteger(space) && space >= 0 && space <= 28 && (
        <p>
          <span className="blue">
            {space} gear {space === 1 ? "slot" : "slots"} available
          </span>{" "}
          · Reserve space for runes, supplies and activity items.
        </p>
      )}
      <Checks
        potions
        path="potions"
        value={draft.potions}
        set={(potions) => update({ potions })}
      />
    </section>
  );
}

export function PvpSetup({ draft, update, presets, errors }: Props) {
  return (
    <SetupErrors.Provider value={errors}>
      <div className="setup-core pvp-setup">
        <Combat draft={draft} update={update} />
        <Opponents draft={draft} update={update} presets={presets} />
        <div className="pvp-settings">
          <Access draft={draft} update={update} errors={errors} />
          <Objectives draft={draft} update={update} />
          <Switches draft={draft} update={update} />
        </div>
      </div>
    </SetupErrors.Provider>
  );
}
