import { expect, test, type Player } from "./players";

const PHRASES: Record<string, [string, string]> = {
  Ann: ["Star Wars", "Karaoke night"],
  Bob: ["Tax season", "Pineapple pizza"],
  Cat: ["Moon landing", "Bagpipes"],
  Dan: ["Lost luggage", "Volcano"],
};

/** Finds who is up, their teammate and the other two, by what is on their screens. */
async function rolesOf(everyone: Player[]) {
  await expect(everyone[0]!.heading(/ up$/)).toBeVisible();
  const has = async (text: string | RegExp) => {
    const shown = await Promise.all(everyone.map((p) => p.page.getByText(text).isVisible()));
    return everyone.filter((_, i) => shown[i]);
  };
  const [giver] = await has("You're up");
  const [mate] = await has("This is your team. Get ready to guess.");
  return { giver: giver!, mate: mate!, rivals: everyone.filter((p) => p !== giver && p !== mate) };
}

/** The phrase on the clue giver's card, once their turn has started. */
const phraseOf = async (giver: Player) =>
  (await giver.heading(/^Get your team to say: /).innerText()).replace("Get your team to say:", "").trim();

async function guess(player: Player, text: string): Promise<void> {
  await player.page.getByLabel("Your guess").fill(text);
  await player.page.getByLabel("Your guess").press("Enter");
}

/** Guesses everything left in the round. */
async function clearRound(giver: Player, mate: Player, left: number): Promise<void> {
  for (; left > 0; left--) {
    for (const p of [giver, mate]) await expect(p.page.getByText(new RegExp(`${left} phrases? left`))).toBeVisible();
    await guess(mate, await phraseOf(giver));
  }
}

