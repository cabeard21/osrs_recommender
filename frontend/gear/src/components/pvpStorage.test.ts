import { afterEach, expect, it, vi } from "vitest";
import { initialDraft } from "./PvpGoals";
import { downloadPvp, loadPvpDraft } from "./pvpStorage";
import type { PvpResult } from "./PvpResults";

const draft = initialDraft([
  {
    name: "Ranger",
    weight: 1,
    defence: 99,
    magic: 99,
    hitpoints: 99,
    defence_boost: 0,
    magic_boost: 0,
    stance: "accurate",
    prayers: [],
    protection: "none",
    equipment: { body: 2503 },
    bonuses: null,
  },
]);
const key = "gear.pvp.v1.123";
afterEach(() => {
  localStorage.removeItem(key);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reads the existing account setup, including empty locks, and rejects malformed saved controls", () => {
  const valid = {
    ...draft,
    locks: { cape: null },
    potions: ["ranging"],
    roles: {
      ...draft.roles,
      tank: { ...draft.roles.tank, prayers: ["steel_skin"] },
    },
  };
  localStorage.setItem(key, JSON.stringify(valid));
  expect(loadPvpDraft(key)).toEqual(valid);
  for (const invalid of [
    null,
    { ...valid, potions: [""] },
    { ...valid, locks: { "": 12 } },
    { ...valid, objectives: { "defence_roll:broken": 1 } },
    { ...valid, targets: [{ ...draft.targets[0], equipment: null }] },
  ]) {
    localStorage.setItem(key, JSON.stringify(invalid));
    expect(() => loadPvpDraft(key)).toThrow(/No compatible/);
  }
});

it("exports an unsubmitted draft or a matching scenario and result with separate edits", async () => {
  vi.useFakeTimers();
  const createObjectURL = vi.fn((_file: Blob) => "blob:test");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const accepted = {
    draft,
    result: { model_version: "v1", fingerprint: "first" } as PvpResult,
  };
  const edited = { ...draft, max_swaps: 2 };
  downloadPvp(draft, "v2");
  downloadPvp(draft, "v2", accepted);
  downloadPvp(edited, "v2", accepted);
  vi.runAllTimers();
  expect(revokeObjectURL).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
  const files = await Promise.all(
    createObjectURL.mock.calls.map(
      ([blob]) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(JSON.parse(String(reader.result)));
          reader.readAsText(blob);
        }),
    ),
  );
  expect(files).toEqual([
    { scenario: draft, model_version: "v2" },
    { scenario: draft, model_version: "v1", result: accepted.result },
    {
      scenario: draft,
      model_version: "v1",
      result: accepted.result,
      draft: edited,
    },
  ]);
});
