import { expect, test } from "./players";

test("the start page links to the privacy page, where a player can turn off their ID", async ({ player }) => {
  const ann = await player("Ann");
  await ann.page.goto("/");
  await ann.page.evaluate(() => localStorage.setItem("visitor", "11111111-2222-3333-4444-555555555555"));
  const opened = ann.page.waitForEvent("popup");
  await ann.page.getByRole("link", { name: "Privacy and opt-out" }).click();
  const privacy = await opened;

  const choice = privacy.getByLabel("Use a player ID to count me");
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await expect(privacy.getByRole("status")).toContainText("You won't have a player ID");
  await privacy.reload();
  await expect(choice).not.toBeChecked();

  // The game still works, and no ID comes back.
  await ann.create("Group Think");
  await expect(ann.heading("Players (1)")).toBeVisible();
  expect(await ann.page.evaluate(() => localStorage.getItem("visitor"))).toBeNull();
});