test("plays all three rounds, with refreshes along the way", async ({ player }) => {
  const everyone = await Promise.all(["Ann", "Bob", "Cat", "Dan"].map(player));
  const [ann, bob, cat, dan] = everyone as [Player, Player, Player, Player];
  const code = await ann.create("Word Gets Around");
  for (const p of [bob, cat, dan]) await p.joinByLink(code);
  await ann.page.getByLabel("Phrases each player writes").selectOption("2");
  await expect(bob.page.getByRole("definition").first()).toHaveText("2");
  for (const p of everyone) await p.expectToFit();
  await ann.tap("Start Word Gets Around");

  for (const p of everyone) {
    await expect(p.heading("Write 2 things to guess")).toBeVisible();
    await p.expectToFit();
    const [first, second] = PHRASES[p.name]!;
    await p.page.getByLabel("Phrase 1").fill(first);
    await p.page.getByLabel("Phrase 2").fill(first);
    await expect(p.page.getByText("Two of these are the same.")).toBeVisible();
    await p.page.getByLabel("Phrase 2").fill(second);
    await p.tap("Add them to the pile");
    if (p === ann) {
      await expect(ann.page.getByText("Yours are in the pile.")).toBeVisible();
      await ann.page.reload();
      await expect(ann.page.getByText("Karaoke night")).toBeVisible();
    }
  }
  for (const p of everyone) {
    await expect(p.heading(/^You're with the /)).toBeVisible();
    await p.expectToFit();
  }
  await ann.tap("Shuffle the teams");
  await ann.tap("Start round 1");

  // Round 1: as many clues as you like, but not the words on the card.
  let { giver, mate, rivals } = await rolesOf(everyone);
  for (const p of everyone) await p.expectToFit();
  await giver.tap("Start my 90 seconds");
  const first = await phraseOf(giver);
  const clues = giver.page.getByLabel("Your clues");
  await clues.fill(`It's ${first}`);
  await giver.tap("Send");
  await expect(giver.page.getByRole("alert")).toContainText("wasn't sent");
  for (const clue of ["zig zag", "zoom zoom"]) {
    await clues.fill(clue);
    await clues.press("Enter");
  }
  await expect(mate.page.getByRole("status")).toContainText("zoom zoom");
  await expect(rivals[0]!.page.getByRole("log")).toContainText("zig zag");
  await expect(rivals[0]!.page.getByLabel("Your guess")).toHaveCount(0);
  await expect(mate.page.getByText(first, { exact: true })).toHaveCount(0);

  await guess(mate, "a wild stab");
  await expect(mate.page.getByLabel("Your guess")).toBeFocused();
  for (const p of everyone) await p.expectToFit();
  await giver.tap(`Count ${mate.name}'s guess: a wild stab`);
  await expect(rivals[1]!.page.getByRole("log")).toContainText(`${first} ${mate.name} got it`);
  await giver.page.reload();
  const second = await phraseOf(giver);
  await giver.tap("Skip");
  await expect(giver.heading(second)).toHaveCount(0);
  await clearRound(giver, mate, 7);

  // Round 2: one clue each.
  await expect(ann.heading(/got 8$/)).toBeVisible();
  ({ giver, mate, rivals } = await rolesOf(everyone));
  await expect(giver.page.getByText("Round 2 of 3: One clue")).toBeVisible();
  for (const p of everyone) await p.expectToFit();
  await giver.tap("Start my 90 seconds");
  await giver.page.getByLabel("Your one clue").fill("zig zag");
  await giver.tap("Send");
  await expect(giver.page.getByPlaceholder("Your clue is in")).toBeVisible();
  await expect(giver.button("Send")).toBeDisabled();
  await expect(mate.page.getByRole("status")).toContainText("zig zag");
  await clearRound(giver, mate, 8);

  // Round 3: drawing.
  await expect(ann.heading(/got 8$/)).toBeVisible();
  ({ giver, mate, rivals } = await rolesOf(everyone));
  await giver.tap("Start my 90 seconds");
  const pad = giver.page.getByRole("img", { name: "Your sketch" });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await giver.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await giver.page.mouse.down();
  await giver.page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 5 });
  await giver.page.mouse.up();
  const picture = (p: Player) => p.page.locator("canvas.sketch").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const drawn = await picture(giver);
  for (const p of [mate, ...rivals]) await expect.poll(() => picture(p)).toBe(drawn);
  await guess(mate, "a flat line");
  await expect(giver.button(`Count ${mate.name}'s guess: a flat line`)).toBeVisible();
  for (const p of everyone) await p.expectToFit();
  await giver.page.reload();
  await expect.poll(() => picture(giver)).toBe(drawn);
  await clearRound(giver, mate, 8);

  // One team was up in rounds 1 and 3, and the other in round 2.
  for (const p of everyone) {
    await expect(p.heading(/^The (Chatterboxes|Blabbermouths) win!$/)).toBeVisible();
    await expect(p.page.getByRole("row", { name: /^Total (16 8|8 16)$/ })).toBeVisible();
    await p.expectToFit();
  }
  await ann.tap("Back to the lobby");
  await expect(cat.page.getByText("Waiting for the host to start.")).toBeVisible();
});

test("the turn passes to the other team when time runs out", async ({ player }) => {
  const everyone = await Promise.all(["Ann", "Bob", "Cat", "Dan"].map(player));
  const [ann, ...others] = everyone as [Player, Player, Player, Player];
  const code = await ann.create("Word Gets Around");
  for (const p of others) await p.joinByLink(code);
  await ann.page.getByLabel("Phrases each player writes").selectOption("2");
  await ann.page.getByLabel("Time for each turn").selectOption("30");
  await ann.tap("Start Word Gets Around");
  for (const p of everyone) {
    for (const i of [0, 1]) await p.page.getByLabel(`Phrase ${i + 1}`).fill(PHRASES[p.name]![i]!);
    await p.tap("Add them to the pile");
  }
  await ann.tap("Start round 1");
  const before = await rolesOf(everyone);
  await before.giver.tap("Start my 30 seconds");
  await guess(before.mate, await phraseOf(before.giver));
  await expect(ann.heading(/got 1$/)).toBeVisible({ timeout: 40_000 });
  const after = await rolesOf(everyone);
  expect(before.rivals).toContain(after.giver);
  await expect(ann.page.getByText("7 phrases left in this round.")).toBeVisible();
});
