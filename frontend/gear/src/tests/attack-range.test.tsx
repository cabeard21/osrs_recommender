import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CombatOptionSummary } from "../components/CombatOptionSummary";
import { performanceMetrics } from "../api/runtime";
import { newRole } from "../state/scenario";

const performance = {
  supported: true,
  dps: 4,
  max_hit: 20,
  accuracy: 0.8,
  attack_interval: 3,
  bonuses: {},
  limitations: [],
  attack_range_tiles: 9,
};

it("shows selected attack reach alongside the configured minimum", () => {
  const role = {
    ...newRole(2),
    safeSpotting: true,
    minimumAttackRange: 8,
    stance: "longrange",
    combatOptions: undefined,
  };
  render(
    <CombatOptionSummary
      weapon="Rune crossbow"
      role={role}
      performance={performance}
    />,
  );
  expect(screen.getByLabelText("Attack range")).toHaveTextContent(
    "9 tiles · Minimum required 8 tiles",
  );
});

it("accepts legacy performance and validates exact attack range", () => {
  for (const attack_range_tiles of [undefined, null, 1, 10]) {
    expect(performanceMetrics({ ...performance, attack_range_tiles }).dps).toBe(
      4,
    );
  }
  for (const attack_range_tiles of [0, 1.5, 11]) {
    expect(() =>
      performanceMetrics({ ...performance, attack_range_tiles }),
    ).toThrow();
  }
});
