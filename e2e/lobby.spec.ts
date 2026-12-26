import { expect, test } from "./players";

test("a refresh in the lobby keeps your place", async ({ player }) => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const code = await ann.create("Group Think");
  await bob.joinByLink(code);
  await expect(ann.heading("Players (2)")).toBeVisible();

  await ann.page.reload();
  await expect(ann.button("Start Group Think")).toBeVisible();
  await expect(ann.heading("Players (2)")).toBeVisible();
  await expect(bob.heading("Players (2)")).toBeVisible();
});

test("the host can remove a player, and a player can leave", async ({ player }) => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const code = await ann.create("Group Think");
  await bob.joinByLink(code);
  await cat.joinByLink(code);

  await ann.tap("Remove Bob");
  await expect(bob.page.getByRole("alert")).toHaveText("The host removed you from the lobby.");
  await expect(bob.heading("Pick a game")).toBeVisible();

  await cat.tap("Leave");
  await cat.tap("Really leave?");
  await expect(cat.heading("Pick a game")).toBeVisible();
  await expect(ann.heading("Players (1)")).toBeVisible();
});

test("a wrong code and a missing name are explained", async ({ player }) => {
  const ann = await player("Ann");
  await ann.page.goto("/");
  await ann.tap("Create a Group Think lobby");
  await expect(ann.page.getByRole("alert")).toHaveText("Enter your name first.");

  await ann.page.getByLabel("Your name").fill("Ann");
  // Codes never contain vowels, so this lobby can't exist.
  await ann.page.getByLabel("Or join a lobby with its code").fill("AEIO");
  await ann.tap("Join");
  await expect(ann.page.getByRole("alert")).toContainText("There's no lobby AEIO.");
});
