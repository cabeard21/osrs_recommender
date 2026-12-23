import { expect, test } from "@playwright/test";

test("selects a smoke battlestaff and explains its spell bonus", async ({
  page,
}) => {
  expect((await page.request.post("/test/seed-smoke-staff")).ok()).toBe(true);
  await page.goto("/gear-next/");
  await page.getByRole("button", { name: "magic", exact: true }).click();
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/ui-api/gear/optimizations" &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Run optimization", exact: true })
    .click();
  const response = await pending;
  expect(response.status(), await response.text()).toBe(200);
  const selected = (await response.json()).result.selected_solution.loadouts[
    "role-1"
  ];
  expect(selected.equipment.weapon).toBe(11998);
  expect(selected.performance.staff_effect).toMatchObject({
    item_id: 11998,
    cast_ticks: 5,
    accuracy_percent: 10,
    damage_percent: 10,
  });
  await expect(page.getByLabel("Staff effect").first()).toContainText(
    "+10% accuracy and damage",
  );
  await expect(
    page.getByLabel("Selected combat configuration").first(),
  ).toContainText("Smoke battlestaff");
  if (process.env.GEAR_E2E_NATIVE === "1") {
    const diagnostics = await (
      await page.request.get("/test/native-diagnostics")
    ).json();
    expect(diagnostics.native_requests).toBeGreaterThan(0);
    expect(diagnostics.fallback_requests).toBe(0);
  }
});
