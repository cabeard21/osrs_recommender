import { expect, test, type Page } from "@playwright/test";

async function optimize(page: Page) {
  const pending = page.waitForResponse(
    (reply) =>
      new URL(reply.url()).pathname.endsWith("/ui-api/gear/optimizations") &&
      reply.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Run optimization", exact: true })
    .click();
  const reply = await pending;
  expect(reply.status(), await reply.text()).toBe(200);
  return reply.json();
}

test("custom target stats and dragonbane carry from Single to independent Multi configurations", async ({
  page,
}) => {
  expect((await page.request.post("/test/seed-dragonbane")).ok()).toBe(true);
  await page.goto("/gear-next/");
  await page.getByRole("button", { name: "melee", exact: true }).click();
  await page.getByText("Use custom target stats", { exact: true }).click();
  await page
    .getByLabel("Custom target", { exact: true })
    .fill("Practice target");
  await page.getByRole("checkbox", { name: "Dragon target" }).check();
  await page.getByText("Target defence details").click();
  await page.getByLabel("magic defence bonus").fill("-25");
  await page.getByLabel("Elemental weakness").selectOption("fire");
  await page.getByLabel("Weakness percent").fill("50");

  const single = await optimize(page);
  const original = single.scenario.roles[0].target;
  expect(original).toMatchObject({
    name: "Practice target",
    traits: ["dragon"],
    bonuses: { magic: -25 },
    weakness_element: "fire",
    weakness_percent: 50,
  });
  expect(
    single.result.selected_solution.loadouts["role-1"].performance
      .dragonbane_bonus.item_id,
  ).toBe(22978);

  await page.getByRole("button", { name: "Multi-style", exact: true }).click();
  const second = page.getByRole("group", {
    name: "Configuration 2",
    exact: true,
  });
  await second.getByText("Use custom target stats", { exact: true }).click();
  await second.getByRole("checkbox", { name: "Dragon target" }).uncheck();
  await second.getByText("Target defence details").click();
  await second.getByLabel("magic defence bonus").fill("0");

  const multi = await optimize(page);
  expect(multi.scenario.roles[0].target).toEqual(original);
  expect(multi.scenario.roles[1].target).toEqual({
    ...original,
    traits: [],
    bonuses: { ...original.bonuses, magic: 0 },
  });
});
