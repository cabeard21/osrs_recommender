import { createContext, useContext, useEffect, useId, useState } from "react";
import {
  slots,
  type Slot,
  type Item,
  type PrayerDefinition,
} from "../api/contracts";
import { apiSlot } from "../api/optimizationRequest";
import { useGear } from "../state/GearProvider";
import { contextPrayers } from "./PrayerFields";
import {
  conflictingPrayer,
  isPrayerAvailable,
  prayerDisplayName,
  prayerReasonText,
} from "./prayerFormat";
import { FieldError, fieldProps } from "./FieldError";

export const Names = createContext<Record<number, string>>({});
export const SetupErrors = createContext<Record<string, string>>({});
function useIssue(path: string) {
  const id = useId();
  const errors = useContext(SetupErrors);
  const message = path ? errors[path] : undefined;
  return {
    props: fieldProps(id, message),
    feedback: <FieldError id={id} message={message} />,
  };
}
export function GroupIssue({ path }: { path: string }) {
  const message = useContext(SetupErrors)[path];
  if (!message) return null;
  return (
    <p className="field-error" aria-invalid="true" tabIndex={-1}>
      {message}
    </p>
  );
}
export type Locks = Record<string, number | null>;
export type Target = {
  name: string;
  weight: number;
  defence: number;
  magic: number;
  hitpoints: number;
  defence_boost: number;
  magic_boost: number;
  stance: string;
  prayers: string[];
  protection: string;
  equipment: Record<string, number>;
  bonuses: Record<string, number> | null;
};
export const styles = ["stab", "slash", "crush", "ranged", "magic"];
export const title = (s: string) =>
  s.charAt(0).toUpperCase() + s.slice(1).replaceAll("_", " ");
export function Choice({
  label,
  value,
  options,
  set,
  path = "",
  labels,
}: {
  label: string;
  value: string;
  options: string[];
  set: (v: string) => void;
  path?: string;
  labels?: Record<string, string>;
}) {
  const issue = useIssue(path);
  return (
    <div>
      <label>
        {label}
        <select
          {...issue.props}
          value={value}
          onChange={(e) => set(e.target.value)}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {labels?.[o] ?? title(o)}
            </option>
          ))}
        </select>
      </label>
      {issue.feedback}
    </div>
  );
}
export function Amount({
  label,
  value,
  set,
  min = 0,
  max = 1000000,
  step = 1,
  path = "",
}: {
  label: string;
  value: number;
  set: (v: number) => void;
  min?: number;
  max?: number;
  step?: number | string;
  path?: string;
}) {
  const issue = useIssue(path);
  return (
    <div>
      <label>
        {label}
        <input
          {...issue.props}
          type="number"
          required
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => set(e.target.valueAsNumber)}
        />
      </label>
      {issue.feedback}
    </div>
  );
}
export function Checks({
  potions = false,
  value,
  set,
  path,
  opponent = false,
}: {
  potions?: boolean;
  value: string[];
  set: (v: string[]) => void;
  path: string;
  opponent?: boolean;
}) {
  const { state } = useGear();
  const options: PrayerDefinition[] = potions
    ? (state.context?.live?.potion_catalog ?? [])
    : contextPrayers(state.context);
  const selected = options.filter((o) => value.includes(o.id));
  const reason = (o: PrayerDefinition) => {
    if (potions || value.includes(o.id)) return;
    if (!opponent && !isPrayerAvailable(o)) return prayerReasonText(o.reasons);
    const conflict = conflictingPrayer(o, selected);
    if (conflict) return "Conflicts with " + conflict.name;
  };
  return (
    <details>
      <summary>
        {potions ? "Potions" : "Stat prayers"} ·{" "}
        {value.map((id) => prayerDisplayName(id, options)).join(", ") || "None"}
      </summary>
      <GroupIssue path={path} />
      <div className="pvp-controls">
        {options.map((option) => {
          const { id, name } = option;
          const blocker = reason(option);
          return (
            <label className="check" key={id}>
              <input
                type="checkbox"
                aria-label={name}
                disabled={!!blocker}
                checked={value.includes(id)}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...value, id]
                      : value.filter((v) => v !== id),
                  )
                }
              />
              <span>
                {name}
                {blocker && <small>{blocker}</small>}
              </span>
            </label>
          );
        })}
        {value
          .filter((id) => !options.some((o) => o.id === id))
          .map((id) => (
            <button
              type="button"
              key={id}
              onClick={() => set(value.filter((v) => v !== id))}
            >
              Remove {title(id)}
            </button>
          ))}
      </div>
    </details>
  );
}

