// Shared by the page and the server, so the lobby can show the mix before the game starts.

/** The most werewolves a group can have without the game ending on the first night. */
export const maxWerewolves = (players) => Math.max(1, Math.floor((players - 2) / 2));

function balancedWerewolves(players) {
  if (players <= 6) return 1;
  if (players <= 11) return 2;
  if (players <= 16) return 3;
  return players <= 22 ? 4 : 5;
}

/**
 * How many of each role a group of this size gets.
 * @param {number} players
 * @param {{ werewolves: number, seer: boolean, doctor: boolean }} config `werewolves` is 0 to pick a balanced number.
 */
export function roleCounts(players, config) {
  const werewolf = Math.min(config.werewolves || balancedWerewolves(players), maxWerewolves(players));
  const seer = config.seer ? 1 : 0;
  const doctor = config.doctor ? 1 : 0;
  return { werewolf, seer, doctor, villager: Math.max(0, players - werewolf - seer - doctor) };
}
