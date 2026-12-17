import { initialDraft, roles, type Draft } from "./PvpGoals";
import type { PvpResult } from "./PvpResults";

const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const texts = (v: unknown) =>
  Array.isArray(v) && v.every((i) => typeof i === "string" && !!i.trim());
const ids = (v: unknown) => Array.isArray(v) && v.every(Number.isSafeInteger);
const locks = (v: unknown) =>
  record(v) &&
  Object.keys(v).every((k) => !!k.trim()) &&
  Object.values(v).every((i) => i === null || Number.isSafeInteger(i));

// Validate the stored shape before rendering it; editable constraints are checked by the setup.
function compatible(value: unknown): value is Draft {
  if (!record(value)) return false;
  const defaults = initialDraft([]);
  return (
    Object.entries(defaults).every(
      ([key, v]) => typeof value[key] === typeof v && value[key] !== "",
    ) &&
    record(value.roles) &&
    !!value.roles.tank &&
    Object.entries(value.roles).every(
      ([id, r]) =>
        roles.includes(id) &&
        record(r) &&
        locks(r.locks) &&
        texts(r.prayers) &&
        typeof r.weight === "number" &&
        (r.defence_weight === undefined ||
          typeof r.defence_weight === "number"),
    ) &&
    record(value.objectives) &&
    Object.entries(value.objectives).every(
      ([k, w]) =>
        typeof w === "number" &&
        (!k.startsWith("defence_roll:") ||
          /^defence_roll:(minimum|mean):[a-z+]+$/.test(k)),
    ) &&
    locks(value.locks) &&
    ids(value.excluded_item_ids) &&
    ids(value.assumed_item_ids) &&
    texts(value.potions) &&
    Array.isArray(value.targets) &&
    value.targets.length > 0 &&
    value.targets.length <= 64 &&
    value.targets.every(
      (t) =>
        record(t) &&
        typeof t.name === "string" &&
        texts(t.prayers) &&
        typeof t.stance === "string" &&
        typeof t.protection === "string" &&
        locks(t.equipment) &&
        (t.bonuses === null ||
          (record(t.bonuses) &&
            Object.values(t.bonuses).every(Number.isFinite))) &&
        [
          "magic",
          "defence",
          "defence_boost",
          "magic_boost",
          "hitpoints",
          "weight",
        ].every((k) => Number.isFinite(t[k])),
    )
  );
}

export function loadPvpDraft(key: string): Draft {
  const value = JSON.parse(localStorage.getItem(key) ?? "null");
  if (!compatible(value))
    throw new Error("No compatible PvP setup saved for this account.");
  return value;
}

export function downloadPvp(
  draft: Draft,
  version: string,
  accepted?: { result: PvpResult; draft: Draft },
) {
  // Always pair a retained result with the settings used for that search.
  const handoff = {
    scenario: accepted?.draft ?? draft,
    result: accepted?.result,
    model_version: accepted?.result.model_version ?? version,
    ...(accepted && JSON.stringify(accepted.draft) !== JSON.stringify(draft)
      ? { draft }
      : {}),
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(handoff, null, 2)], { type: "application/json" }),
  );
  link.download = "pvp-tribrid.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
