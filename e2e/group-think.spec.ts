import { expect, test, type Player } from "./players";

async function answer(player: Player, text: string): Promise<void> {
  await player.page.getByLabel("What will most people say?").fill(text);
  await player.tap("Lock it in");
  await expect(player.page.getByText(`You said ${text}`)).toBeVisible();
}

test("plays to a winner, with refreshes along the way", async ({ player }) => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const everyone = [ann, bob, cat];

  const code = await ann.create("Group Think");
  await bob.joinByLink(code);
  await cat.joinByCode(code);
  await ann.page.getByLabel("Points to win").fill("2");
  await ann.page.getByLabel("Points to win").press("Enter");
  await expect(bob.page.getByRole("definition").first()).toHaveText("2");
  for (const p of everyone) await p.expectToFit();
  await ann.tap("Start Group Think");

  // Round 1: Bob refreshes after answering, and Cat before.
  await expect(cat.page.getByText("Round 1 · first to 2")).toBeVisible();
  const prompt = await cat.page.getByRole("heading", { level: 1 }).innerText();
  await answer(bob, "Pizzas");
  await bob.page.reload();
  await expect(bob.page.getByText("You said Pizzas")).toBeVisible();
  await cat.page.reload();
  await expect(cat.page.getByRole("heading", { level: 1 })).toHaveText(prompt);
  for (const p of everyone) await p.expectToFit();
  await answer(cat, "tacos");
  await ann.page.getByLabel("What will most people say?").fill("pizza");
  await ann.tap("Lock it in");

  await expect(ann.page.getByText("You're with the group. That's a point!")).toBeVisible();
  await expect(bob.page.getByText("You're with the group. That's a point!")).toBeVisible();
  await expect(cat.page.getByText("The group went another way.")).toBeVisible();
  for (const p of everyone) await p.expectToFit();

  // The host refreshes and is still the host.
  await ann.page.reload();
  await ann.tap("Next round");

  // Round 2: nobody matches until the host combines two answers.
  await expect(bob.page.getByText("Round 2 · first to 2")).toBeVisible();
  await answer(ann, "TV");
  await answer(cat, "radio");
  await bob.page.getByLabel("What will most people say?").fill("television");
  await bob.tap("Lock it in");
  await expect(bob.page.getByText("Nobody matched, so no points this round.")).toBeVisible();
  await ann.tap(/^TV/);
  await ann.tap(/^television/);
  await expect(bob.page.getByText("You're with the group. That's a point!")).toBeVisible();
  await ann.tap("See who won");

  for (const p of everyone) {
    await expect(p.heading("Ann and Bob win!")).toBeVisible();
    await p.expectToFit();
  }
  await ann.tap("Back to the lobby");
  await expect(cat.page.getByText("Waiting for the host to start.")).toBeVisible();
});
