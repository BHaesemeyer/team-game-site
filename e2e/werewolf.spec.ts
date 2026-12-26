import { expect, test, type Player } from "./players";

type Role = "Werewolf" | "Seer" | "Doctor" | "Villager";

/** Starts a game with four players, who read their cards. Returns who got which role. */
async function deal(player: (name: string) => Promise<Player>) {
  const host = await player("Ann");
  const everyone = [host];
  const code = await host.create("Werewolf");
  for (const name of ["Bob", "Cat", "Dan"]) {
    const guest = await player(name);
    await guest.joinByLink(code);
    everyone.push(guest);
  }
  for (const p of everyone) await p.expectToFit();
  await host.tap("Start Werewolf");

  const roles = {} as Record<Role, Player>;
  for (const p of everyone) {
    await p.tap(/Tap to see your card/);
    roles[(await p.page.getByRole("heading", { level: 2 }).innerText()) as Role] = p;
    await p.expectToFit();
  }
  // Four players always get one of each of these.
  expect(Object.keys(roles).sort()).toEqual(["Doctor", "Seer", "Villager", "Werewolf"]);
  for (const p of everyone) await p.tap("I'm ready");
  return { host, everyone, roles };
}

/** Picks someone on the village screen, then confirms with the button that names them. */
async function choose(player: Player, target: Player, verb: string): Promise<void> {
  await player.page.locator("ul.village").getByRole("button", { name: target.name }).click();
  await player.tap(`${verb} ${target === player ? "yourself" : target.name}`);
}

test("the village finds the werewolf, with refreshes along the way", async ({ player }) => {
  const { host, everyone, roles } = await deal(player);
  const { Werewolf: wolf, Seer: seer, Doctor: doctor, Villager: villager } = roles;

  await choose(seer, wolf, "Check");
  await expect(seer.page.getByRole("status").first()).toHaveText(`${wolf.name} is a werewolf.`);
  // What the seer learned must survive a refresh, because they only get one look.
  await seer.page.reload();
  await expect(seer.page.getByRole("status").first()).toHaveText(`${wolf.name} is a werewolf.`);
  await seer.expectToFit();
  await choose(doctor, doctor, "Guard");
  await choose(villager, seer, "Suspect");
  await choose(wolf, villager, "Attack");

  await expect(seer.heading(`The werewolves got ${villager.name}`)).toBeVisible();
  await expect(villager.heading("The werewolves got you")).toBeVisible();
  for (const p of everyone) await p.expectToFit();
  await host.page.reload();
  await host.tap("Start the vote");

  await choose(seer, wolf, "Vote for");
  await choose(doctor, wolf, "Vote for");
  await wolf.page.reload();
  await choose(wolf, seer, "Vote for");
  await expect(seer.heading(`${wolf.name} is out`)).toBeVisible();
  await expect(wolf.heading("You've been voted out")).toBeVisible();
  for (const p of everyone) await p.expectToFit();
  await host.tap("See who won");

  for (const p of everyone) {
    await expect(p.heading("The village wins!")).toBeVisible();
    await expect(p.page.getByText(p === wolf ? "you lost" : "you won")).toBeVisible();
    await p.expectToFit();
  }
  await host.tap("Back to the lobby");
  await expect(host.button("Start Werewolf")).toBeVisible();
});

test("the werewolf wins once half of those left are werewolves", async ({ player }) => {
  const { host, everyone, roles } = await deal(player);
  const { Werewolf: wolf, Seer: seer, Doctor: doctor, Villager: villager } = roles;

  // The doctor guards the right person, so nobody goes on the first night.
  await choose(seer, villager, "Check");
  await expect(seer.page.getByRole("status").first()).toHaveText(`${villager.name} is not a werewolf.`);
  await choose(doctor, seer, "Guard");
  await choose(villager, seer, "Suspect");
  await choose(wolf, seer, "Attack");
  await expect(host.heading("Everyone woke up")).toBeVisible();
  await host.tap("Start the vote");

  // The village turns on one of its own.
  await choose(wolf, villager, "Vote for");
  await choose(seer, villager, "Vote for");
  await choose(villager, wolf, "Vote for");
  await doctor.tap("Send nobody out");
  await doctor.tap("Vote for nobody");
  await expect(host.heading(host === villager ? "You've been voted out" : `${villager.name} is out`)).toBeVisible();
  await host.tap("Go to night");

  await expect(villager.heading("The village sleeps")).toBeVisible();
  await choose(seer, doctor, "Check");
  await choose(doctor, doctor, "Guard");
  await choose(wolf, seer, "Attack");
  for (const p of everyone) {
    await expect(p.heading("The werewolves win!")).toBeVisible();
    await expect(p.page.getByText(p === wolf ? "you won" : "you lost")).toBeVisible();
  }
});
