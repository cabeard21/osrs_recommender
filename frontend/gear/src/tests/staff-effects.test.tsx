import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CombatPerformance } from "../api/contracts";
import { performanceMetrics } from "../api/runtime";
import { CombatOptionSummary } from "../components/CombatOptionSummary";

const effect = {
  item_id: 30634,
  accuracy_percent: 10,
  damage_percent: 10,
  cast_ticks: 6,
  secondary_hit_percent: 40,
  proc_chance: 0,
  proc_damage_percent: 0,
};
const performance: CombatPerformance = {
  supported: true,
  dps: 5,
  max_hit: 43,
  accuracy: 0.85,
  attack_interval: 3.6,
  bonuses: {},
  limitations: [],
};
function show(staff_effect?: typeof effect | null) {
  const result = {
    ...performance,
    staff_effect,
    attack_interval: (staff_effect?.cast_ticks ?? 5) * 0.6,
  };
  expect(performanceMetrics(result).dps).toBe(5);
  render(
    <CombatOptionSummary
      role={{
        style: "magic",
        attackType: "slash",
        stance: "accurate",
        spell: "wind_blast",
      }}
      option={{
        attack_type: "magic",
        stance: "accurate",
        spell: "fire_blast",
        powered_attack: null,
      }}
      weapon="Staff"
      performance={result}
    />,
  );
}
it("explains the actual spell and the delayed Twinflame hit", () => {
  show(effect);
  expect(
    screen.getByLabelText("Selected combat configuration"),
  ).toHaveTextContent("fire blast");
  const summary = screen.getByLabelText("Staff effect");
  expect(summary).toHaveTextContent("6 ticks");
  expect(summary).toHaveTextContent("+10% accuracy and damage");
  expect(summary).toHaveTextContent("40% of the first hit");
  expect(summary).not.toHaveTextContent("chance");
});
it("explains the Ahrim set effect without displaying inactive modifiers", () => {
  show({
    ...effect,
    item_id: 4710,
    accuracy_percent: 0,
    damage_percent: 0,
    cast_ticks: 5,
    secondary_hit_percent: 0,
    proc_chance: 0.25,
    proc_damage_percent: 30,
  });
  const summary = screen.getByLabelText("Staff effect");
  expect(summary).toHaveTextContent("25% chance of 30% extra damage");
  expect(summary).not.toHaveTextContent(/accuracy|second hit/);
});
it.each([undefined, null])("supports legacy reports %s", (value) => {
  show(value);
  expect(screen.queryByLabelText("Staff effect")).toBeNull();
});
it.each([
  { item_id: 0 },
  { cast_ticks: 0 },
  { cast_ticks: 5 },
  { proc_chance: 0.25 },
  { secondary_hit_percent: 40.25 },
  { secondary_hit_percent: -1 },
  { proc_chance: 1.5 },
  { accuracy_percent: NaN },
  { damage_percent: Infinity },
  { proc_damage_percent: -1 },
])("rejects invalid staff reports %j", (patch) => {
  expect(() =>
    performanceMetrics({
      ...performance,
      staff_effect: { ...effect, ...patch },
    }),
  ).toThrow(/staff/i);
});
