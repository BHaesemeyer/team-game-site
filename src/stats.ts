import type { GameId } from "./games";

/**
 * Counts how lobbies and games go, in the D1 database behind /stats.
 *
 * Each lobby keeps its own running counts and saves them after they change, so
 * a write that fails is made up for by the next one. Nothing that players type
 * or draw is stored, nor their names or IP addresses. Keep public/privacy.html
 * in step with any change here.
 */

/** "left" means everyone went away and the lobby was deleted. */
export type Outcome = "finished" | "stopped" | "left";

interface GameStats {
  gameId: GameId;
  startedAt: number;
  endedAt: number | null;
  outcome: Outcome | null;
  /** The most players here at once while it was played. */
  players: number;
  /** The saved ids of the browsers that took part. */
  visitors: string[];
}

export interface LobbyStats {
  /** Random, because lobby codes are used again. */
  id: string;
  openedAt: number;
  /** The most players here at once. */
  players: number;
  games: number;
  switches: number;
  /** The current game, or the last one. */
  game: GameStats | null;
  /** Goes up with each change. The database ignores a save that is older than what it has. */
  revision: number;
  savedRevision: number;
}

export function openLobby(now: number): LobbyStats {
  return {
    id: crypto.randomUUID(),
    openedAt: now,
    players: 0,
    games: 0,
    switches: 0,
    game: null,
    revision: 0,
    savedRevision: 0,
  };
}

export function countSwitch(stats: LobbyStats): void {
  stats.switches++;
  stats.revision++;
}

export function startGame(stats: LobbyStats, gameId: GameId, now: number): void {
  stats.games++;
  stats.game = { gameId, startedAt: now, endedAt: null, outcome: null, players: 0, visitors: [] };
  stats.revision++;
}

/** Records how the current game ended, unless it already has. */
export function endGame(stats: LobbyStats, outcome: Outcome, now: number): void {
  if (!stats.game || stats.game.outcome) return;
  stats.game.outcome = outcome;
  stats.game.endedAt = now;
  stats.revision++;
}

/** Counts who is here, for the lobby and for any game being played. */
export function countPlayers(stats: LobbyStats, here: { visitor?: string | null }[]): void {
  if (here.length > stats.players) {
    stats.players = here.length;
    stats.revision++;
  }
  const game = stats.game;
  if (!game || game.outcome) return;
  if (here.length > game.players) {
    game.players = here.length;
    stats.revision++;
  }
  for (const { visitor } of here) {
    if (!visitor || game.visitors.includes(visitor)) continue;
    game.visitors.push(visitor);
    stats.revision++;
  }
}

// Each key starts with a time, so the stats page reads only the dates it shows.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS lobbies (
    opened_at INTEGER NOT NULL,
    id TEXT NOT NULL,
    players INTEGER NOT NULL,
    games INTEGER NOT NULL,
    switches INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (opened_at, id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS games (
    started_at INTEGER NOT NULL,
    lobby_id TEXT NOT NULL,
    game TEXT NOT NULL,
    players INTEGER NOT NULL,
    outcome TEXT,
    ended_at INTEGER,
    revision INTEGER NOT NULL,
    PRIMARY KEY (started_at, lobby_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS plays (
    started_at INTEGER NOT NULL,
    game TEXT NOT NULL,
    visitor TEXT NOT NULL,
    PRIMARY KEY (started_at, game, visitor)
  ) WITHOUT ROWID`,
];

let tablesReady: Promise<unknown> | null = null;

/** Creates the tables on first use, so that deploying needs no extra step. */
export function ensureTables(db: D1Database): Promise<unknown> {
  tablesReady ??= db.batch(TABLES.map((sql) => db.prepare(sql))).catch((error) => {
    tablesReady = null;
    throw error;
  });
  return tablesReady;
}

/** Saves a lobby's counts. Saving the same ones again, or older ones late, changes nothing. */
export async function saveStats(db: D1Database, stats: LobbyStats): Promise<void> {
  const { id, openedAt, players, games, switches, revision, game } = stats;
  const statements = [
    db.prepare(`INSERT INTO lobbies (opened_at, id, players, games, switches, revision)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET players = excluded.players, games = excluded.games,
        switches = excluded.switches, revision = excluded.revision
      WHERE excluded.revision > revision`)
      .bind(openedAt, id, players, games, switches, revision),
  ];
  if (game) {
    statements.push(
      db.prepare(`INSERT INTO games (started_at, lobby_id, game, players, outcome, ended_at, revision)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO UPDATE SET players = excluded.players, outcome = excluded.outcome,
          ended_at = excluded.ended_at, revision = excluded.revision
        WHERE excluded.revision > revision`)
        .bind(game.startedAt, id, game.gameId, game.players, game.outcome, game.endedAt, revision),
      ...game.visitors.map((visitor) =>
        db.prepare("INSERT OR IGNORE INTO plays (started_at, game, visitor) VALUES (?, ?, ?)")
          .bind(game.startedAt, game.gameId, visitor)),
    );
  }
  await ensureTables(db);
  await db.batch(statements);
}

/** Countries outside the EU where the same consent rule applies to saving an id. */
const EEA_NOT_EU = ["IS", "LI", "NO"];

/**
 * Whether a browser may be given an id to save. Not in the EU or EEA, nor when
 * Cloudflare can't tell where it is (XX) or it uses Tor (T1).
 */
export function maySaveId(cf: { country?: unknown; isEUCountry?: unknown } | undefined): boolean {
  const country = cf?.country;
  if (typeof country !== "string" || country === "XX" || country === "T1") return false;
  return cf?.isEUCountry !== "1" && !EEA_NOT_EU.includes(country);
}

export function isVisitorId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
}
