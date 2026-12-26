import { expect, test, type Player } from "./players";

async function fake(player: Player, text: string): Promise<void> {
  await player.page.getByLabel("Fill the gap").fill(text);
  await player.tap("Sell it");
}

test("plays to the awards, with refreshes along the way", async ({ player }) => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const everyone = [ann, bob, cat];

  const code = await ann.create("Truth Be Sold");
  await bob.joinByLink(code);
  await cat.joinByCode(code);
  await ann.page.getByLabel("Questions").selectOption("5");
  await expect(bob.page.getByRole("definition").first()).toHaveText("5");
  for (const p of everyone) await p.expectToFit();
  await ann.tap("Start Truth Be Sold");

  for (let round = 1; round <= 5; round++) {
    // Made-up words, so they can't match an answer.
    const fakes = ["Annwozzle", "Bobwozzle", "Catwozzle"].map((word) => `${word} ${round}`.toUpperCase());
    await expect(bob.page.getByText(`Question ${round} of 5`)).toBeVisible();
    await fake(ann, fakes[0]!);
    await expect(ann.page.getByText(`Your fake is ${fakes[0]}`)).toBeVisible();
    if (round === 1) {
      await ann.page.reload();
      await expect(ann.page.getByText(`Your fake is ${fakes[0]}`)).toBeVisible();
      for (const p of everyone) await p.expectToFit();
    }
    await fake(bob, fakes[1]!);
    await fake(cat, fakes[2]!);

    // Bob and Cat both fall for Ann's fake, and Ann falls for Bob's.
    await expect(ann.button(new RegExp(fakes[0]!))).toBeDisabled();
    await ann.tap(fakes[1]!);
    await ann.tap(/Just a hunch/);
    await expect(ann.page.getByText(`You picked ${fakes[1]}, on a hunch.`)).toBeVisible();
    await bob.tap(fakes[0]!);
    await bob.tap(/I'm certain/);
    if (round === 1) {
      await bob.page.reload();
      await expect(bob.page.getByText(`You picked ${fakes[0]}, and you're certain.`)).toBeVisible();
      for (const p of everyone) await p.expectToFit();
    }
    await cat.tap(fakes[0]!);
    await cat.tap(/Just a hunch/);

    await expect(ann.page.getByText("You fell for a fake. +3 points this round.")).toBeVisible();
    await expect(bob.page.getByText("You fell for a fake. −1 point this round.")).toBeVisible();
    if (round === 1) {
      await cat.tap(`Ribbon for ${fakes[1]}, 0 so far`);
      await expect(bob.button(`Ribbon for ${fakes[1]}, 1 so far`)).toBeDisabled();
      await expect(cat.page.getByText("You have 2 left for the whole game.")).toBeVisible();
      for (const p of everyone) await p.expectToFit();
    }
    await ann.tap(round === 5 ? "See who won" : "Next question");
  }

  for (const p of everyone) {
    await expect(p.heading("Ann wins!")).toBeVisible();
    await expect(p.page.getByText("fooled people 10 times")).toBeVisible();
    await expect(p.page.getByText("won 1 ribbon")).toBeVisible();
    await p.expectToFit();
  }
  await ann.tap("Back to the lobby");
  await expect(cat.page.getByText("Waiting for the host to start.")).toBeVisible();
});
