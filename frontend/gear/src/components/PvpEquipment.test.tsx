import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { JointTransitionDTO } from "../api/contracts";
import { PvpEquipment } from "./PvpEquipment";
import type { Names, Point, PvpResult } from "./PvpResults";

const names: Names = {
  1: "Whip",
  2: "Shield",
  3: "Greatsword",
  4: "Dragon dagger",
  5: "Helm",
  6: "Arrows",
};

const tank = {
  attack: "Tank",
  equipment: { weapon: 1, shield: 2, head: 5, ammunition: 6 },
  stance: "defensive",
  rolls: { stab: 13240, ranged: 12700 },
  energy: 0,
  matchups: [],
};
const outbound: JointTransitionDTO = {
  from_role: "tank",
  to_role: "melee",
  actions: [
    {
      operation: "equip",
      slot: "weapon",
      item_id: 3,
      automatically_removed: [1, 2],
      gear_inventory_slots: 4,
    },
  ],
  action_count: 1,
  changed_slots: 2,
  max_gear_inventory_slots: 4,
};
const returning: JointTransitionDTO = {
  ...outbound,
  from_role: "melee",
  to_role: "tank",
  actions: [
    {
      operation: "equip",
      slot: "weapon",
      item_id: 1,
      automatically_removed: [3],
      gear_inventory_slots: 4,
    },
    {
      operation: "equip",
      slot: "shield",
      item_id: 2,
      automatically_removed: [],
      gear_inventory_slots: 3,
    },
  ],
  action_count: 2,
};
const point: Point = {
  id: "first",
  score: 2,
  aggregate_score: 90,
  objective_values: { dps: 2 },
  loadouts: {
    spec: {
      ...tank,
      equipment: { ...tank.equipment, weapon: 4 },
      attack: "Dragon dagger special (stab)",
      energy: 25,
    },
    melee: {
      ...tank,
      equipment: { weapon: 3, head: 5, ammunition: 6 },
      attack: "slash",
    },
    tank,
    ranged: { ...tank, equipment: { ...tank.equipment, weapon: 7 } },
    magic: { ...tank, attack: "ice_burst" },
  },
  transitions: [
    returning,
    outbound,
    {
      ...outbound,
      to_role: "magic",
      actions: [],
      action_count: 0,
      changed_slots: 0,
    },
    {
      ...returning,
      from_role: "magic",
      actions: [],
      action_count: 0,
      changed_slots: 0,
    },
  ],
  ko_curve: [],
  ko_by_target: [],
  purchase_cost_gp: 0,
  maximum_actions: 2,
  max_gear_inventory_slots: 4,
};
const result: PvpResult = {
  frontiers: [{ limit: 4, points: [point] }],
  references: { dps: 2 },
  warnings: [],
  diagnostics: {},
  model_version: "test",
  fingerprint: "one",
  scenario: {
    roles: { tank: { weight: 0, prayers: ["steel_skin"] } },
    objectives: { dps: 1 },
    ko_hp: 60,
    opener: "weighted",
    tank_share: 0.75,
    max_swaps: 4,
    reserved_supply_slots: 18,
    potions: ["super_defence"],
    freeze_spell: "ice_burst",
  },
};

function table() {
  return within(screen.getByRole("table", { name: "Equipment comparison" }));
}

