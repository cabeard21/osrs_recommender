import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import type { Point } from "../src/components/PvpResults";

async function checkFullTag(
  page: Page,
  point: Point,
  inventoryIds: Record<number, number> = {},
) {
  await page.getByRole("button", { name: "Export mobile bank tag" }).click();
  const dialog = page.getByRole("dialog", { name: "Export mobile bank tag" });
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  const ids = new Set(
    Object.values(point.loadouts).flatMap((set) =>
      Object.values(set.equipment).map((id) => inventoryIds[id] ?? id),
    ),
  );
  const code = await dialog.getByLabel("Bank tag code").inputValue();
  const [version, count, ...entries] = code.split(",").map(Number);
  expect([version, count, entries.length]).toEqual([1, ids.size, ids.size * 3]);
  expect(new Set(entries.filter((_, i) => i % 3 === 0))).toEqual(ids);
  const cells = entries.flatMap((x, i) =>
    i % 3 === 1 ? [`${x},${entries[i + 1]}`] : [],
  );
  expect(new Set(cells).size).toBe(ids.size);
  await dialog
    .getByRole("button", { name: "Close Export mobile bank tag" })
    .click();
}

async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function accessible(page: Page) {
  const audit = await new AxeBuilder({ page }).analyze();
  expect(
    audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
}

test("PvP setup, run and restore with the seeded account", async ({ page }) => {
  await page.request.post("/test/seed-joint");
  await page.goto("/gear-next/");
  await page.getByRole("button", { name: "PvP Tribrid", exact: true }).click();
  const run = page.getByRole("button", { name: "Run optimization" });
  await expect(run).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Refresh account" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Skip to workspace" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#pvp$/);
  await fits(page);
  const setup = page.getByRole("region", { name: "Optimization parameters" });
  for (const name of ["Magic", "Special attack", "Ranged"])
    await setup.getByRole("checkbox", { name, exact: true }).uncheck();
  await setup.getByLabel("Budget (GP)", { exact: true }).fill("10k");
  const opponents = setup.getByRole("region", { name: "Opponents" });
  for (let i = 0; i < 6; i++)
    await opponents
      .getByRole("button", { name: /^Remove / })
      .last()
      .click();
  const details = opponents.locator("summary").first();
  await details.click();
  await opponents.getByLabel("Enter defence bonuses directly").check();
  await opponents.getByLabel("Slash defence bonus").fill("55");
  await setup.getByText("Saved setups").click();
  await setup.getByText("Save PvP setup").click();
  await setup.getByText("Reset", { exact: true }).click();
  await setup.getByText("Load PvP setup").click();
  await details.click();
  await expect(opponents.getByLabel("Slash defence bonus")).toHaveValue("55");
  await setup.getByLabel("Actions each way").fill("13");
  await run.click();
  await expect(setup.getByLabel("Actions each way")).toBeFocused();
  await setup.getByLabel("Actions each way").fill("4");
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/ui-api/gear/pvp") && r.request().method() === "POST",
  );
  await run.click();
  const reply = await response;
  expect(reply.status(), await reply.text()).toBe(200);
  expect(reply.request().postDataJSON().budget_gp).toBe(10000);
  const heading = page.getByRole("heading", {
    name: "Best tribrid setup found",
  });
  await expect(heading).toBeInViewport();
  await expect(
    page.getByRole("table", { name: "Equipment comparison" }),
  ).toBeVisible();
  const exportTag = page.getByRole("button", {
    name: "Export mobile bank tag",
  });
  await exportTag.click();
  const tag = page.getByRole("dialog", { name: "Export mobile bank tag" });
  await expect(tag.getByText(/Full tribrid setup/)).toBeVisible();
  await expect(tag.getByRole("combobox")).toHaveCount(0);
  await expect(tag.getByLabel("Bank tag code")).toHaveValue(/^1,[1-9]\d*,/);
  await accessible(page);
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(exportTag).toBeFocused();
  await exportTag.click();
  await page.goBack();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.getByRole("button", { name: "PvP Tribrid", exact: true }).click();
  await expect(tag).toHaveCount(0);
  await accessible(page);
  await fits(page);
  await page.getByRole("button", { name: "Tradeoffs", exact: true }).click();
  await page.getByLabel("Reweight Regular DPS").fill("0");
  await expect(page.getByText("Restore run weights")).toBeVisible();
  await setup.getByLabel("Actions each way").fill("1");
  await expect(page.getByText(/Result outdated/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ChatGPT handoff" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("pvp-tribrid.json");
  const payload = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(payload.scenario.max_swaps).toBe(4);
  expect(payload.result.scenario.max_swaps).toBe(4);
  expect(payload.draft.max_swaps).toBe(1);
  await page.getByText("Restore run settings").click();
  await expect(setup.getByLabel("Actions each way")).toHaveValue("4");
  await page.getByRole("button", { name: "Multi-style", exact: true }).click();
  await page.getByRole("button", { name: "PvP Tribrid", exact: true }).click();
  await expect(page.getByLabel("Reweight Regular DPS")).toHaveValue("0");
  await fits(page);
});

// Optional local replay keeps account data outside source control.
const handoff = process.env.GEAR_PVP_HANDOFF;
if (handoff) {
  test("replays the five-set PvP regression handoff without another search", async ({
    page,
    isMobile,
  }) => {
    const { scenario, result } = JSON.parse(await readFile(handoff, "utf8"));
    await page.request.post("/test/seed-joint");
    const { account } = await (
      await page.request.get("/ui-api/gear/context")
    ).json();
    let submissions = 0;
    await page.route("**/ui-api/gear/pvp", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      submissions++;
      return route.fulfill({ json: result });
    });
    await page.goto("/gear#pvp");
    await page.evaluate(
      ({ id, scenario }) =>
        localStorage.setItem("gear.pvp.v1." + id, JSON.stringify(scenario)),
      { id: account.player_id, scenario },
    );
    const button = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    await page.getByRole("main").getByText("Saved setups").click();
    await button("Load PvP setup").click();
    await expect(page.getByText("Loaded saved setup")).toBeVisible();
    const post = page.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/gear/pvp"),
    );
    await button("Run optimization").click();
    expect((await post).postDataJSON()).toEqual({
      ...scenario,
      expected_snapshot_id: account.snapshot_id,
    });
    await expect(
      page.getByText("77.59 / 100", { exact: true }),
    ).toBeInViewport();
    await expect(page.getByText("8 / 10", { exact: true })).toBeVisible();
    const comparison = page.getByRole("table", {
      name: "Equipment comparison",
    });
    await expect(comparison.getByRole("columnheader")).toHaveCount(
      isMobile ? 3 : 6,
    );
    const { points } = result.frontiers.find(
      (g: { limit: number | null }) => g.limit === scenario.max_swaps,
    );
    await checkFullTag(page, points[0], result.inventory_form_ids);
    await accessible(page);
    await button(/^Melee switches/).click();
    await expect(
      page.getByRole("region", { name: "Switches", exact: true }),
    ).toBeFocused();
    await fits(page);
    await button("Matchups").click();
    await accessible(page);
    await expect(
      page.getByRole("slider", { name: "Inspect KO chance" }),
    ).toHaveAttribute("aria-valuetext", /0\.000946%/);
    await fits(page);
    await button("Tradeoffs").click();
    await expect(page.getByText(/30 Pareto setups/)).toBeVisible();
    await accessible(page);
    await button("Parallel coordinates").click();
    await accessible(page);
    await fits(page);
    await button("Parallel coordinates").click();
    await button("Next setups").click();
    await button("Setup 21").click();
    await button("View selected equipment").click();
    await expect(page.getByText("Rank 21 of 30")).toBeVisible();
    await checkFullTag(page, points[20], result.inventory_form_ids);
    await button("Tradeoffs").click();
    await expect(button("Setup 21")).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Reweight Regular DPS").fill("0");
    await expect(button("Setup 1")).toHaveAttribute("aria-pressed", "true");
    await button(/^Unrestricted/).click();
    await expect(page.getByText(/39 Pareto setups/)).toBeVisible();
    await fits(page);
    await button(/^0 actions/).click();
    await expect(page.getByText(/No feasible setup/)).toBeVisible();
    expect(submissions).toBe(1);
  });
}

test("PvP setup is accessible before optimization", async ({ page }) => {
  await page.request.post("/test/seed-joint");
  await page.goto("/gear#pvp");
  await expect(
    page.getByRole("button", { name: "Run optimization" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("group", { name: /^Opponent [0-9]/ }),
  ).toHaveCount(7);
  await page
    .getByRole("group", { name: "Magic", exact: true })
    .locator("summary")
    .first()
    .click();
  await expect(page.getByLabel("Regular spell")).toBeVisible();
  await accessible(page);
  await fits(page);
});
