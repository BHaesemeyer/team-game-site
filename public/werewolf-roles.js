// Shared by the page and the server, so the lobby can show the mix before the game starts.

/** Roles the host can switch on or off, one player each. When they don't all fit, the first ones here are dealt. */
export const OPTIONAL_ROLES = ["seer", "doctor", "hunter", "witch", "cupid", "tanner"];

/** One mason alone would have nobody to vouch for, so there are at least this many or none. */
export const MIN_MASONS = 2;

/** The most werewolves a group can have without the game ending on the first night. */
export const maxWerewolves = (players) => Math.max(1, Math.floor((players - 2) / 2));

function balancedWerewolves(players) {
  if (players <= 6) return 1;
  if (players <= 11) return 2;
  if (players <= 16) return 3;
  return players <= 22 ? 4 : 5;
}

/**
 * How many of each role a group of this size gets. Villagers fill whatever is left.
 * @param {number} players
 * @param {Record<string, any>} config `werewolves` is 0 to pick a balanced number.
 */
export function roleCounts(players, config) {
  const werewolf = Math.min(config.werewolves || balancedWerewolves(players), maxWerewolves(players));
  let left = players - werewolf;
  /** @type {Record<string, number>} */
  const counts = { werewolf };
  for (const role of OPTIONAL_ROLES) {
    counts[role] = config[role] && left > 0 ? 1 : 0;
    left -= counts[role];
  }
  counts.mason = left >= MIN_MASONS ? Math.min(config.masons || 0, left) : 0;
  counts.villager = left - counts.mason;
  return counts;
}

/**
 * Roles the host asked for that a group of this size has no room for.
 * @param {number} players
 * @param {Record<string, any>} config
 */
export function leftOutRoles(players, config) {
  const counts = roleCounts(players, config);
  const missing = OPTIONAL_ROLES.filter((role) => config[role] && !counts[role]);
  if (config.masons && !counts.mason) missing.push("mason");
  return missing;
}
