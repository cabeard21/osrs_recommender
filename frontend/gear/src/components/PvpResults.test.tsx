import { describe, expect, it } from "vitest";
import { aggregate } from "./PvpResults";

describe("Tribrid aggregate", () => {
  it("uses common references and excludes zero-only dimensions", () => {
    expect(
      aggregate(
        { def: 100, dps: 5, ko: 0 },
        { def: 100, dps: 10, ko: 0 },
        { def: 1, dps: 1, ko: 1 },
      ),
    ).toBeCloseTo(75);
    expect(
      aggregate(
        { def: 100, dps: 5 },
        { def: 100, dps: 10 },
        { def: 0, dps: 2 },
      ),
    ).toBeCloseTo(50);
    expect(aggregate({ ko: 0 }, { ko: 0 }, { ko: 0 })).toBe(0);
  });
});
import { render, screen, fireEvent } from "@testing-library/react";
import { PvpResults, type PvpResult } from "./PvpResults";
import { pvpLabel } from "./pvpLabels";

it("labels objectives consistently with the setup controls", () => {
  expect(pvpLabel("defence_roll:minimum:ranged+magic")).toBe(
    "Minimum defence roll — Ranged / Magic",
  );
  expect(pvpLabel("melee_dps")).toBe("Melee DPS");
  expect(pvpLabel("ko")).toBe("KO chance");
});
const attack = {
  equipment: { weapon: 1 },
  attack: "slash",
  stance: "controlled",
  rolls: { magic: 200 },
  energy: 0,
  matchups: [
    {
      name: "Tank opponent",
      weight: 1,
      accuracy: 0.6,
      freeze: 0.5,
      damage: 24,
      dps: 8,
      max_hit: 60,
    },
  ],
};
const point = {
  id: "a",
  score: 8,
  aggregate_score: 80,
  objective_values: { dps: 8, freeze: 0.5 },
  loadouts: {
    tank: { ...attack, matchups: [] },
    magic: attack,
    spec: { ...attack, energy: 50 },
  },
  ko_curve: Array(99).fill(0.38),
  ko_by_target: [0.38],
  transitions: [
    {
      from_role: "tank",
      to_role: "magic",
      actions: [
        {
          operation: "equip" as const,
          slot: "weapon",
          item_id: 1,
          automatically_removed: [3],
          gear_inventory_slots: 3,
        },
      ],
      action_count: 1,
      changed_slots: 1,
      max_gear_inventory_slots: 3,
    },
  ],
  purchase_cost_gp: 100,
  maximum_actions: 1,
  max_gear_inventory_slots: 3,
};
const result: PvpResult = {
  frontiers: [
    { limit: 0, points: [] },
    {
      limit: 1,
      points: [
        point,
        {
          ...point,
          id: "b",
          score: 4,
          objective_values: { dps: 4, freeze: 1 },
        },
      ],
    },
    { limit: null, points: [point] },
  ],
  references: { dps: 8, freeze: 1 },
  warnings: ["Generic PvP"],
  diagnostics: {},
  model_version: "v1",
  fingerprint: "test",
  scenario: {
    roles: { tank: { prayers: ["steel_skin"], weight: 0 } },
    objectives: { dps: 3, freeze: 1 },
    ko_hp: 60,
    opener: "weighted",
    tank_share: 1,
    max_swaps: 1,
    reserved_supply_slots: 18,
    potions: [],
    freeze_spell: "ice_barrage",
  },
};
it("explores and reranks a joint frontier, keeping references global", () => {
  render(
    <PvpResults names={{ 1: "Abyssal whip", 3: "Shield" }} result={result} />,
  );
  expect(screen.getByText("87.5 / 100")).toBeVisible();
  expect(screen.getByText("3 / 10")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Equipment & switches", pressed: true }),
  ).toBeVisible();
  expect(screen.getByText(/auto-remove Shield/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Matchups" }));
  expect(screen.getByText(/within two/)).toBeVisible();
  fireEvent.change(screen.getByRole("slider"), { target: { value: 40 } });
  expect(screen.getByText(/40 HP/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Tradeoffs" }));
  fireEvent.click(screen.getByText("Setup 2"));
  expect(screen.getByText("62.5 / 100")).toBeVisible();
  fireEvent.click(screen.getByText("Equipment & switches"));
  expect(screen.getByText("Selected tribrid setup")).toBeVisible();
  fireEvent.click(screen.getByText("Tradeoffs"));
  expect(
    screen.getByRole("button", { name: "Setup 2", pressed: true }),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText("Reweight Regular DPS"), {
    target: { value: "0" },
  });
  expect(screen.getByText("100 / 100")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Unrestricted/ }));
  expect(screen.getByText("50 / 100")).toBeVisible();
  fireEvent.click(screen.getByText("Restore run weights"));
  fireEvent.click(screen.getByText("Parallel coordinates"));
  expect(screen.getByLabelText(/objective parallel coordinates/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: /Parallel select Setup 1:/ }),
  ).toHaveAccessibleName(/GP/);
  fireEvent.click(screen.getByText(/0 actions/));
  expect(screen.getByText(/No feasible/)).toBeVisible();
});

it("shows only evaluated freeze metrics and compares alternative equipment", () => {
  const first = {
    ...point,
    loadouts: {
      ...point.loadouts,
      tank: { ...point.loadouts.tank, equipment: { weapon: 2 } },
    },
  };
  render(
    <PvpResults
      names={{ 2: "Defensive sword", 1: "Whip", 3: "Shield" }}
      result={{
        ...result,
        scenario: { ...result.scenario, objectives: { dps: 1 } },
        references: { dps: 8 },
        frontiers: [
          {
            limit: 1,
            points: [
              first,
              { ...point, id: "b", objective_values: { dps: 7 } },
            ],
          },
        ],
      }}
    />,
  );
  expect(screen.queryByText(/within two/)).toBeNull();
  fireEvent.click(screen.getByText("Tradeoffs"));
  fireEvent.click(screen.getByText("Pin for comparison"));
  fireEvent.click(screen.getByText("Setup 2"));
  expect(screen.getByText(/Defensive sword → Whip/)).toBeVisible();
});
it("re-ranks unseen setups and navigates more than one page", () => {
  const points = Array.from({ length: 21 }, (_, i) => ({
    ...point,
    id: String(i),
    objective_values: { dps: 8 - i / 5, freeze: 0.5 + i / 40 },
    transitions: [],
    maximum_actions: 0,
    loadouts: { tank: point.loadouts.tank, magic: point.loadouts.magic },
    ko_curve: [],
  }));
  render(
    <PvpResults
      result={{ ...result, frontiers: [{ limit: 1, points }] }}
      names={{}}
    />,
  );
  fireEvent.click(screen.getByText("Tradeoffs"));
  fireEvent.click(screen.getByText("Next setups"));
  expect(screen.getByText("Setup 21")).toBeVisible();
  fireEvent.click(screen.getByText("Setup 21"));
  fireEvent.click(screen.getByText("Equipment & switches"));
  fireEvent.click(screen.getByText("Tradeoffs"));
  expect(
    screen.getByRole("button", { name: "Setup 21", pressed: true }),
  ).toBeVisible();
  fireEvent.click(screen.getByText("Previous setups"));
  fireEvent.click(screen.getByRole("button", { name: /Select tradeoff 20,/ }));
  expect(
    screen.getByRole("button", { name: "Setup 21", pressed: true }),
  ).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: "View selected equipment" }),
  );
  expect(
    screen.getByRole("button", { name: "Equipment & switches", pressed: true }),
  ).toHaveFocus();
  fireEvent.click(screen.getByText("Tradeoffs"));
  fireEvent.change(screen.getByLabelText("Reweight Regular DPS"), {
    target: { value: "0" },
  });
  expect(screen.getByText("100 / 100")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Reweight Freeze chance"), {
    target: { value: "0" },
  });
  expect(screen.getByRole("alert")).toBeVisible();
});
