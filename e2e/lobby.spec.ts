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

test("the host switches the lobby to another game and everyone comes along", async ({ player }) => {
  const [ann, bob, cat, dan] = await Promise.all(["Ann", "Bob", "Cat", "Dan"].map(player));
  const everyone = [ann!, bob!, cat!, dan!];
  const code = await ann!.create("Group Think");
  await bob!.joinByLink(code);
  await cat!.joinByLink(code);
  await dan!.joinByLink(code);

  // Play some Group Think first, then go back to the lobby.
  await ann!.tap("More points");
  await expect(bob!.page.getByText("12", { exact: true })).toBeVisible();
  await ann!.tap("Start Group Think");
  await expect(bob!.page.getByLabel("What will most people say?")).toBeVisible();
  await expect(ann!.button("Werewolf")).toHaveCount(0);
  await ann!.tap("End game");
  await ann!.tap("End it for everyone?");

  await expect(ann!.button("Group Think")).toHaveAttribute("aria-pressed", "true");
  await expect(bob!.button("Werewolf")).toHaveCount(0);
  await ann!.tap("Werewolf");
  for (const p of everyone) {
    await expect(p.heading("Werewolf settings")).toBeVisible();
    await expect(p.heading("Players (4)")).toBeVisible();
    await p.expectToFit();
  }
  await ann!.tap("Start Werewolf");
  await expect(dan!.heading("Your secret role")).toBeVisible();
  await ann!.tap("End game");
  await ann!.tap("End it for everyone?");

  await ann!.tap("Sketchy Intel");
  await expect(dan!.heading("Sketchy Intel settings")).toBeVisible();
  await dan!.page.reload();
  await expect(dan!.heading("Sketchy Intel settings")).toBeVisible();

  // Switching back finds the settings as they were left.
  await ann!.tap("Group Think");
  await expect(bob!.page.getByText("12", { exact: true })).toBeVisible();
});

test("the start page has room for many games, and describes the one you pick", async ({ player }) => {
  const ann = await player("Ann");
  // Add 20 made-up games to the real ones.
  await ann.page.route("**/games.js", async (route) => {
    const response = await route.fetch();
    const extra = `
      for (let n = 1; n <= 20; n++) {
        GAMES.push({ id: "extra-" + n, name: "Another Game " + n, pitch: "Pitch " + n + ".", players: "Any" });
      }`;
    await route.fulfill({ response, body: (await response.text()) + extra });
  });
  await ann.page.goto("/");
  await ann.expectToFit();

  const createButton = ann.button(/^Create a /);
  const pageY = () => createButton.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await pageY();
  const pitch = ann.page.getByText("Pitch 20.", { exact: true });
  await expect(pitch).toBeHidden();
  await ann.page.getByRole("radio", { name: "Another Game 20" }).check();
  await expect(pitch).toBeVisible();
  await expect(ann.button("Create a Another Game 20 lobby")).toBeVisible();
  expect(await pageY(), "the form moves when the pick changes").toBeCloseTo(before, 0);

  const picker = await ann.page.getByRole("group", { name: "Pick a game" }).boundingBox();
  expect(picker!.height).toBeLessThan(1200);
});