it("copies a single full tribrid tag even when the comparison hides most gear", async () => {
  const user = userEvent.setup();
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const setup = {
    ...point,
    loadouts: {
      ...point.loadouts,
      tank: { ...tank, equipment: { ...tank.equipment, feet: 89 } },
      magic: { ...tank, equipment: { ...tank.equipment, feet: 88 } },
    },
  };
  render(
    <PvpEquipment
      point={setup}
      names={names}
      result={{ ...result, inventory_form_ids: { 89: 88 } }}
    />,
  );
  await user.click(screen.getByLabelText("Compare all sets"));
  await user.click(screen.getByLabelText("Changed slots only"));
  await user.click(screen.getByRole("button", { name: "Ranged" }));
  expect(table().getAllByRole("columnheader")).toHaveLength(3);
  expect(table().queryByText("Arrows")).toBeNull();
  const trigger = screen.getByRole("button", {
    name: "Export mobile bank tag",
  });
  await user.click(trigger);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByRole("combobox")).toBeNull();
  expect(dialog.getByText(/Full tribrid setup · 8 unique items/)).toBeVisible();
  const code = "1,8,5,1,0,6,2,1,1,0,2,2,2,2,88,1,4,3,4,0,7,5,0,4,6,0";
  expect(dialog.getByLabelText("Bank tag code")).toHaveValue(code);
  await user.click(dialog.getByRole("button", { name: "Copy code" }));
  expect(copy).toHaveBeenCalledExactlyOnceWith(code);
  expect(dialog.getByRole("status")).toHaveTextContent("copied");
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  expect(screen.getByLabelText("Switch role")).toHaveValue("ranged");
  await user.click(screen.getByRole("button", { name: "Magic" }));
  await user.click(trigger);
  expect(screen.getByLabelText("Bank tag code")).toHaveValue(code);
  expect(screen.queryByText("Bank tag code copied.")).toBeNull();
});

it("keeps empty sets out of the copy flow and resets the tag when the setup changes", () => {
  const first = {
    ...point,
    loadouts: { tank: { ...tank, equipment: {} }, melee: point.loadouts.melee },
  };
  const { rerender } = render(
    <PvpEquipment point={first} names={names} result={result} />,
  );
  const open = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Export mobile bank tag" }),
    );
  open();
  expect(screen.getByLabelText("Bank tag code")).toHaveValue(
    "1,3,5,4,0,6,5,0,3,6,0",
  );
  const second = {
    ...point,
    id: "second",
    loadouts: { tank, melee: { ...tank, equipment: { weapon: 10 } } },
  };
  rerender(<PvpEquipment point={second} names={names} result={result} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  open();
  expect(screen.getByLabelText("Bank tag code")).toHaveValue(
    "1,5,5,1,0,6,2,1,1,0,2,2,2,2,10,4,0",
  );
});

