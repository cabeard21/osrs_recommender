import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { it, expect } from "vitest";
import { OpponentEditor } from "../components/PvpFields";
import { GearProvider } from "../state/GearProvider";
import { FixtureGearClient } from "../fixtures/client";
import { useState } from "react";

function Demo() {
  const [target, onChange] = useState({
    name: "Ranger",
    weight: 1,
    defence: 99,
    magic: 99,
    hitpoints: 99,
    defence_boost: 0,
    magic_boost: 0,
    stance: "accurate",
    prayers: [] as string[],
    protection: "none",
    equipment: { body: 2503 },
    bonuses: null,
  } as import("../components/PvpFields").Target);
  return (
    <>
      <OpponentEditor target={target} onChange={onChange} />
      <output>{JSON.stringify(target)}</output>
    </>
  );
}
it("replaces equipment with manual defence bonuses and keeps the opponent level", async () => {
  render(
    <GearProvider client={new FixtureGearClient("none", 0)}>
      <Demo />
    </GearProvider>,
  );
  fireEvent.click(screen.getByLabelText("Enter defence bonuses directly"));
  fireEvent.change(screen.getByLabelText("Magic defence bonus"), {
    target: { value: "42" },
  });
  expect(JSON.parse(screen.getByRole("status").textContent!)).toMatchObject({
    magic: 99,
    equipment: {},
    bonuses: { magic: 42 },
  });
});
import { PvpWorkspace } from "../components/PvpWorkspace";
import { vi } from "vitest";
it("saves PvP settings, removes disabled goals and submits snapshot-scoped attacks", async () => {
  const target = {
    name: "Ranger",
    weight: 1,
    defence: 99,
    magic: 99,
    hitpoints: 99,
    defence_boost: 0,
    magic_boost: 0,
    stance: "accurate",
    prayers: [],
    protection: "none",
    equipment: {},
    bonuses: null,
  };
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ presets: [target], names: {} }))
    .mockResolvedValueOnce(
      Response.json({ detail: { message: "Review gear" } }, { status: 422 }),
    );
  try {
    render(
      <GearProvider client={new FixtureGearClient("none", 0)}>
        <PvpWorkspace />
      </GearProvider>,
    );
    await screen.findByText("Run optimization");
    function change(label: string, value: string, index = 0) {
      fireEvent.change(screen.getAllByLabelText(label)[index], {
        target: { value },
      });
    }
    change("Budget (GP)", "123");
    change("Access", "owned");
    change("Search", "thorough");
    change("KO threshold (HP)", "34");
    change("KO opener", "melee");
    change("Spec energy (%)", "75");
    change("Reserved slots", "14");
    change("Actions each way", "3");
    change("Regular spell", "ice_blitz");
    change("Freeze spell", "ice_burst");
    change("Tank defence contribution (%)", "80");
    change("Defence weight", "1");
    change("Output weight", "2");
    change("Stat template", "mid");
    change("Stat template", "high");
    change("Stat template", "max");
    change("Protection", "ranged");
    change("Name", "Hybrid");
    change("Weight", "4");
    change("Stance", "controlled");
    const access = within(
      screen.getByRole("region", { name: "Equipment access" }),
    );
    fireEvent.change(access.getAllByLabelText("Slot")[0], {
      target: { value: "cape" },
    });
    fireEvent.click(access.getByText("Force empty"));
    fireEvent.click(screen.getAllByText("Force empty")[0]);
    fireEvent.click(screen.getByText(/Weapon.*Empty/));
    fireEvent.click(screen.getByLabelText("Include untradeables"));
    change("Add objective", "accuracy");
    change("Accuracy", "4");
    fireEvent.click(screen.getByLabelText("Remove Accuracy"));
    change("Combine", "mean");
    fireEvent.click(screen.getByLabelText("Slash"));
    fireEvent.click(screen.getByLabelText("Slash"));
    fireEvent.click(screen.getByText("Add group"));
    change("Add opponent", "0");
    fireEvent.click(screen.getAllByLabelText(/Remove Ranger/).at(-1)!);
    fireEvent.click(screen.getByRole("checkbox", { name: "Special attack" }));
    fireEvent.click(screen.getByLabelText(/Duplicate Hybrid/));
    fireEvent.click(screen.getByText("Save PvP setup"));
    fireEvent.click(screen.getByText("Reset"));
    fireEvent.click(screen.getByText("Load PvP setup"));
    fireEvent.click(screen.getByText("Run optimization"));
    await screen.findByText("Review gear");
    const data = JSON.parse(mock.mock.calls[1][1]?.body as string);
    expect(data.tank_share).toBe(0.8);
    expect(data.locks.cape).toBeNull();
    expect(data.objectives["defence_roll:mean:ranged+magic"]).toBe(0);
    expect(data.targets).toHaveLength(2);
    expect(data.expected_snapshot_id).toBeTruthy();
    expect(data.roles.spec).toBeUndefined();
    expect(data.objectives.ko).toBeUndefined();
    expect(data.objectives.freeze).toBe(20);
  } finally {
    mock.mockRestore();
  }
});
import { initialDraft } from "../components/PvpGoals";
it("starts with an ice spell available at the observed Magic level", () => {
  expect(initialDraft([], 65)).toMatchObject({
    spell: "ice_rush",
    freeze_spell: "ice_rush",
  });
  expect(initialDraft([], 82).spell).toBe("ice_blitz");
  expect(initialDraft([], 94).spell).toBe("ice_barrage");
  expect(initialDraft([], 55).objectives).not.toHaveProperty("freeze");
});

