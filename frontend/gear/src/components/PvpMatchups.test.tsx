import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { metricDelta } from "../tradeoff-lab/model";
import { ObjectiveScatter } from "./ObjectiveScatter";
import { formatProbability } from "./probabilityFormat";
import { PvpMatchups } from "./PvpMatchups";
import type { Point, PvpResult } from "./PvpResults";

const rareKO = 0.00000946477080917787;

describe("probability precision", () => {
  it.each([
    [0, "0.00%"],
    [1, "100.00%"],
    [0.25001, "25.00%"],
    [rareKO, "0.000946%"],
    [-0.0000021, "-0.00021%"],
    [1e-12, "1e-10%"],
    [NaN, "—"],
  ] as const)("formats %s as %s", (value, expected) => {
    expect(formatProbability(value)).toBe(expected);
  });

  it("matches the scatter plot description and signed tradeoff deltas", () => {
    const ko = { id: "ko", label: "KO chance", unit: "probability" };
    render(
      <ObjectiveScatter
        axes={[{ id: "dps", label: "DPS" }, ko]}
        points={[
          {
            id: "a",
            score: 1,
            objective_values: { ko: rareKO },
            purchase_cost_gp: 0,
          },
        ]}
        selectedId="a"
        onSelect={() => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: /KO chance: 0.000946%/ }),
    ).toBeVisible();
    const metric = { ...ko, key: "ko", shortLabel: "KO" };
    expect(metricDelta("ko", 0, rareKO, metric)).toBe("-0.000946%");
    expect(metricDelta("ko", rareKO, 0, metric)).toBe("+0.000946%");
  });
});

const first = {
  name: "Ranger",
  weight: 0.75,
  dps: 2,
  damage: 9,
  accuracy: 0.5,
  freeze: 0.4,
  max_hit: 24,
};
const magic = {
  equipment: {},
  attack: "ice_rush",
  stance: "manual",
  rolls: {},
  energy: 0,
  matchups: [
    first,
    {
      ...first,
      name: "Tank opponent",
      weight: 0.25,
      dps: 1,
      damage: 5,
      accuracy: 0.1,
      freeze: 0,
    },
  ],
};
const point: Point = {
  id: "a",
  score: 1.75,
  aggregate_score: 80,
  objective_values: { dps: 1.75, freeze: 0.3 },
  loadouts: {
    tank: { ...magic, matchups: [] },
    magic,
    spec: { ...magic, energy: 50 },
  },
  ko_curve: Array.from({ length: 99 }, (_, i) => (i < 59 ? 0.25 : rareKO)),
  ko_by_target: [rareKO / 0.75, 0],
  transitions: [],
  purchase_cost_gp: 0,
  maximum_actions: 1,
  max_gear_inventory_slots: 3,
};
const result: PvpResult = {
  frontiers: [{ limit: 1, points: [point] }],
  references: { dps: 1.75, freeze: 0.3 },
  warnings: [],
  diagnostics: {},
  model_version: "v1",
  fingerprint: "test",
  scenario: {
    roles: { tank: { prayers: [], weight: 0 } },
    objectives: { dps: 3, freeze: 0 },
    ko_hp: 60,
    opener: "weighted",
    tank_share: 1,
    max_swaps: 1,
    reserved_supply_slots: 18,
    potions: [],
    freeze_spell: "ice_rush",
  },
};

describe("PvP matchups", () => {
  it("weights each style by its opponents, and keeps spec damage separate", () => {
    render(<PvpMatchups point={point} result={result} />);
    const average = within(
      screen.getByRole("region", { name: "Weighted opponent average" }),
    );
    expect(average.getByText("1.75")).toBeVisible();
    expect(average.getByText("30.00%")).toBeVisible();
    expect(average.getAllByText("40.00%")).toHaveLength(2);
    expect(average.getByText("Expected spec damage")).toBeVisible();
    expect(average.getByText("8")).toBeVisible();
    expect(average.getByText("0.000946%")).toBeVisible();
  });

  it("expands opponents and includes freeze details for a zero-weight freeze goal", () => {
    render(<PvpMatchups point={point} result={result} />);
    expect(screen.getByText(/2.5 casts on average/)).toHaveTextContent(
      "64.00% within two",
    );
    expect(screen.getAllByText("Maximum hit")[0]).toBeVisible();
    expect(screen.getByText(/∞ casts on average/)).not.toBeVisible();
    fireEvent.click(screen.getByText("Tank opponent"));
    expect(screen.getByText(/∞ casts on average/)).toBeVisible();
  });

  it("inspects KO probability without changing the submitted threshold", () => {
    render(<PvpMatchups point={point} result={result} />);
    const slider = screen.getByRole("slider", { name: "Inspect KO chance" });
    expect(slider).toHaveAttribute("aria-valuetext", "60 HP · 0.000946%");
    fireEvent.change(slider, { target: { value: "40" } });
    expect(slider).toHaveAttribute("aria-valuetext", "40 HP · 25.00%");
    expect(screen.getByText("40 HP · 25.00%")).toBeVisible();
    expect(screen.getByText("Run threshold · 60 HP")).toBeVisible();
    expect(
      screen.getByRole("img", { name: /KO probability from 1 to 99 HP/ }),
    ).toBeVisible();
  });

  it("keeps the inspected HP between setups and resets it on a new run", () => {
    const { rerender } = render(<PvpMatchups point={point} result={result} />);
    fireEvent.change(screen.getByRole("slider"), { target: { value: "40" } });
    rerender(
      <PvpMatchups
        point={{ ...point, id: "b", ko_curve: Array(99).fill(0.1) }}
        result={result}
      />,
    );
    expect(screen.getByText("40 HP · 10.00%")).toBeVisible();
    rerender(
      <PvpMatchups
        point={point}
        result={{
          ...result,
          fingerprint: "new",
          scenario: { ...result.scenario, ko_hp: 45, opener: "magic" },
        }}
      />,
    );
    expect(screen.getByText("45 HP · 25.00%")).toBeVisible();
    expect(screen.getByText(/Magic opener/)).toBeVisible();
  });

  it("omits absent freeze and special attack metrics", () => {
    render(
      <PvpMatchups
        point={{
          ...point,
          loadouts: { magic },
          ko_curve: [],
          ko_by_target: [],
        }}
        result={{
          ...result,
          scenario: { ...result.scenario, objectives: { dps: 1 } },
        }}
      />,
    );
    expect(screen.queryByText(/freeze/i)).toBeNull();
    expect(screen.queryByText(/KO chance/)).toBeNull();
    expect(screen.queryByText("Expected spec damage")).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
  });
});
