import { Trash2 } from "lucide-react";
import type {
  CombatTarget,
  Draft,
  GearContext,
  Role,
  Style,
  Workspace,
} from "../api/contracts";
import {
  activeTimeWeight,
  fightDuration,
  validationMessage,
} from "../state/setupValidation";
import { CombatOptionsControls } from "./CombatOptionsControls";
import { FieldError, fieldProps } from "./FieldError";
import { ItemSearch } from "./ItemSearch";
import { RoleTargetEditor } from "./RoleTargetEditor";
import { PrayerFields, prayerCatalog } from "./PrayerFields";

const STANCES: Record<Style, string[]> = {
  melee: ["accurate", "aggressive", "controlled", "defensive"],
  ranged: ["accurate", "rapid", "longrange"],
  magic: ["accurate", "defensive"],
};
const FIXTURE_SPELLS = [
  "magic_dart",
  "inferior_demonbane",
  "superior_demonbane",
  "dark_demonbane",
  "iban_blast",
  "fire_strike",
  "wind_wave",
  "water_wave",
  "earth_wave",
  "fire_wave",
  ...["rush", "burst", "blitz", "barrage"].flatMap((tier) =>
    ["smoke", "shadow", "blood", "ice"].map((family) => `${family}_${tier}`),
  ),
];

function UtilityFields({
  role,
  draft,
  onChange,
}: {
  role: Role;
  draft: Draft;
  onChange: (patch: Partial<Role>) => void;
}) {
  const setWeapon = (weapon: number | null) =>
    onChange({ locks: { ...role.locks, weapon } });
  return (
    <div className="raised">
      <details className="control-help">
        <summary>About utility configurations</summary>
        <p>
          Equipment carriage only. No special-attack damage or utility score is
          calculated.
        </p>
      </details>
      <label>
        Parent configuration
        <select
          value={role.parentRole ?? ""}
          onChange={(event) => onChange({ parentRole: event.target.value })}
        >
          <option value="">Choose ordinary parent</option>
          {draft.roles
            .filter(
              (candidate) => candidate.id !== role.id && !candidate.utility,
            )
            .map((candidate) => (
              <option value={candidate.id} key={candidate.id}>
                {candidate.name}
              </option>
            ))}
        </select>
      </label>
      <ItemSearch
        label="Find utility weapon"
        slot="weapon"
        onPick={(item) => setWeapon(item.id)}
      />
      <label>
        Utility weapon physical ID
        <input
          type="number"
          min="1"
          step="1"
          value={role.locks.weapon ?? ""}
          onChange={(event) =>
            setWeapon(event.target.value ? Number(event.target.value) : null)
          }
        />
      </label>
    </div>
  );
}