const preset = {
  name: "Hybrid",
  weight: 1,
  defence: 99,
  magic: 99,
  hitpoints: 99,
  defence_boost: 0,
  magic_boost: 0,
  stance: "accurate",
  prayers: [],
  protection: "none",
  equipment: {},
  bonuses: null,
};
const catalog = { presets: [preset], names: {}, model_version: "v2" };

it("recovers after a catalog failure and cancels a search on a new snapshot", async () => {
  const client = new FixtureGearClient("none", 0);
  const transport = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(Response.json(catalog))
    .mockImplementationOnce(() => new Promise(() => {}));
  render(
    <GearProvider client={client}>
      <PvpWorkspace />
    </GearProvider>,
  );
  const retry = await screen.findByText("Retry presets");
  // Let the snapshot effect mount before starting the pending search.
  await act(async () => {
    fireEvent.click(retry);
  });
  fireEvent.click(await screen.findByText("Run optimization"));
  const signal = transport.mock.calls.find(
    ([url, init]) => url === "/ui-api/gear/pvp" && init?.method === "POST",
  )?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  const context = await client.getContext();
  vi.spyOn(client, "getContext").mockResolvedValueOnce({
    ...context,
    snapshotId: "new",
  });
  fireEvent.focus(window);
  await screen.findByText(/Account data changed during the search/);
  expect(signal?.aborted).toBe(true);
  expect(screen.getByText("Run optimization")).toBeEnabled();
});
function setupWorkspace() {
  const client = new FixtureGearClient("none", 0);
  const transport = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(catalog));
  render(
    <GearProvider client={client}>
      <PvpWorkspace />
    </GearProvider>,
  );
  return { client, transport };
}
it("keeps the submitted run through editing, restoring, cancellation, and API errors", async () => {
  const { transport, client } = setupWorkspace();
  const run = await screen.findByRole("button", { name: "Run optimization" });
  expect(run.closest(".protocol")).toHaveTextContent(
    /5 sets.*1 opponent.*4 actions.*18 reserved/,
  );
  const draft = initialDraft([preset]);
  const result = {
    scenario: draft,
    frontiers: [{ limit: 4, points: [] }],
    references: {},
    warnings: [],
    model_version: "v2",
    fingerprint: "test",
  };
  transport.mockResolvedValueOnce(Response.json(result));
  fireEvent.click(run);
  const retained = await screen.findByText(/No feasible setup/);
  fireEvent.change(screen.getByLabelText("Actions each way"), {
    target: { value: "2" },
  });
  expect(screen.getByText(/Result outdated/)).toBeVisible();
  expect(retained).toBeVisible();
  fireEvent.click(screen.getByText("Restore run settings"));
  expect(screen.getByLabelText("Actions each way")).toHaveValue(4);
  expect(screen.queryByText(/Result outdated/)).toBeNull();
  transport.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.click(screen.getByText("Reoptimize"));
  expect(screen.getByLabelText("Optimization progress")).toBeVisible();
  expect(screen.getByLabelText("Actions each way")).toBeDisabled();
  fireEvent.click(screen.getByText("Cancel optimization"));
  expect(retained).toBeVisible();
  expect(transport.mock.calls[2][1]?.signal?.aborted).toBe(true);
  transport.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          message: "Invalid Gear browser request",
          fields: [{ path: "max_swaps", message: "Check that cap" }],
        },
      },
      { status: 422 },
    ),
  );
  fireEvent.click(screen.getByText("Reoptimize"));
  await screen.findAllByText(/Check that cap/);
  await waitFor(() => {
    expect(screen.getByLabelText("Actions each way")).toHaveFocus();
  });
  expect(retained).toBeVisible();
  const context = await client.getContext();
  vi.spyOn(client, "getContext").mockResolvedValueOnce({
    ...context,
    snapshotId: "new",
  });
  fireEvent.focus(window);
  await screen.findByText(/Newer account observations/);
  expect(retained).toBeVisible();
  vi.mocked(client.getContext).mockResolvedValueOnce({
    ...context,
    playerId: "someone-else",
  });
  fireEvent.focus(window);
  await screen.findByText("Run optimization");
  expect(retained).not.toBeInTheDocument();
});

