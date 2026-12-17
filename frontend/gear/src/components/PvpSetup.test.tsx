import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { GearContext } from "../api/contracts";
import { contextFixture, FixtureGearClient, items } from "../fixtures/client";
import { GearProvider, useGear } from "../state/GearProvider";
import { initialDraft, toggleRole, type Draft } from "./PvpGoals";
import { PvpSetup, validatePvp } from "./PvpSetup";

const opponent = {
  name: "Hybrid",
  weight: 1,
  defence: 95,
  magic: 95,
  hitpoints: 90,
  defence_boost: 0,
  magic_boost: 0,
  stance: "defensive",
  prayers: [] as string[],
  protection: "none",
  equipment: {},
  bonuses: null,
};
const draft = initialDraft([opponent]);
const live = {
  ...contextFixture,
  live: {
    capabilities: {
      spells: [{ id: "wind_strike" }, { id: "ice_burst" }],
      prayers: [
        {
          id: "steel_skin",
          name: "Steel Skin",
          availability: "satisfied",
          conflicts: ["piety"],
        },
        { id: "piety", name: "Piety", availability: "satisfied" },
        {
          id: "rigour",
          name: "Rigour",
          availability: "unsatisfied",
          reasons: ["locked"],
        },
      ],
    },
    potion_catalog: [{ id: "combat", name: "Combat potion" }],
  },
} as unknown as GearContext;

it("validates weighted distributions, inactive objectives and zero-weight freeze", () => {
  expect(validatePvp(draft)).toEqual({});
  const onlyTank = {
    ...draft,
    roles: { tank: draft.roles.tank },
    tank_share: 0.5,
  };
  expect(
    validatePvp({
      ...onlyTank,
      objectives: { dps: 0 },
      targets: [{ ...opponent, weight: 0 }],
    }),
  ).toMatchObject({
    roles: expect.any(String),
    objectives: expect.any(String),
    targets: expect.any(String),
    tank_share: expect.any(String),
  });
  const freeze = {
    ...draft,
    spell: "wind_strike",
    objectives: { dps: 1, freeze: 0 },
  };
  expect(validatePvp(freeze).spell).toMatch(/Ancient/);
  expect(validatePvp({ ...freeze, spell: "blood_blitz" })).toEqual({});
  expect(validatePvp({ ...freeze, spell: "powered" })).toEqual({});
  expect(validatePvp(toggleRole(freeze, "magic", false))).toEqual({});
});

it("flags ranges and gear conflicts at the API field paths that need attention", () => {
  expect(
    validatePvp({
      ...draft,
      budget_gp: NaN,
      energy: -1,
      ko_hp: 0,
      reserved_supply_slots: 29,
      max_swaps: 3.2,
      targets: [
        {
          ...opponent,
          name: " ",
          magic: 1,
          magic_boost: -1,
          bonuses: { ranged: 1001 },
        },
      ],
      locks: { weapon: null, shield: 4 },
      excluded_item_ids: [4],
      roles: {
        ...draft.roles,
        melee: { ...draft.roles.melee, locks: { weapon: 3 } },
      },
    }),
  ).toMatchObject(
    Object.fromEntries(
      [
        "budget_gp",
        "energy",
        "ko_hp",
        "reserved_supply_slots",
        "max_swaps",
        "targets.0.name",
        "targets.0.magic_boost",
        "targets.0.bonuses.ranged",
        "locks",
        "roles.melee.locks",
      ].map((key) => [key, expect.any(String)]),
    ),
  );
});

it("checks prayer conflicts for both sides without imposing account unlocks on opponents", () => {
  const prayers = ["rigour"];
  const target = { ...opponent, prayers };
  expect(validatePvp({ ...draft, targets: [target] }, live)).toEqual({});
  const bad = {
    ...draft,
    roles: { ...draft.roles, tank: { ...draft.roles.tank, prayers } },
    targets: [{ ...target, prayers: ["piety", "steel_skin"] }],
  };
  expect(validatePvp(bad, live)).toMatchObject({
    "roles.tank.prayers": expect.any(String),
    "targets.0.prayers": expect.any(String),
  });
});

function Form({ start }: { start: Draft }) {
  const [d, set] = useState(start);
  const { state } = useGear();
  return (
    <>
      <PvpSetup
        draft={d}
        presets={[opponent]}
        update={(patch) => set({ ...d, ...patch })}
        errors={validatePvp(d, state.context)}
      />
      <output data-testid="draft">{JSON.stringify(d)}</output>
    </>
  );
}