function FixedCombatFields({
  role,
  context,
  liveMode,
  onChange,
}: {
  role: Role;
  context: GearContext | null;
  liveMode: boolean;
  onChange: (patch: Partial<Role>) => void;
}) {
  const liveSpells = (context?.live?.capabilities.spells ?? []) as {
    id: string;
  }[];
  const spells = liveMode ? liveSpells.map((s) => s.id) : FIXTURE_SPELLS;
  return (
    <>
      {role.style === "melee" && (
        <label>
          Melee attack type
          <select
            value={role.attackType}
            onChange={(e) =>
              onChange({ attackType: e.target.value as Role["attackType"] })
            }
          >
            {["stab", "slash", "crush"].map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        Attack stance
        <select
          value={role.stance}
          onChange={(e) => onChange({ stance: e.target.value })}
        >
          {STANCES[role.style].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {role.style === "magic" && (
        <label>
          Spell
          <select
            value={role.spell}
            onChange={(e) => onChange({ spell: e.target.value })}
          >
            {spells.map((s) => (
              <option key={s} value={s}>
                {s.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

export function RoleFields({
  role,
  index,
  mode,
  draft,
  context,
  liveMode,
  targets,
  onChange,
  onRemove,
  onApplyTargetToAll,
  isTargetSharedByAll,
}: {
  role: Role;
  index: number;
  mode: Workspace;
  draft: Draft;
  context: GearContext | null;
  liveMode: boolean;
  targets: CombatTarget[];
  onChange: (patch: Partial<Role>) => void;
  onRemove: () => void;
  onApplyTargetToAll?: () => void;
  isTargetSharedByAll?: boolean;
}) {
  const isMulti = mode === "multi";
  const hasDependentUtility = draft.roles.some(
    (candidate) => candidate.utility && candidate.parentRole === role.id,
  );
  const noDisciplines =
    !!role.autoDiscipline && role.allowedDisciplines?.length === 0;
  const isAtMinimumRoles = draft.roles.length <= 2;
  const nameError = role.name.trim()
    ? undefined
    : "Configuration name is required.";
  const weightError = validationMessage(() => activeTimeWeight(role.weight));
  const durationError = validationMessage(() =>
    fightDuration(role.fightDurationSeconds),
  );
  return (
    <fieldset>
      <legend className={isMulti ? undefined : "sr-only"}>
        {isMulti ? `Configuration ${index + 1}` : "Combat discipline"}
      </legend>
      {isMulti && (
        <>
          <label>
            Name
            <input
              value={role.name}
              {...fieldProps(`${role.id}-name`, nameError)}
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </label>
          <FieldError id={`${role.id}-name`} message={nameError} />
          <label className="check">
            <input
              type="checkbox"
              checked={role.utility ?? false}
              disabled={!role.utility && hasDependentUtility}
              onChange={(event) =>
                onChange({
                  utility: event.target.checked,
                  ...(event.target.checked ? { safeSpotting: false } : {}),
                  ...(event.target.checked
                    ? {
                        autoDiscipline: false,
                        allowedDisciplines: undefined,
                        combatOptionOptimization: role.autoDiscipline
                          ? role.manualCombatOptionOptimization
                          : role.combatOptionOptimization,
                      }
                    : {}),
                  parentRole: event.target.checked
                    ? draft.roles.find(
                        (candidate) =>
                          candidate.id !== role.id && !candidate.utility,
                      )?.id
                    : undefined,
                })
              }
            />
            Unscored utility configuration
          </label>
          {role.utility ? (
            <UtilityFields role={role} draft={draft} onChange={onChange} />
          ) : (
            <RoleTargetEditor
              role={role}
              draft={draft}
              targets={targets}
              onChange={onChange}
              onApplyToAll={onApplyTargetToAll}
              isSharedByAll={isTargetSharedByAll}
            />
          )}
        </>
      )}
      {!role.utility && (
        <>
          <div
            className="segmented"
            role="group"
            aria-label={`${role.name} discipline`}
          >
            <button
              aria-pressed={!!role.autoDiscipline}
              onClick={() =>
                onChange({
                  autoDiscipline: true,
                  manualCombatOptionOptimization: role.autoDiscipline
                    ? role.manualCombatOptionOptimization
                    : role.combatOptionOptimization,
                  combatOptionOptimization: true,
                  allowedDisciplines: role.allowedDisciplines ?? [
                    "melee",
                    "ranged",
                    "magic",
                  ],
                })
              }
            >
              Auto
            </button>
            {(["melee", "ranged", "magic"] as Style[]).map((style) => (
              <button
                key={style}
                aria-pressed={!role.autoDiscipline && role.style === style}
                onClick={() =>
                  onChange({
                    style,
                    autoDiscipline: false,
                    combatOptionOptimization: role.autoDiscipline
                      ? role.manualCombatOptionOptimization
                      : role.combatOptionOptimization,
                    stance:
                      style === role.style
                        ? role.stance
                        : style === "ranged"
                          ? "rapid"
                          : "accurate",
                  })
                }
              >
                {style}
              </button>
            ))}
          </div>
          {role.autoDiscipline && (
            <fieldset>
              <legend>Allowed combat disciplines</legend>
              {(["melee", "ranged", "magic"] as Style[]).map((style) => (
                <label className="check" key={style}>
                  <input
                    type="checkbox"
                    aria-invalid={noDisciplines || undefined}
                    checked={(
                      role.allowedDisciplines ?? ["melee", "ranged", "magic"]
                    ).includes(style)}
                    onChange={(event) =>
                      onChange({
                        allowedDisciplines: event.target.checked
                          ? [
                              ...(role.allowedDisciplines ?? [
                                "melee",
                                "ranged",
                                "magic",
                              ]),
                              style,
                            ]
                          : (
                              role.allowedDisciplines ?? [
                                "melee",
                                "ranged",
                                "magic",
                              ]
                            ).filter((d) => d !== style),
                      })
                    }
                  />
                  {style}
                </label>
              ))}
              {noDisciplines && (
                <p role="alert" className="field-error">
                  Choose at least one combat discipline.
                </p>
              )}
              <p>
                {isMulti
                  ? "Auto compares every permitted joint discipline combination at full search effort."
                  : "Auto compares each permitted discipline at full search effort. All three can take roughly three manual searches."}
              </p>
            </fieldset>
          )}
          <CombatOptionsControls
            role={
              role.autoDiscipline
                ? { ...role, combatOptionOptimization: true }
                : role
            }
            context={context}
            liveMode={liveMode}
            onChange={onChange}
          />
          {!role.autoDiscipline && role.combatOptionOptimization === false && (
            <FixedCombatFields
              role={role}
              context={context}
              liveMode={liveMode}
              onChange={onChange}
            />
          )}
          <details className="role-modifiers">
            <summary>
              Combat modifiers
              <small>
                {" · "}
                {[
                  role.safeSpotting &&
                    `Safe spotting ≥ ${role.minimumAttackRange ?? 2} tiles`,
                  role.onSlayerTask && "Slayer task",
                  (role.style === "magic" || role.autoDiscipline) &&
                    role.markOfDarkness &&
                    "Mark of Darkness",
                  `${role.fightDurationSeconds || "60"}s status damage`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </summary>
            <label className="check">
              <input
                type="checkbox"
                checked={role.safeSpotting ?? false}
                aria-describedby={`${role.id}-safespot-help`}
                onChange={(event) =>
                  onChange({ safeSpotting: event.target.checked })
                }
              />
              Safe spotting
            </label>
            {role.safeSpotting && (
              <label>
                Minimum attack range
                <select
                  value={role.minimumAttackRange ?? 2}
                  aria-describedby={`${role.id}-safespot-help`}
                  onChange={(event) =>
                    onChange({ minimumAttackRange: Number(event.target.value) })
                  }
                >
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((tiles) => (
                    <option key={tiles} value={tiles}>
                      {tiles} tiles
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p id={`${role.id}-safespot-help`}>
              Require attacks that reach at least {role.minimumAttackRange ?? 2}{" "}
              tiles using your allowed combat options and locks. Choose a
              suitable obstacle or location.
            </p>
            <label>
              Fight duration for status damage (seconds)
              <input
                type="number"
                min="1"
                max="3600"
                step="1"
                data-run-on-enter
                value={role.fightDurationSeconds ?? "60"}
                {...fieldProps(`${role.id}-fight-duration`, durationError)}
                onChange={(event) =>
                  onChange({ fightDurationSeconds: event.target.value })
                }
              />
            </label>
            <FieldError
              id={`${role.id}-fight-duration`}
              message={durationError}
            />
            <p>
              Poison and venom are averaged over this window against a fresh
              target. Configurations are scored independently.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={role.onSlayerTask ?? false}
                aria-describedby={`${role.id}-slayer-help`}
                onChange={(event) =>
                  onChange({ onSlayerTask: event.target.checked })
                }
              />
              On a Slayer task
            </label>
            <p id={`${role.id}-slayer-help`}>
              This target counts toward my current Slayer task.
            </p>
            {(role.style === "magic" || role.autoDiscipline) && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={role.markOfDarkness ?? false}
                    aria-describedby={`${role.id}-mark-help`}
                    onChange={(event) =>
                      onChange({ markOfDarkness: event.target.checked })
                    }
                  />
                  Maintain Mark of Darkness
                </label>
                <p id={`${role.id}-mark-help`}>
                  Applies to demonbane spells only; includes rune upkeep.
                  Refreshes use the selected weapon.
                </p>
                {!!context?.live?.capabilities.mark_of_darkness &&
                  (
                    context.live.capabilities.mark_of_darkness as {
                      available: boolean;
                      reason?: string;
                    }
                  ).available === false && (
                    <p className="notice">
                      {(
                        context.live.capabilities.mark_of_darkness as {
                          reason?: string;
                        }
                      ).reason ?? "Mark of Darkness access is not confirmed."}
                    </p>
                  )}
              </>
            )}
          </details>
          <PrayerFields
            policy={role.prayers}
            catalog={prayerCatalog(context, draft)}
            onChange={(prayers) => onChange({ prayers })}
          />
        </>
      )}
      {isMulti && (
        <>
          {!role.utility && (
            <>
              <label>
                Active-time weight
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  step="any"
                  data-run-on-enter
                  value={role.weight}
                  {...fieldProps(`${role.id}-weight`, weightError)}
                  onChange={(e) => onChange({ weight: e.target.value })}
                />
              </label>
              <FieldError id={`${role.id}-weight`} message={weightError} />
            </>
          )}
          <button disabled={isAtMinimumRoles} onClick={onRemove}>
            <Trash2 size={14} /> Remove configuration
          </button>
          {isAtMinimumRoles && (
            <small>At least two configurations are required.</small>
          )}
        </>
      )}
    </fieldset>
  );
}
