import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import App from "../App";
import { HttpGearClient } from "../api/httpClient";
import { LiveAccountContext } from "../components/LiveAccountContext";
import { FixtureGearClient } from "../fixtures/client";
import { GearProvider, useGear } from "../state/GearProvider";
import context from "./live-context.json";

// Exercise navigation independently of the PvP editor and its API.
const submit = vi.fn();
vi.mock("../components/PvpWorkspace", () => ({
  PvpWorkspace({ active }: { active: boolean }) {
    const { state } = useGear();
    return (
      <>
        <h1>PvP Tribrid</h1>
        <LiveAccountContext />
        <output>{active ? state.mode : "inactive"}</output>
        <input aria-label="PvP opponent" />
        <form
          id="pvp-handoff"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        />
      </>
    );
  },
}));

async function open(hash: string) {
  location.hash = hash;
  const client = new HttpGearClient("/ui-api/gear", async () =>
    Response.json(context),
  );
  render(
    <GearProvider client={client}>
      <App />
    </GearProvider>,
  );
  await screen.findByText("Synchronized ranger", { exact: true });
  return userEvent.setup();
}

it.each(["#pvp", "#multi", "#single"])(
  "skips to the visible workspace without navigating away from %s",
  async (hash) => {
    const user = await open(hash);
    await user.click(screen.getByRole("link", { name: "Skip to workspace" }));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(location.hash).toBe(hash);
  },
);

it("routes the header handoff only to the active workspace", async () => {
  const user = await open("#pvp");
  const handoff = () =>
    screen.getByRole("button", { name: "Download ChatGPT handoff" });
  await user.click(handoff());
  expect(submit).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "Single-style" }));
  expect(handoff()).not.toHaveAttribute("form");
});

it("returns focus to the navigation toggle without leaving PvP", async () => {
  const user = await open("#pvp");
  const toggle = screen.getByRole("button", { name: "Open navigation" });
  await user.click(toggle);
  await user.click(screen.getByRole("button", { name: "Close Navigation" }));
  expect(toggle).toHaveFocus();
  expect(location.hash).toBe("#pvp");
});

it("refreshes missing account data in place and reveals observed levels", async () => {
  location.hash = "#pvp";
  const user = userEvent.setup();
  const magic = {
    level: 86,
    source: "runelite",
    observed_at: context.evaluated_at,
  };
  const transport = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...context, account: null }))
    .mockResolvedValueOnce(
      Response.json({
        ...context,
        account: { ...context.account, skills: { magic } },
      }),
    );
  render(
    <GearProvider client={new HttpGearClient("/ui-api/gear", transport)}>
      <App />
    </GearProvider>,
  );
  await screen.findByRole("heading", { name: "No synchronized account" });
  await user.click(screen.getByRole("button", { name: "Refresh account" }));
  await screen.findByRole("heading", { name: "Account" });
  const main = within(screen.getByRole("main"));
  await user.click(main.getByText("Detailed account observations"));
  expect(main.getByText("magic: 86")).toBeVisible();
  expect(location.hash).toBe("#pvp");
});

it("scrolls only the visible workspace when the run bar is used", async () => {
  const user = userEvent.setup();
  render(
    <GearProvider client={new FixtureGearClient("none", 0)}>
      <main hidden>
        <div className="result-column" />
        <div className="configuration" />
      </main>
      <App />
    </GearProvider>,
  );
  const run = await screen.findByRole("button", {
    name: "Run fixture optimization",
  });
  await waitFor(() => expect(run).toBeEnabled());
  await user.click(run);
  await screen.findByText("Submitted scenario // fixture result");
  const main = screen.getByRole("main");
  for (const [label, selector] of [
    ["View results", ".result-column"],
    ["Edit settings", ".configuration"],
  ]) {
    const section = main.querySelector(selector)!;
    section.scrollIntoView = vi.fn();
    await user.click(screen.getByRole("button", { name: label }));
    expect(section.scrollIntoView).toHaveBeenCalledOnce();
  }
});

it("retains PvP input and the last regular workspace across hash navigation", async () => {
  const user = await open("#multi");
  await user.click(screen.getByRole("button", { name: "PvP Tribrid" }));
  const input = screen.getByLabelText("PvP opponent");
  await user.type(input, "Opponent 2");
  expect(screen.getByRole("status")).toHaveTextContent("multi");
  location.hash = "#multi";
  await waitFor(() => expect(input).not.toBeVisible());
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "Multi-style planner",
  );
  location.hash = "#pvp";
  await waitFor(() => expect(input).toBeVisible());
  expect(input).toHaveValue("Opponent 2");
  fireEvent.click(screen.getByRole("button", { name: "Single-style" }));
  expect(input).not.toBeVisible();
});
