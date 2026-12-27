import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CombatPerformance } from "../api/contracts";
import { performanceMetrics } from "../api/runtime";
import { CombatOptionSummary } from "../components/CombatOptionSummary";

const base: CombatPerformance = {
  supported: true,
  dps: 4,
  max_hit: 30,
  accuracy: 0.8,
  attack_interval: 2.4,
  bonuses: {},
  limitations: [],
};

it.each([5, 10, 15, 20, 25, 30])(
  "shows the selected crystal armour bonus at %i%% accuracy",
  (accuracy) => {
    const report = {
      ...base,
      crystal_armour_bonus: {
        accuracy_percent: accuracy,
        damage_percent: accuracy / 2,
      },
    };
    expect(performanceMetrics(report).dps).toBe(4);
    render(
      <CombatOptionSummary
        role={{
          style: "ranged",
          attackType: "slash",
          stance: "rapid",
          spell: "fire_strike",
        }}
        weapon="Crystal bow"
        performance={report}
      />,
    );
    expect(screen.getByLabelText("Crystal armour effect")).toHaveTextContent(
      `+${accuracy}% accuracy and +${accuracy / 2}% damage`,
    );
  },
);

it.each([
  {},
  { accuracy_percent: 30, damage_percent: 2.5 },
  { accuracy_percent: 35, damage_percent: 17.5 },
  { accuracy_percent: "5", damage_percent: 2.5 },
])("rejects malformed crystal armour bonuses %j", (effect) => {
  expect(() =>
    performanceMetrics({
      ...base,
      crystal_armour_bonus: effect,
    } as CombatPerformance),
  ).toThrow();
});
