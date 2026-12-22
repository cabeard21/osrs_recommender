import { saveSetup, readSavedSetups } from "../state/savedSetups";
import { expect, it } from "vitest";
import { optimizationRequest } from "../api/optimizationRequest";
import {
  initialState,
  reducer,
  newDraft,
  normalize,
  newRole,
} from "../state/scenario";
import { targetFieldErrors } from "../state/setupValidation";

const target = {
  name: "Test",
  defence_level: 1,
  magic_level: 4,
  bonuses: { ranged: 18 },
  ranged_light: 12,
  damage_cap: 30,
  weakness_element: "water" as const,
  traits: ["dragon", "demon", "vampyre2"],
};

function submit(inputs: Record<string, string>, multi: boolean) {
  const draft = newDraft();
  const patch = { combatTarget: structuredClone(target), targetInputs: inputs };
  if (multi) draft.roles = [{ ...newRole(1), ...patch }, newRole(2)];
  else Object.assign(draft, patch, { target: target.name });
  return optimizationRequest(normalize(draft, "snapshot")).roles[0].target;
}

it("submits identical effective stats for custom Single and Multi targets", () => {
  const inputs = {
    "bonuses.magic": "-100",
    ranged_light: "",
    ranged_heavy: "0",
    damage_cap: "",
    weakness_percent: "50",
    demonbane_vulnerability_percent: "0",
    magic_level: "72",
    flat_armour: "-2",
  };
  const single = submit(inputs, false);
  expect(single).toEqual(submit(inputs, true));
  expect(single).toMatchObject({
    bonuses: { magic: -100, ranged: 18 },
    ranged_heavy: 0,
    magic_level: 72,
    traits: target.traits,
    weakness_percent: 50,
    demonbane_vulnerability_percent: 0,
    flat_armour: -2,
  });
  expect(single).not.toHaveProperty("damage_cap");
  expect(single).not.toHaveProperty("ranged_light");
});

it.each([
  ["magic_level", ""],
  ["bonuses.stab", "-101"],
  ["ranged_standard", "1.5"],
  ["weakness_percent", "1001"],
  ["demonbane_vulnerability_percent", "1001"],
  ["damage_cap", "0"],
])("blocks invalid %s in both modes with inline feedback", (key, value) => {
  const inputs = { [key]: value };
  expect(targetFieldErrors(target, inputs)[key]).toBeTruthy();
  for (const multi of [false, true])
    expect(() => submit(inputs, multi)).toThrow();
});

it("blocks conflicting vampyre tiers from restored targets", () => {
  expect(
    targetFieldErrors({ ...target, traits: ["vampyre1", "vampyre2"] }).traits,
  ).toBeTruthy();
});

it("uses corrected Multi targets after seeding from invalid Single edits", () => {
  const state = initialState();
  state.single.draft.combatTarget = { ...target, magic_level: 10001 };
  state.single.draft.targetInputs = { magic_level: "10001" };
  const { draft } = reducer(state, { type: "navigate", mode: "multi" }).multi;
  expect(() => normalize(draft, "snapshot")).toThrow(/magic level/i);
  const fixed = {
    ...draft,
    roles: draft.roles.map((role) => ({
      ...role,
      combatTarget: target,
      targetInputs: { magic_level: "4" },
    })),
  };
  expect(
    optimizationRequest(normalize(fixed, "snapshot")).roles.map(
      (r) => r.target.magic_level,
    ),
  ).toEqual([4, 4]);
});

it.each(["single", "multi"] as const)(
  "round-trips advanced %s targets through named setups",
  (mode) => {
    const state = initialState();
    state.single.draft = {
      ...state.single.draft,
      target: target.name,
      combatTarget: {
        ...target,
        weakness_percent: 50,
        demonbane_vulnerability_percent: 70,
      },
      targetInputs: { ranged_heavy: "0" },
    };
    const draft = reducer(state, { type: "navigate", mode })[mode].draft;
    saveSetup("Combat profile", mode, draft, sessionStorage);
    const restored = readSavedSetups(sessionStorage)[0].draft;
    expect(
      optimizationRequest(normalize(restored, "snapshot")).roles.map(
        (role) => role.target,
      ),
    ).toEqual(
      draft.roles.map(() => ({
        ...state.single.draft.combatTarget,
        ranged_heavy: 0,
      })),
    );
  },
);
