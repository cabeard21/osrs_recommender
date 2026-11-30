import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CombatPerformance } from "../api/contracts";
import { performanceMetrics } from "../api/runtime";
import { CombatOptionSummary } from "../components/CombatOptionSummary";

const performance: CombatPerformance = {
  supported: true,
  dps: 4,
  max_hit: 25,
  accuracy: 0.8,
  attack_interval: 2.4,
  bonuses: {},
  limitations: [],
};
const bonus = { item_id: 21742, accuracy_percent: 30, damage_percent: 30 };

it.each([
  [21742, 30],
  [25641, 15],
  [25643, 15],
])("accepts and displays Golembane for item %i", (item_id, percent) => {
  const result: CombatPerformance = {
    ...performance,
    golembane_bonus: {
      item_id,
      accuracy_percent: percent,
      damage_percent: percent,
    },
  };
  expect(performanceMetrics(result).dps).toBe(4);
  render(
    <CombatOptionSummary
      role={{
        style: "melee",
        attackType: "crush",
        stance: "aggressive",
        spell: "fire_strike",
      }}
      weapon={item_id === 21742 ? "Granite hammer" : "Barronite mace"}
      performance={result}
    />,
  );
  expect(screen.getByLabelText("Golembane effect")).toHaveTextContent(
    `+${percent}% attack roll and +${percent}% maximum hit`,
  );
});

it.each([
  { item_id: 25642 },
  { item_id: "21742" },
  { accuracy_percent: 15 },
  { damage_percent: 15 },
])("rejects inconsistent Golembane metadata %j", (invalid) => {
  expect(() =>
    performanceMetrics({
      ...performance,
      golembane_bonus: { ...bonus, ...invalid },
    } as unknown as CombatPerformance),
  ).toThrow(/golembane/);
});

it("accepts missing and null Golembane reports", () => {
  expect(performanceMetrics(performance).dps).toBe(4);
  expect(
    performanceMetrics({ ...performance, golembane_bonus: null }).dps,
  ).toBe(4);
});
