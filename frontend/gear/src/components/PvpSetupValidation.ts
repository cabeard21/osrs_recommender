import type { GearContext, PrayerDefinition } from "../api/contracts";
import { contextPrayers } from "./PrayerFields";
import { conflictingPrayer, isPrayerAvailable } from "./prayerFormat";
import type { Locks, Target } from "./PvpFields";
import type { Draft, Role } from "./PvpGoals";

type Issue = [string, string | false | undefined];
export const regularRoles = ["melee", "ranged", "magic"];
export const ice = ["ice_rush", "ice_burst", "ice_blitz", "ice_barrage"];
export const share = (value: number, total: number) =>
  total > 0 && Number.isFinite(value)
    ? ((100 * value) / total).toFixed(1) + "%"
    : "—";
export const defenceWeight = (id: string, role: Role) =>
  role.defence_weight ?? (id === "spec" ? 0 : role.weight);

export function range(value: number, min: number, max: number, whole = true) {
  const valid =
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!whole || Number.isSafeInteger(value));
  return (
    !valid &&
    `Enter a ${whole ? "whole number" : "number"} from ${min} to ${max}.`
  );
}
const weightError = (v: number) => range(v, 0, 1_000_000, false);

export function tankContribution(roles: Draft["roles"], percent: number) {
  const tank_share = percent / 100;
  if (tank_share !== 1) return { tank_share };
  // Once only Tank contributes, incomplete attack weights are no longer editable.
  return {
    tank_share,
    roles: Object.fromEntries(
      Object.entries(roles).map(([id, role]) => [
        id,
        role.defence_weight !== undefined && weightError(role.defence_weight)
          ? { ...role, defence_weight: undefined }
          : role,
      ]),
    ),
  };
}

export function budgetError(gp: number) {
  return !Number.isSafeInteger(gp) || gp < 0
    ? "Enter a nonnegative GP amount such as 500k or 10m."
    : undefined;
}

function prayerError(
  ids: string[],
  catalog: PrayerDefinition[],
  opponent = false,
) {
  if (!ids.length || !catalog.length) return;
  const selected = catalog.filter((p) => ids.includes(p.id));
  if (selected.length !== ids.length)
    return "Choose prayers from the current catalog.";
  if (selected.some((p) => conflictingPrayer(p, selected)))
    return "Choose compatible stat prayers.";
  if (!opponent && selected.some((p) => !isPrayerAvailable(p)))
    return "Remove prayers unavailable to your account.";
}

function lockError(locks: Locks, draft: Draft) {
  if (
    Object.keys(locks).some(
      (key) => key in draft.locks && draft.locks[key] !== locks[key],
    )
  )
    return "Resolve the conflict with the global slot lock.";
  if (
    Object.values(locks).some(
      (id) => id !== null && draft.excluded_item_ids.includes(id),
    )
  )
    return "Remove this lock or allow the excluded item.";
}

function targetIssues(
  t: Target,
  i: number,
  prayers: PrayerDefinition[],
): Issue[] {
  const key = "targets." + i + ".";
  return [
    [
      key + "name",
      (!t.name.trim() || t.name.length > 80) &&
        "Enter a name up to 80 characters.",
    ],
    [key + "weight", weightError(t.weight)],
    [key + "hitpoints", range(t.hitpoints, 1, 255)],
    [key + "defence", range(t.defence, 1, 99)],
    [key + "magic", range(t.magic, 1, 99)],
    [key + "defence_boost", range(t.defence_boost, 1 - t.defence, 99)],
    [key + "magic_boost", range(t.magic_boost, 1 - t.magic, 99)],
    [key + "prayers", prayerError(t.prayers, prayers, true)],
    ...Object.entries(t.bonuses ?? {}).map<Issue>(([style, number]) => [
      key + "bonuses." + style,
      range(number, -1000, 1000),
    ]),
  ];
}

function roleIssues(d: Draft, prayers: PrayerDefinition[]): Issue[] {
  const attacks = Object.entries(d.roles).filter(([id]) => id !== "tank");
  return [
    [
      "roles",
      !regularRoles.some((id) => d.roles[id]?.weight > 0) &&
        "Enable a regular attack with positive output weight.",
    ],
    [
      "tank_share",
      range(d.tank_share * 100, 0, 100, false) ||
        (d.tank_share < 1 &&
          !attacks.some(([id, role]) => defenceWeight(id, role) > 0) &&
          "Give an attack set a positive defence weight."),
    ],
    ["locks", lockError(d.locks, d)],
    ...Object.entries(d.roles).flatMap(([id, role]): Issue[] => {
      const key = "roles." + id + ".";
      return [
        [key + "weight", weightError(role.weight)],
        [
          key + "defence_weight",
          role.defence_weight !== undefined && weightError(role.defence_weight),
        ],
        [key + "locks", lockError(role.locks, d)],
        [key + "prayers", prayerError(role.prayers, prayers)],
      ];
    }),
  ];
}

export function validatePvp(
  draft: Draft,
  context?: GearContext | null,
): Record<string, string> {
  const prayers = contextPrayers(context ?? null);
  const needsIce = draft.roles.magic && "freeze" in draft.objectives;
  const ancient = /^(ice|smoke|shadow|blood)_(rush|burst|blitz|barrage)$/.test(
    draft.spell,
  );
  const issues: Issue[] = [
    ...roleIssues(draft, prayers),
    [
      "spell",
      needsIce &&
        !ancient &&
        draft.spell !== "powered" &&
        "Choose an Ancient spell or powered attack, or remove Freeze chance.",
    ],
    ["energy", range(draft.energy, 0, 100)],
    ["ko_hp", range(draft.ko_hp, 1, 99)],
    [
      "targets",
      !draft.targets.some((t) => t.weight > 0) &&
        "Give at least one opponent positive weight.",
    ],
    ...draft.targets.flatMap((t, i) => targetIssues(t, i, prayers)),
    ["budget_gp", budgetError(draft.budget_gp)],
    [
      "objectives",
      !Object.values(draft.objectives).some((w) => w > 0) &&
        "Give at least one objective positive weight.",
    ],
    ...Object.entries(draft.objectives).map<Issue>(([key, value]) => [
      "objectives." + key,
      weightError(value),
    ]),
    ["max_swaps", range(draft.max_swaps, 0, 12)],
    ["reserved_supply_slots", range(draft.reserved_supply_slots, 0, 28)],
  ];
  return Object.fromEntries(
    issues.filter((issue): issue is [string, string] => !!issue[1]),
  );
}