it("exports Tank when the attack set is empty and closes on navigation", () => {
  const empty = {
    ...point,
    loadouts: { tank, melee: { ...tank, equipment: {} } },
  };
  render(<PvpEquipment point={empty} names={names} result={result} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Export mobile bank tag" }),
  );
  expect(screen.getByLabelText("Bank tag code")).toHaveValue(
    "1,4,5,1,0,6,2,1,1,0,2,2,2,2",
  );
  fireEvent(window, new Event("hashchange"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows the selected role's actual clicks each way and jumps to the ordered steps", () => {
  render(<PvpEquipment point={point} names={names} result={result} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Melee switches · 1 out / 2 back" }),
  );
  expect(screen.getByRole("region", { name: "Switches" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Magic" }));
  expect(
    screen.getByRole("button", { name: "Magic switches · 0 out / 0 back" }),
  ).toBeVisible();
});

it("compares canonical slots, aliases ammunition and marks shared items and changes from Tank", () => {
  render(<PvpEquipment point={point} names={names} result={result} />);
  expect(
    table()
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Slot", "Tank", "Melee", "Ranged", "Magic", "Special attack"]);
  const rows = table()
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);
  expect(rows.indexOf("Head")).toBeLessThan(rows.indexOf("Ammo"));
  expect(rows.indexOf("Ammo")).toBeLessThan(rows.indexOf("Weapon"));
  expect(table().getAllByText("Arrows")).toHaveLength(5);
  expect(
    table().getAllByRole("img", { name: "Shared item" }).length,
  ).toBeGreaterThan(0);
  expect(
    table().getAllByRole("img", { name: "Different from Tank" }),
  ).toHaveLength(4);
  expect(table().getByText("Item #7")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Changed slots only"));
  expect(
    table()
      .getAllByRole("rowheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Weapon", "Shield"]);
  expect(table().getByText("Empty")).toBeVisible();
});

it("uses the reported action order and peak rather than the number of changed slots", () => {
  render(<PvpEquipment point={point} names={names} result={result} />);
  const switches = within(screen.getByRole("region", { name: "Switches" }));
  expect(
    switches.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
  ).toEqual(["Tank → Melee", "Melee → Tank"]);
  expect(switches.getByText(/1 action · 4 peak gear slots/)).toBeVisible();
  expect(switches.getByText(/2 actions · 4 peak gear slots/)).toBeVisible();
  const steps = switches.getAllByRole("listitem");
  expect(steps[0]).toHaveTextContent("Equip Greatsword");
  expect(steps[0]).toHaveTextContent("auto-remove Whip, Shield");
  expect(steps[1]).toHaveTextContent("Equip Whip");
  expect(steps[2]).toHaveTextContent("Equip Shield");
});

it("switches the focused role and shows the submitted combat details", () => {
  render(<PvpEquipment point={point} names={names} result={result} />);
  fireEvent.click(screen.getByRole("button", { name: "Magic" }));
  expect(screen.getByLabelText("Switch role")).toHaveValue("magic");
  expect(screen.getAllByText("No changes")).toHaveLength(2);
  fireEvent.click(screen.getByText("Combat details and defence rolls"));
  expect(screen.getByText("Steel skin")).toBeVisible();
  expect(screen.getByText("Ice burst")).toBeVisible();
  expect(screen.getByText(/Super defence/)).toBeVisible();
  expect(screen.getByText(/75%/)).toBeVisible();
  expect(screen.getByText(/Dragon dagger special .*25% energy/)).toBeVisible();
  expect(screen.getAllByText("13,240")).toHaveLength(5);
});

it("starts with a pair on phones and keeps filters and the chosen role across setup selection", () => {
  vi.spyOn(window, "matchMedia").mockReturnValue({
    matches: true,
  } as MediaQueryList);
  const { rerender } = render(
    <PvpEquipment point={point} names={names} result={result} />,
  );
  expect(
    table()
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Slot", "Tank", "Melee"]);
  fireEvent.click(screen.getByLabelText("Changed slots only"));
  fireEvent.change(screen.getByLabelText("Switch role"), {
    target: { value: "magic" },
  });
  rerender(
    <PvpEquipment
      point={{ ...point, id: "second" }}
      names={names}
      result={result}
    />,
  );
  expect(table().getByRole("columnheader", { name: "Magic" })).toBeVisible();
  expect(table().getByText("No slots differ from Tank.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Magic" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByLabelText("Compare all sets"));
  expect(table().getAllByRole("columnheader")).toHaveLength(6);
  expect(table().getByRole("rowheader", { name: "Shield" })).toBeVisible();
});

it("fits narrow result columns and respects explicit comparisons through layout changes", () => {
  let resize: (width: number) => void;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(
        notify: (entries: { contentRect: { width: number } }[]) => void,
      ) {
        resize = (width) => notify([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  try {
    render(<PvpEquipment point={point} names={names} result={result} />);
    act(() => resize(482));
    expect(table().getAllByRole("columnheader")).toHaveLength(3);
    act(() => resize(980));
    expect(table().getAllByRole("columnheader")).toHaveLength(6);
    fireEvent.click(screen.getByLabelText("Compare all sets"));
    act(() => resize(982));
    expect(table().getAllByRole("columnheader")).toHaveLength(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("handles a single attack role, a missing return path and an unequip action", () => {
  const single = {
    ...point,
    loadouts: { tank, melee: point.loadouts.melee },
    transitions: [
      {
        ...outbound,
        actions: [
          {
            ...outbound.actions[0],
            operation: "unequip" as const,
            item_id: 2,
            slot: "shield",
            automatically_removed: [],
          },
        ],
      },
    ],
  };
  render(<PvpEquipment point={single} names={names} result={result} />);
  expect(screen.queryByLabelText("Compare all sets")).toBeNull();
  expect(screen.queryByLabelText("Switch role")).toBeNull();
  expect(screen.getByText(/Unequip Shield/)).toBeVisible();
  expect(screen.getByText("Switch sequence unavailable.")).toBeVisible();
});