it("keeps unscoped server errors on the run alert and resets exploration after an identical rerun", async () => {
  const { transport } = setupWorkspace();
  const run = await screen.findByText("Run optimization");
  transport.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          message: "Invalid Gear browser request",
          fields: [{ path: "", message: "Unknown potion" }],
        },
      },
      { status: 422 },
    ),
  );
  fireEvent.click(run);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Unknown potion");
  await waitFor(() => expect(alert).toHaveFocus());
  expect(screen.getAllByText("Unknown potion")).toHaveLength(1);
  const draft = initialDraft([preset]);
  const result = {
    scenario: draft,
    frontiers: [
      { limit: 4, points: [] },
      { limit: null, points: [] },
    ],
    references: {},
    warnings: [],
    model_version: "v2",
    fingerprint: "same",
  };
  transport
    .mockResolvedValueOnce(Response.json(result))
    .mockResolvedValueOnce(Response.json(result));
  fireEvent.click(run);
  fireEvent.click(await screen.findByText("Unrestricted"));
  expect(screen.getByRole("button", { name: /Unrestricted/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByText("Reoptimize"));
  await screen.findByText("Reoptimize");
  expect(screen.getByRole("button", { name: /4 actions/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("opens invalid configuration fields before submitting and isolates incompatible saved setups", async () => {
  const { transport } = setupWorkspace();
  const run = await screen.findByText("Run optimization");
  fireEvent.change(screen.getByLabelText("Actions each way"), {
    target: { value: "15" },
  });
  fireEvent.click(run);
  expect(screen.getByLabelText("Actions each way")).toHaveFocus();
  expect(transport).toHaveBeenCalledTimes(1);
  localStorage.setItem(
    "gear.pvp.v1.fixture-player-v1",
    JSON.stringify({
      targets: [preset],
      roles: { tank: {} },
      objectives: { dps: 1 },
    }),
  );
  fireEvent.click(screen.getByText("Saved setups"));
  fireEvent.click(screen.getByText("Load PvP setup"));
  expect(screen.getByText(/No compatible PvP setup/)).toBeVisible();
  expect(screen.getByLabelText("Actions each way")).toHaveValue(15);
});
