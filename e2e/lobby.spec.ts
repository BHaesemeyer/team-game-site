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
  await expect(ann!.page.getByLabel("Game", { exact: true })).toHaveCount(0);
  await ann!.tap("End game");
  await ann!.tap("End it for everyone?");

  const gameList = ann!.page.getByLabel("Game", { exact: true });
  await expect(gameList).toHaveValue("group-think");
  await expect(bob!.page.getByLabel("Game", { exact: true })).toHaveCount(0);
  await gameList.selectOption("Werewolf");
  for (const p of everyone) {
    await expect(p.heading("Werewolf settings")).toBeVisible();
    await expect(p.heading("Players (4)")).toBeVisible();
    await p.expectToFit();
  }
  await ann!.tap("Start Werewolf");
  await expect(dan!.heading("Your secret role")).toBeVisible();
  await ann!.tap("End game");
  await ann!.tap("End it for everyone?");

  await gameList.selectOption("Sketchy Intel");
  await expect(dan!.heading("Sketchy Intel settings")).toBeVisible();
  await dan!.page.reload();
  await expect(dan!.heading("Sketchy Intel settings")).toBeVisible();

  // Switching back finds the settings as they were left.
  await gameList.selectOption("Group Think");
  await expect(bob!.page.getByText("12", { exact: true })).toBeVisible();
});

test("the start page shows three games at a time and loops through them all", async ({ player }) => {
  const ann = await player("Ann");
  await ann.page.goto("/");
  const picker = ann.page.getByRole("group", { name: "Pick a game" });
  const cards = picker.getByRole("radio");
  const middle = picker.getByRole("radio", { checked: true });
  const createButton = ann.button(/^Create an? /);
  const pageY = () => createButton.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(1)).toBeChecked();
  await expect(createButton).toHaveText("Create a Group Think lobby");
  await ann.expectToFit();
  const before = await pageY();

  // Down through every game and back to the first.
  const seen = new Set<string>();
  do {
    seen.add(await createButton.innerText());
    await ann.tap("Next game");
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(1)).toBeChecked();
    expect(await pageY(), "the form moves when the pick changes").toBeCloseTo(before, 0);
  } while ((await createButton.innerText()) !== "Create a Group Think lobby" && seen.size < 50);
  expect(seen.size).toBeGreaterThanOrEqual(5);

  // Up goes past the first game to the last.
  await ann.tap("Previous game");
  await expect(createButton).not.toHaveText("Create a Group Think lobby");
  await ann.tap("Next game");
  await expect(createButton).toHaveText("Create a Group Think lobby");

  // A card above or below can be picked directly, and the arrow keys work too.
  await expect(cards).toHaveCount(3);
  await cards.nth(2).click();
  await expect(createButton).toHaveText("Create a Werewolf lobby");
  await expect(middle).toBeFocused();
  await ann.page.keyboard.press("ArrowDown");
  await expect(createButton).toHaveText("Create a Sketchy Intel lobby");
  await expect(middle).toBeFocused();
  await ann.page.keyboard.press("ArrowUp");
  await expect(createButton).toHaveText("Create a Werewolf lobby");
});