function mount(start = draft) {
  const client = new FixtureGearClient("none", 0);
  vi.spyOn(client, "getContext").mockResolvedValue(live);
  const browseItems = vi.fn().mockResolvedValue({ items: [items[4]] });
  render(
    <GearProvider client={Object.assign(client, { browseItems })}>
      <Form start={start} />
    </GearProvider>,
  );
  return browseItems;
}
const current = (): Draft =>
  JSON.parse(screen.getByTestId("draft").textContent!);
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

it("edits the shared budget, reserved gear capacity and selected objectives", () => {
  mount();
  for (const name of [
    "Combat configurations",
    "Opponents",
    "Equipment access",
    "Optimize for",
    "Switches & supplies",
  ])
    expect(screen.getByRole("region", { name })).toBeVisible();
  change(screen.getByLabelText("Budget (GP)"), "1.5m");
  expect(current().budget_gp).toBe(1500000);
  change(screen.getByLabelText("Budget (GP)"), "");
  expect(screen.getByLabelText("Budget (GP)")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  change(screen.getByLabelText("Reserved slots"), "20");
  expect(screen.getByText(/8 gear slots available/)).toBeVisible();
  change(screen.getByLabelText("Add objective"), "accuracy");
  expect(current().objectives.accuracy).toBe(0);
  change(screen.getByLabelText("Accuracy"), "100");
  expect(screen.getByText("50.0%")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Remove Accuracy"));
  expect(current().objectives.accuracy).toBeUndefined();
});

it("groups KO and freeze controls by role, removes unavailable goals and shows the weighted shares", async () => {
  mount();
  await screen.findByText("Combat potion");
  const spec = within(screen.getByRole("group", { name: "Special attack" }));
  expect(spec.getByLabelText("KO threshold (HP)")).toHaveValue(60);
  change(screen.getByLabelText("KO opener"), "magic");
  change(screen.getByLabelText("Regular spell"), "wind_strike");
  expect(screen.getByLabelText("Regular spell")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  fireEvent.click(screen.getByLabelText("Remove Freeze chance"));
  expect(screen.queryByLabelText("Freeze spell")).toBeNull();
  expect(screen.getByLabelText("Regular spell")).not.toHaveAttribute(
    "aria-invalid",
  );
  const roles = within(
    screen.getByRole("region", { name: "Combat configurations" }),
  );
  fireEvent.click(roles.getByRole("checkbox", { name: "Magic" }));
  expect(current().opener).toBe("weighted");
  fireEvent.click(spec.getByRole("checkbox", { name: "Special attack" }));
  expect(current().objectives.ko).toBeUndefined();
  fireEvent.click(spec.getByRole("checkbox", { name: "Special attack" }));
  expect(current().roles.spec).toBeDefined();
  fireEvent.click(screen.getByLabelText("Combat potion"));
  expect(current().potions).toEqual(["combat"]);
});

it("prevents conflicting self prayers, allows hypothetical opponent prayers and editable presets", async () => {
  mount();
  await screen.findByText("Combat potion");
  const tank = within(screen.getByRole("group", { name: "Tank" }));
  fireEvent.click(tank.getByLabelText("Steel Skin"));
  expect(tank.getByLabelText("Piety")).toBeDisabled();
  expect(tank.getByLabelText("Rigour")).toBeDisabled();
  const enemy = within(screen.getByRole("group", { name: /Opponent 1/ }));
  fireEvent.click(enemy.getByLabelText("Rigour"));
  expect(current().targets[0].prayers).toEqual(["rigour"]);
  fireEvent.click(enemy.getByLabelText("Duplicate Hybrid"));
  expect(current().targets.map((t) => t.name)).toEqual([
    "Hybrid",
    "Hybrid copy",
  ]);
  fireEvent.click(enemy.getByLabelText("Remove Hybrid"));
  expect(current().targets[0].name).toBe("Hybrid copy");
});

it("revises grouped defence goals and relative shares for individual sets", () => {
  mount();
  const melee = within(screen.getByRole("group", { name: "Melee" }));
  const tank = within(screen.getByRole("group", { name: "Tank" }));
  expect(melee.queryByLabelText("Defence weight")).toBeNull();
  change(tank.getByLabelText("Tank defence contribution (%)"), "80");
  change(melee.getByLabelText("Output weight"), "2");
  change(melee.getByLabelText("Defence weight"), "3");
  expect(melee.getByText(/50.0% output · 12.0% defence/)).toBeInTheDocument();
  const goals = within(screen.getByRole("region", { name: "Optimize for" }));
  fireEvent.click(goals.getByLabelText("Crush"));
  fireEvent.click(goals.getByLabelText("Ranged"));
  change(goals.getByLabelText("Combine"), "mean");
  fireEvent.click(goals.getByText("Add group"));
  expect(current().objectives["defence_roll:mean:crush+magic"]).toBe(0);
});

it("does not leave an invalid hidden spec or defence weight blocking a run", () => {
  mount();
  const spec = within(screen.getByRole("group", { name: "Special attack" }));
  change(screen.getByLabelText("Tank defence contribution (%)"), "90");
  change(spec.getByLabelText("Spec energy (%)"), "");
  change(spec.getByLabelText("KO threshold (HP)"), "110");
  change(screen.getAllByLabelText("Defence weight")[0], "-1");
  change(screen.getByLabelText("Tank defence contribution (%)"), "100");
  fireEvent.click(spec.getByRole("checkbox", { name: "Special attack" }));
  expect(validatePvp(current())).toEqual({});
});

it("edits opponent equipment and direct defence without changing another target", async () => {
  mount();
  change(screen.getByLabelText("Add opponent"), "0");
  const enemy = within(screen.getByRole("group", { name: /Opponent 2/ }));
  change(enemy.getByLabelText("Weight"), "3");
  change(enemy.getByLabelText("Name"), "Other");
  change(enemy.getByLabelText("Protection"), "magic");
  change(enemy.getByLabelText("Stance"), "controlled");
  change(enemy.getByLabelText("Stat template"), "mid");
  change(enemy.getByLabelText("Stat template"), "max");
  change(enemy.getByLabelText("Stat template"), "high");
  change(enemy.getByLabelText("Defence"), "93");
  change(enemy.getByLabelText("Slot"), "weapon");
  change(enemy.getByLabelText("Find by name"), "whip");
  fireEvent.click(await enemy.findByText(/Abyssal whip #4151/));
  expect(current().targets[1].equipment.weapon).toBe(4151);
  fireEvent.click(enemy.getByLabelText("Enter defence bonuses directly"));
  change(enemy.getByLabelText("Slash defence bonus"), "-12");
  expect(current().targets[1]).toMatchObject({
    name: "Other",
    weight: 3,
    protection: "magic",
    stance: "controlled",
    magic: 94,
    defence: 93,
    equipment: {},
    bonuses: { slash: -12 },
  });
  fireEvent.click(enemy.getByLabelText("Enter defence bonuses directly"));
  expect(current().targets[1].bonuses).toBeNull();
  expect(current().targets[0]).toEqual(opponent);
});

it("explains lookup errors, suppresses Enter submission and handles an empty global lock", async () => {
  const browse = mount();
  browse.mockRejectedValueOnce(new Error("Item lookup failed"));
  const access = within(
    screen.getByRole("region", { name: "Equipment access" }),
  );
  const query = access.getAllByLabelText("Find by name")[0];
  change(query, "bow");
  expect(fireEvent.keyDown(query, { key: "Enter" })).toBe(false);
  expect(await access.findByText("Item lookup failed")).toBeInTheDocument();
  change(query, "");
  change(access.getAllByLabelText("Slot")[0], "cape");
  fireEvent.click(access.getByText("Force empty"));
  expect(current().locks.cape).toBeNull();
});

it("searches items, applies and removes a lock by name, excludes and assumes ownership", async () => {
  const browse = mount();
  const access = within(
    screen.getByRole("region", { name: "Equipment access" }),
  );
  for (const search of access.getAllByLabelText("Find by name")) {
    change(search, "whip");
    fireEvent.click(await access.findByText(/Abyssal whip #4151/));
  }
  expect(browse).toHaveBeenCalledWith("weapon", "whip", 0);
  expect(current().locks.weapon).toBe(4151);
  expect(current().assumed_item_ids).toEqual([4151]);
  expect(current().excluded_item_ids).toEqual([4151]);
  fireEvent.click(access.getByLabelText(/Remove Weapon/));
  expect(current().locks).toEqual({});
});