export function GearEditor({
  locks,
  set,
  kind = "Locks",
  path = "locks",
}: {
  locks: Locks;
  set: (l: Locks) => void;
  kind?: string;
  path?: string;
}) {
  const { client } = useGear();
  const names = useContext(Names);
  const [slot, select] = useState<Slot>("weapon");
  const [query, search] = useState("");
  const [items, found] = useState<Item[]>([]);
  const [error, fail] = useState("");
  const byId = kind === "Exclude" || kind === "Assume owned";
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (query.trim())
        client
          .browseItems?.(slot, query, 0)
          .then((page) => {
            if (active) found(page.items);
          })
          .catch((e) => {
            if (active) fail(e.message);
          });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [slot, query, client]);
  const add = (id: number | null) => {
    set({
      ...locks,
      [byId ? String(id) : apiSlot(slot)]: id,
    });
    search("");
    found([]);
  };
  return (
    <details>
      <summary>
        {kind} · {Object.keys(locks).length}{" "}
        {Object.keys(locks).length === 1 ? "item" : "items"}
      </summary>
      <GroupIssue path={path} />
      <div className="button-row">
        {Object.entries(locks).map(([key, id]) => {
          const label =
            (byId ? "" : title(key) + " · ") +
            (id === null ? "Empty" : (names[id] ?? "#" + id));
          return (
            <button
              type="button"
              aria-label={"Remove " + label}
              key={key}
              onClick={() =>
                set(
                  Object.fromEntries(
                    Object.entries(locks).filter(([k]) => k !== key),
                  ),
                )
              }
            >
              {label} ×
            </button>
          );
        })}
      </div>
      <div className="pvp-controls">
        <Choice
          label="Slot"
          options={[...slots]}
          value={slot}
          set={(s) => {
            select(s as Slot);
            found([]);
          }}
        />
        <label>
          Find by name
          <input
            value={query}
            onChange={(e) => {
              search(e.target.value);
              found([]);
              fail("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
        </label>
        {!byId && kind !== "Equipment" && (
          <button type="button" onClick={() => add(null)}>
            Force empty
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="button-row">
        {items.map((i) => (
          <button type="button" key={i.id} onClick={() => add(i.id)}>
            {i.name} #{i.id}
          </button>
        ))}
      </div>
    </details>
  );
}

export function OpponentEditor({
  target,
  onChange,
  path = "targets.0",
}: {
  target: Target;
  onChange: (t: Target) => void;
  path?: string;
}) {
  const change = (p: Partial<Target>) => onChange({ ...target, ...p });
  const b = target.bonuses;
  const name = useIssue(path + ".name");
  return (
    <>
      <GroupIssue path={path} />
      <div className="pvp-controls">
        <div>
          <label>
            Name
            <input
              required
              maxLength={80}
              {...name.props}
              value={target.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          {name.feedback}
        </div>
        <Choice
          label="Stat template"
          value="custom"
          options={["custom", "mid", "high", "max"]}
          set={(v) =>
            v !== "custom" &&
            change({
              defence: v === "mid" ? 75 : v === "high" ? 90 : 99,
              magic: v === "mid" ? 80 : v === "high" ? 94 : 99,
            })
          }
        />
        {(
          [
            "defence",
            "magic",
            "hitpoints",
            "defence_boost",
            "magic_boost",
          ] as const
        ).map((key) => (
          <Amount
            key={key}
            path={path + "." + key}
            label={
              key === "hitpoints"
                ? "Hitpoints (reference only, KO uses the global threshold)"
                : title(key)
            }
            value={target[key]}
            min={key.includes("boost") ? -98 : 1}
            max={key === "hitpoints" ? 255 : 99}
            set={(v) => change({ [key]: v })}
          />
        ))}
        <Choice
          label="Stance"
          path={path + ".stance"}
          options={[
            "accurate",
            "aggressive",
            "controlled",
            "defensive",
            "rapid",
            "longrange",
          ]}
          value={target.stance}
          set={(stance) => change({ stance })}
        />
        <Choice
          label="Protection"
          path={path + ".protection"}
          options={["none", "melee", "ranged", "magic"]}
          value={target.protection}
          set={(protection) => change({ protection })}
        />
      </div>
      <Checks
        opponent
        path={path + ".prayers"}
        value={target.prayers}
        set={(prayers) => change({ prayers })}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={!!b}
          onChange={(e) =>
            change({
              equipment: {},
              bonuses: e.target.checked
                ? Object.fromEntries(styles.map((s) => [s, 0]))
                : null,
            })
          }
        />
        Enter defence bonuses directly
      </label>
      <small>
        Changing entry mode clears this opponent’s gear and bonuses.
      </small>
      {b ? (
        <div className="pvp-controls">
          {styles.map((s) => (
            <Amount
              key={s}
              label={title(s) + " defence bonus"}
              path={path + ".bonuses." + s}
              value={b[s] ?? 0}
              min={-1000}
              max={1000}
              set={(v) => change({ bonuses: { ...b, [s]: v } })}
            />
          ))}
        </div>
      ) : (
        <GearEditor
          kind="Equipment"
          path={path + ".equipment"}
          locks={target.equipment}
          set={(equipment) =>
            change({ equipment: equipment as Record<string, number> })
          }
        />
      )}
    </>
  );
}
