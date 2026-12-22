import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CombatTarget } from "../api/contracts";
import { TargetSusceptibilityFields } from "../components/TargetSusceptibilityFields";
import { newDraft, normalize } from "../state/scenario";
import { optimizationRequest } from "../api/optimizationRequest";

function Editor({ traits = ["spectral"] }: { traits?: string[] }) {
  const [target, setTarget] = useState<CombatTarget>({
    name: "Custom",
    defence_level: 1,
    magic_level: 1,
    bonuses: {},
    traits,
    poison_susceptibility: "immune",
  });
  const [inputs, setInputs] = useState<Record<string, string>>({ size: "2" });
  return (
    <>
      <TargetSusceptibilityFields
        target={target}
        inputs={inputs}
        validationName="Target"
        onChange={(patch, nextInputs) => {
          setTarget({ ...target, ...patch });
          if (nextInputs) setInputs(nextInputs);
        }}
      />
      <output>
        {JSON.stringify({ combatTarget: target, targetInputs: inputs })}
      </output>
    </>
  );
}
const draft = () => ({
  ...newDraft(),
  ...JSON.parse(screen.getByRole("status").textContent!),
});
const submitted = () =>
  optimizationRequest(normalize(draft(), "snapshot")).roles[0].target;
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const toggle = (name: string) =>
  fireEvent.click(screen.getByLabelText(name + " target"));

it("combines combat traits, keeps stored metadata and switches vampyre tiers exclusively", () => {
  render(<Editor />);
  const names = ["Undead", "Demon", "Dragon", "Fiery", "Golem", "Leafy", "Rat"];
  expect(screen.getAllByRole("checkbox")).toHaveLength(names.length);
  for (const name of names) toggle(name);
  for (const tier of ["vampyre1", "vampyre2", "vampyre3"]) {
    change("Vampyre tier", tier);
    expect(submitted().traits).toEqual(
      ["spectral", ...names.map((name) => name.toLowerCase()), tier].sort(),
    );
    expect(submitted().poison_susceptibility).toBe("immune");
  }
  change("Vampyre tier", "");
  for (const name of names) toggle(name);
  expect(submitted().traits).toEqual(["spectral"]);
});

it("retains unfinished demonbane edits, accepts zero and resets the percentage when disabled", () => {
  render(<Editor />);
  const label = "Demonbane effectiveness (%)";
  expect(screen.queryByLabelText(label)).toBeNull();
  toggle("Demon");
  const input = screen.getByLabelText(label);
  expect(input).toHaveValue(100);
  for (const raw of ["0", "1000"]) {
    change(label, raw);
    expect(submitted().demonbane_vulnerability_percent).toBe(Number(raw));
  }
  for (const raw of ["1001", "-1", "1.2", ""]) {
    change(label, raw);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(draft().targetInputs.demonbane_vulnerability_percent).toBe(raw);
  }
  toggle("Demon");
  expect(draft().targetInputs).toEqual({ size: "2" });
  expect(submitted().demonbane_vulnerability_percent).toBe(100);
  toggle("Demon");
  expect(screen.getByLabelText(label)).toHaveValue(100);
});

it("edits poison and venom independently", () => {
  render(<Editor />);
  change("Venom susceptibility", "susceptible");
  expect(submitted()).toMatchObject({
    poison_susceptibility: "immune",
    venom_susceptibility: "susceptible",
  });
});

it("flags conflicting restored tiers and allows choosing either one", () => {
  render(<Editor traits={["vampyre1", "vampyre2"]} />);
  const input = screen.getByLabelText("Vampyre tier");
  expect(input).toHaveAttribute("aria-invalid", "true");
  change("Vampyre tier", "vampyre1");
  expect(input).not.toHaveAttribute("aria-invalid");
  expect(submitted().traits).toEqual(["vampyre1"]);
});
